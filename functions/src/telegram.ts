import {createHash, randomBytes, timingSafeEqual} from 'node:crypto';
import {getApp} from 'firebase-admin/app';
import {FieldValue, getFirestore, Timestamp} from 'firebase-admin/firestore';
import {defineSecret} from 'firebase-functions/params';
import {HttpsError, onCall, onRequest} from 'firebase-functions/v2/https';

const REGION = 'asia-east2';
const LINK_TTL_MS = 15 * 60 * 1000;
const db = getFirestore();

export const telegramBotTokenSecret = defineSecret('TELEGRAM_BOT_TOKEN');
export const telegramWebhookSecret = defineSecret('TELEGRAM_WEBHOOK_SECRET');

type TelegramApiResponse<T> = {
  ok: boolean;
  result?: T;
  error_code?: number;
  description?: string;
};

type TelegramBot = {username?: string};
type TelegramUpdate = {
  message?: {
    text?: unknown;
    chat?: {id?: unknown; type?: unknown};
    from?: {id?: unknown; username?: unknown; first_name?: unknown};
  };
};

class TelegramApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

async function telegramApi<T>(method: string, body: Record<string, unknown>, token = telegramBotTokenSecret.value().trim()) {
  if (!token) throw new HttpsError('failed-precondition', 'Telegram Bot Token chưa được cấu hình.');
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({})) as TelegramApiResponse<T>;
  if (!response.ok || !payload.ok || payload.result === undefined) {
    throw new TelegramApiError(payload.error_code ?? response.status, payload.description ?? `Telegram ${method} failed.`);
  }
  return payload.result;
}

function webhookUrl() {
  const projectId = process.env.GCLOUD_PROJECT ?? process.env.GCP_PROJECT
    ?? process.env.GOOGLE_CLOUD_PROJECT ?? getApp().options.projectId;
  if (!projectId) throw new HttpsError('failed-precondition', 'Không xác định được Firebase project để đăng ký Telegram webhook.');
  return `https://${REGION}-${projectId}.cloudfunctions.net/telegramBotWebhook`;
}

async function ensureTelegramWebhook() {
  const secret = telegramWebhookSecret.value().trim();
  if (!secret || !/^[A-Za-z0-9_-]{32,256}$/.test(secret)) {
    throw new HttpsError('failed-precondition', 'Telegram webhook secret chưa được cấu hình.');
  }
  const bot = await telegramApi<TelegramBot>('getMe', {});
  if (!bot.username) throw new HttpsError('failed-precondition', 'Telegram bot chưa có username.');
  await telegramApi<boolean>('setWebhook', {
    url: webhookUrl(),
    secret_token: secret,
    allowed_updates: ['message'],
  });
  return bot.username;
}

export const createTelegramLink = onCall(
  {region: REGION, secrets: [telegramBotTokenSecret, telegramWebhookSecret]},
  async request => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'Bạn cần đăng nhập.');

    const botUsername = await ensureTelegramWebhook();
    const token = randomBytes(32).toString('base64url');
    const tokenHash = hashToken(token);
    const expiresAt = Timestamp.fromMillis(Date.now() + LINK_TTL_MS);
    const tokenRef = db.doc(`telegramLinkTokens/${tokenHash}`);
    const pendingRef = db.doc(`telegramPendingLinks/${uid}`);

    await db.runTransaction(async transaction => {
      const pending = await transaction.get(pendingRef);
      const oldHash = pending.get('tokenHash');
      if (typeof oldHash === 'string') transaction.delete(db.doc(`telegramLinkTokens/${oldHash}`));
      transaction.set(tokenRef, {uid, expiresAt});
      transaction.set(pendingRef, {tokenHash, expiresAt, createdAt: FieldValue.serverTimestamp()});
    });

    return {url: `https://t.me/${botUsername}?start=${token}`, expiresAtMillis: expiresAt.toMillis()};
  },
);

export const getTelegramStatus = onCall(
  {region: REGION},
  async request => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'Bạn cần đăng nhập.');
    const connection = await db.doc(`telegramConnections/${uid}`).get();
    return {
      connected: connection.exists,
      username: connection.get('username') ?? null,
    };
  },
);

export const unlinkTelegram = onCall(
  {region: REGION},
  async request => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'Bạn cần đăng nhập.');

    const connectionRef = db.doc(`telegramConnections/${uid}`);
    const pendingRef = db.doc(`telegramPendingLinks/${uid}`);
    await db.runTransaction(async transaction => {
      const [connection, pending] = await Promise.all([
        transaction.get(connectionRef),
        transaction.get(pendingRef),
      ]);
      const chatId = connection.get('chatId');
      const tokenHash = pending.get('tokenHash');
      const ownerRef = typeof chatId === 'string' ? db.doc(`telegramChatOwners/${chatId}`) : null;
      const owner = ownerRef ? await transaction.get(ownerRef) : null;
      if (ownerRef && owner?.get('uid') === uid) transaction.delete(ownerRef);
      if (typeof tokenHash === 'string') transaction.delete(db.doc(`telegramLinkTokens/${tokenHash}`));
      transaction.delete(connectionRef);
      transaction.delete(pendingRef);
    });
    return {unlinked: true};
  },
);

async function linkTelegramChat(token: string, chatId: string, username: string | null, firstName: string | null) {
  const tokenHash = hashToken(token);
  const tokenRef = db.doc(`telegramLinkTokens/${tokenHash}`);

  return db.runTransaction(async transaction => {
    const link = await transaction.get(tokenRef);
    if (!link.exists) return 'invalid' as const;
    const uid = link.get('uid');
    if (typeof uid !== 'string') return 'invalid' as const;

    const pendingRef = db.doc(`telegramPendingLinks/${uid}`);
    const connectionRef = db.doc(`telegramConnections/${uid}`);
    const ownerRef = db.doc(`telegramChatOwners/${chatId}`);
    const [pending, connection, owner] = await Promise.all([
      transaction.get(pendingRef),
      transaction.get(connectionRef),
      transaction.get(ownerRef),
    ]);
    if (!pending.exists || pending.get('tokenHash') !== tokenHash) return 'invalid' as const;

    const expiresAt = link.get('expiresAt');
    if (!(expiresAt instanceof Timestamp) || expiresAt.toMillis() <= Date.now()) {
      transaction.delete(tokenRef);
      transaction.delete(pendingRef);
      return 'expired' as const;
    }

    if (owner.exists && owner.get('uid') !== uid) return 'already-linked' as const;

    const previousChatId = connection.get('chatId');
    const previousOwnerRef = typeof previousChatId === 'string' && previousChatId !== chatId
      ? db.doc(`telegramChatOwners/${previousChatId}`)
      : null;
    const previousOwner = previousOwnerRef ? await transaction.get(previousOwnerRef) : null;

    transaction.set(connectionRef, {
      chatId,
      username,
      firstName,
      linkedAt: FieldValue.serverTimestamp(),
    });
    transaction.set(ownerRef, {uid});
    if (previousOwnerRef && previousOwner?.get('uid') === uid) transaction.delete(previousOwnerRef);
    transaction.delete(tokenRef);
    transaction.delete(pendingRef);
    return 'linked' as const;
  });
}

function sameSecret(received: string, expected: string) {
  const receivedBytes = Buffer.from(received);
  const expectedBytes = Buffer.from(expected);
  return receivedBytes.length === expectedBytes.length && timingSafeEqual(receivedBytes, expectedBytes);
}

async function replyToTelegram(chatId: string, text: string) {
  await telegramApi<boolean>('sendMessage', {chat_id: chatId, text});
}

async function replyToWebhook(chatId: string, text: string) {
  try {
    await replyToTelegram(chatId, text);
  } catch (error) {
    console.error('Telegram bot reply failed', {
      status: error instanceof TelegramApiError ? error.status : 'network-error',
    });
  }
}

export const telegramBotWebhook = onRequest(
  {region: REGION, secrets: [telegramBotTokenSecret, telegramWebhookSecret]},
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).send('Method not allowed');
      return;
    }
    const receivedSecret = request.get('X-Telegram-Bot-Api-Secret-Token') ?? '';
    const expectedSecret = telegramWebhookSecret.value().trim();
    if (!expectedSecret || !sameSecret(receivedSecret, expectedSecret)) {
      response.status(401).send('Unauthorized');
      return;
    }

    const update = request.body as TelegramUpdate | undefined;
    const message = update?.message;
    const text = typeof message?.text === 'string' ? message.text.trim() : '';
    const start = text.match(/^\/start(?:@\w+)?(?:\s+([A-Za-z0-9_-]{20,64}))?(?:\s+.*)?$/);
    if (!start || !message) {
      response.status(200).send('ok');
      return;
    }

    const chatIdValue = message.chat?.id;
    const fromId = message.from?.id;
    if (message.chat?.type !== 'private' || !Number.isSafeInteger(chatIdValue)
      || !Number.isSafeInteger(fromId) || chatIdValue !== fromId) {
      response.status(200).send('ok');
      return;
    }
    const chatId = String(chatIdValue);
    const token = start[1];
    if (!token) {
      await replyToWebhook(chatId, 'Để liên kết, hãy tạo liên kết Telegram trong phần Cài đặt của Hẹn Ca rồi mở lại bot bằng liên kết đó.');
      response.status(200).send('ok');
      return;
    }

    const result = await linkTelegramChat(
      token,
      chatId,
      typeof message.from?.username === 'string' ? message.from.username : null,
      typeof message.from?.first_name === 'string' ? message.from.first_name : null,
    );
    const reply = result === 'linked'
      ? 'Đã liên kết với Hẹn Ca. Khi có thông báo lịch hẹn, Telegram sẽ gửi tin nhắn ở đây. Bạn có thể tự đặt âm báo riêng cho cuộc trò chuyện này trong Telegram.'
      : result === 'already-linked'
        ? 'Cuộc trò chuyện Telegram này đã được liên kết với một tài khoản Hẹn Ca khác.'
        : 'Liên kết đã hết hạn hoặc không còn hợp lệ. Hãy tạo liên kết mới trong phần Cài đặt của Hẹn Ca.';
    await replyToWebhook(chatId, reply);
    response.status(200).send('ok');
  },
);

async function removeUnavailableConnection(uid: string, chatId: string) {
  const connectionRef = db.doc(`telegramConnections/${uid}`);
  const ownerRef = db.doc(`telegramChatOwners/${chatId}`);
  await db.runTransaction(async transaction => {
    const [connection, owner] = await Promise.all([
      transaction.get(connectionRef),
      transaction.get(ownerRef),
    ]);
    if (connection.get('chatId') === chatId) transaction.delete(connectionRef);
    if (owner.get('uid') === uid) transaction.delete(ownerRef);
  });
}

const delay = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

export async function sendTelegramNotification(title: string, body: string) {
  const connections = await db.collection('telegramConnections').get();
  let delivered = 0;
  for (const [index, connection] of connections.docs.entries()) {
    const uid = connection.id;
    const chatId = connection.get('chatId');
    if (typeof chatId !== 'string' || !chatId) continue;
    if (index > 0) await delay(40);
    try {
      await telegramApi<boolean>('sendMessage', {
        chat_id: chatId,
        text: `${title}\n${body}`,
        disable_notification: false,
      });
      delivered += 1;
    } catch (error) {
      if (error instanceof TelegramApiError && (error.status === 400 || error.status === 403)) {
        await removeUnavailableConnection(uid, chatId);
        continue;
      }
      throw error;
    }
  }
  return delivered;
}
