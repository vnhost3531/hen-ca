import {createHash} from 'node:crypto';
import {FieldValue, getFirestore, Timestamp, type DocumentReference} from 'firebase-admin/firestore';
import {getMessaging} from 'firebase-admin/messaging';
import {onDocumentCreated} from 'firebase-functions/v2/firestore';
import {HttpsError, onCall} from 'firebase-functions/v2/https';

const PUSH_REGION = 'asia-east2';
const EXPO_TOKEN = /^(Expo|Exponent)PushToken\[.+\]$/;
const DIRECT_MESSAGE_CHANNEL_ID = 'hen-ca-direct-message-v6';
const FCM_BATCH_SIZE = 500;
const EXPO_BATCH_SIZE = 100;
const MAX_EXPO_PAYLOAD_BYTES = 3600;
const MAX_CHAT_NOTIFICATION_LINE_BYTES = 420;
const FCM_INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

export const markChatNotificationsRead = onCall({region: PUSH_REGION}, async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Bạn cần đăng nhập.');
  const threadKey = request.data?.threadKey;
  if (typeof threadKey !== 'string' || threadKey.length > 500 || threadKey.includes('/') || !/^(direct|project|event):/.test(threadKey)) {
    throw new HttpsError('invalid-argument', 'Cuộc trò chuyện không hợp lệ.');
  }
  await getFirestore().collection('users').doc(uid)
    .collection('chatNotificationState').doc(threadKey)
    .set({readAt: FieldValue.serverTimestamp(), unreadMessages: []}, {merge: true});
  return {marked: true};
});

type TokenTarget = {token: string; platform: string; ref: DocumentReference};
type UniqueTarget = {token: string; platform: 'web' | 'expo'; devicePlatform: string; refs: DocumentReference[]};
type ChatPayload = {title: string; body: string; tag?: string; data: Record<string, string>};
type UnreadChatMessage = {id: string; title: string; body: string; createdAt: Timestamp};
type ChatAggregation = {threadKey: string; message: UnreadChatMessage; includeAuthorName?: boolean};
type ExpoTicket = {status?: string; details?: {error?: string}};
type ChatCreatedEvent = {
  data?: {data(): Record<string, unknown>; ref: DocumentReference};
  time: string;
  params: Record<string, string>;
};

function chunks<T>(items: T[], size: number) {
  const result: T[][] = [];
  for (let offset = 0; offset < items.length; offset += size) result.push(items.slice(offset, offset + size));
  return result;
}

function uniqueTargets(targets: TokenTarget[]) {
  const byToken = new Map<string, UniqueTarget>();
  for (const target of targets) {
    const devicePlatform = target.platform.toLowerCase();
    const platform = devicePlatform === 'web' ? 'web' : 'expo';
    if (!target.token || (platform === 'expo' && !EXPO_TOKEN.test(target.token))) continue;
    const key = platform + ':' + target.token;
    const current = byToken.get(key);
    if (current) current.refs.push(target.ref);
    else byToken.set(key, {token: target.token, platform, devicePlatform, refs: [target.ref]});
  }
  return [...byToken.values()];
}

async function removeInvalidTargets(targets: UniqueTarget[]) {
  const refs = new Map<string, DocumentReference>();
  targets.forEach(target => target.refs.forEach(ref => refs.set(ref.path, ref)));
  await Promise.all([...refs.values()].map(ref => ref.delete()));
}

function errorCode(error: unknown) {
  const code = (error as {code?: unknown})?.code;
  return typeof code === 'string' ? code : error instanceof Error ? error.name : 'unknown-error';
}

async function sendWebPush(targets: UniqueTarget[], payload: ChatPayload) {
  const batches = chunks(targets, FCM_BATCH_SIZE);
  const results = await Promise.allSettled(batches.map(async batch => {
    const response = await getMessaging().sendEachForMulticast({
      tokens: batch.map(target => target.token),
      notification: {title: payload.title, body: payload.body},
      data: payload.data,
      webpush: {
        headers: {Urgency: 'high'},
        notification: {icon: '/icon-192.png', badge: '/icon-192.png'},
        fcmOptions: {link: '/'},
      },
    });
    const invalid: UniqueTarget[] = [];
    const failures: string[] = [];
    response.responses.forEach((result, index) => {
      if (result.success) return;
      const code = result.error?.code ?? 'messaging/unknown-error';
      if (FCM_INVALID_TOKEN_CODES.has(code)) invalid.push(batch[index]);
      else failures.push(code);
    });
    await removeInvalidTargets(invalid);
    if (failures.length) throw new Error('FCM send failed: ' + [...new Set(failures)].join(', '));
    return response.successCount;
  }));
  const errors = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
  if (errors.length) throw new Error('FCM batches failed: ' + errors.map(item => errorCode(item.reason)).join(', '));
  return results.reduce((sum, result) => sum + (result.status === 'fulfilled' ? result.value : 0), 0);
}

async function sendExpoPush(targets: UniqueTarget[], payloadByToken: Map<string, ChatPayload>) {
  const batches = chunks(targets.filter(target => payloadByToken.has(target.token)), EXPO_BATCH_SIZE);
  const results = await Promise.allSettled(batches.map(async batch => {
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {Accept: 'application/json', 'Content-Type': 'application/json'},
      body: JSON.stringify(batch.map(target => {
        const payload = payloadByToken.get(target.token)!;
        return expoMessage(target.token, payload, target.devicePlatform);
      })),
    });
    if (!response.ok) throw new Error('Expo push HTTP ' + response.status);
    const result = await response.json() as {data?: ExpoTicket[]; errors?: unknown[]};
    if (result.errors?.length || !Array.isArray(result.data) || result.data.length !== batch.length) {
      throw new Error('Expo returned an invalid ticket batch.');
    }
    const invalid: UniqueTarget[] = [];
    const failures: string[] = [];
    let accepted = 0;
    result.data.forEach((ticket, index) => {
      if (ticket?.status === 'ok') {
        accepted += 1;
        return;
      }
      const code = ticket?.details?.error ?? 'unknown-expo-error';
      if (code === 'DeviceNotRegistered') invalid.push(batch[index]);
      else failures.push(code);
    });
    await removeInvalidTargets(invalid);
    if (failures.length) throw new Error('Expo tickets failed: ' + [...new Set(failures)].join(', '));
    return accepted;
  }));
  const errors = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
  if (errors.length) throw new Error('Expo batches failed: ' + errors.map(item => errorCode(item.reason)).join(', '));
  return results.reduce((sum, result) => sum + (result.status === 'fulfilled' ? result.value : 0), 0);
}

function expoMessage(token: string, payload: ChatPayload, platform: string) {
  const isChatMessage = payload.data.type === 'direct-message' || payload.data.type === 'project-message';
  return {
    to: token,
    title: payload.title,
    body: payload.body,
    sound: platform === 'android' ? (isChatMessage ? 'chat_sound.wav' : 'custom_sound.wav') : 'default',
    channelId: isChatMessage ? DIRECT_MESSAGE_CHANNEL_ID : 'hen-ca-alarm-v4',
    priority: 'high',
    ttl: 24 * 60 * 60,
    ...(payload.tag && platform === 'android' ? {tag: payload.tag} : {}),
    ...(payload.tag && platform === 'ios' ? {collapseId: payload.tag} : {}),
    data: payload.data,
  };
}

async function pushToTokens(targets: TokenTarget[], payload: ChatPayload, aggregation: ChatAggregation) {
  const unique = uniqueTargets(targets);
  const web = unique.filter(target => target.platform === 'web');
  const app = unique.filter(target => target.platform === 'expo');
  const android = app.filter(target => target.devicePlatform === 'android');
  const ios = app.filter(target => target.devicePlatform !== 'android');
  const androidPayloadByToken = new Map(android.map(target => [target.token, payload]));
  const iosPayloads = prepareIosChatPayloads(ios, payload, aggregation);
  const results = await Promise.allSettled([
    sendWebPush(web, payload),
    sendExpoPush(android, androidPayloadByToken),
    iosPayloads.then(payloads => sendExpoPush(ios, payloads)),
  ]);
  const errors = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
  if (errors.length) throw new Error('Chat push failed: ' + errors.map(item => errorCode(item.reason)).join(', '));
  return {
    webAccepted: results[0].status === 'fulfilled' ? results[0].value : 0,
    appAccepted: (results[1].status === 'fulfilled' ? results[1].value : 0)
      + (results[2].status === 'fulfilled' ? results[2].value : 0),
  };
}

async function deliverMessagePush(
  ref: DocumentReference,
  eventTime: string,
  payload: Omit<ChatPayload, 'data'> & {data: Record<string, string>},
  loadTargets: () => Promise<TokenTarget[]>,
  aggregation: ChatAggregation,
) {
  const db = getFirestore();
  const notificationId = createHash('sha256').update(ref.path).digest('hex').slice(0, 32);
  const notificationPayload: ChatPayload = {
    ...payload,
    data: {...payload.data, notificationId, threadKey: aggregation.threadKey},
  };
  const claimed = await db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    if (snapshot.get('pushStatus') === 'sent') return false;
    const lease = snapshot.get('pushLeaseUntil');
    if (snapshot.get('pushStatus') === 'sending' && lease instanceof Timestamp && lease.toMillis() > Date.now()) return false;
    transaction.update(ref, {
      pushStatus: 'sending',
      pushLeaseUntil: Timestamp.fromMillis(Date.now() + 120_000),
      pushAttemptCount: FieldValue.increment(1),
      pushLastError: FieldValue.delete(),
    });
    return true;
  });
  if (!claimed) return;

  const startedAt = Date.now();
  try {
    const targets = await loadTargets();
    const counts = await pushToTokens(targets, notificationPayload, aggregation);
    await ref.update({
      pushStatus: 'sent',
      pushSentAt: FieldValue.serverTimestamp(),
      pushLeaseUntil: FieldValue.delete(),
      pushLastError: FieldValue.delete(),
    });
    const eventAt = Date.parse(eventTime);
    console.info('chat push accepted', {
      notificationId,
      webAccepted: counts.webAccepted,
      appAccepted: counts.appAccepted,
      triggerDelayMs: Number.isFinite(eventAt) ? Math.max(0, startedAt - eventAt) : null,
      functionDurationMs: Date.now() - startedAt,
    });
  } catch (error) {
    await ref.update({
      pushStatus: 'retry',
      pushLeaseUntil: Timestamp.fromMillis(0),
      pushLastError: errorCode(error),
      pushUpdatedAt: FieldValue.serverTimestamp(),
    });
    console.error('chat push failed', {notificationId, errorCode: errorCode(error)});
    throw error;
  }
}

function preview(body: string) {
  return body.length > 140 ? body.slice(0, 137) + '...' : body;
}

function truncateUtf8(value: string, maxBytes: number) {
  if (Buffer.byteLength(value, 'utf8') <= maxBytes) return value;
  const suffix = '…';
  let output = '';
  let used = Buffer.byteLength(suffix, 'utf8');
  for (const character of value) {
    const characterBytes = Buffer.byteLength(character, 'utf8');
    if (used + characterBytes > maxBytes) break;
    output += character;
    used += characterBytes;
  }
  return output.trimEnd() + suffix;
}

const MAX_UNREAD_NOTIFICATION_MESSAGES = 10;

function timestampAtOrAfter(first: Timestamp, second: Timestamp) {
  return first.seconds > second.seconds || (first.seconds === second.seconds && first.nanoseconds >= second.nanoseconds);
}

async function appendUnreadChatMessage(uid: string, aggregation: ChatAggregation) {
  const stateRef = getFirestore().collection('users').doc(uid)
    .collection('chatNotificationState').doc(aggregation.threadKey);
  return getFirestore().runTransaction(async transaction => {
    const snapshot = await transaction.get(stateRef);
    const readAt = snapshot.get('readAt');
    if (readAt instanceof Timestamp && timestampAtOrAfter(readAt, aggregation.message.createdAt)) return [];

    const unread = snapshot.get('unreadMessages');
    const messages = Array.isArray(unread) ? unread as UnreadChatMessage[] : [];
    const next = messages.filter(item => item?.id !== aggregation.message.id);
    next.push(aggregation.message);
    next.sort((first, second) => first.createdAt.toMillis() - second.createdAt.toMillis());
    const bounded = next.slice(-MAX_UNREAD_NOTIFICATION_MESSAGES);
    transaction.set(stateRef, {unreadMessages: bounded}, {merge: true});
    return bounded;
  });
}

async function prepareIosChatPayloads(targets: UniqueTarget[], payload: ChatPayload, aggregation: ChatAggregation) {
  const targetsByUid = new Map<string, UniqueTarget[]>();
  for (const target of targets) {
    const uid = target.refs.map(ref => ref.parent.parent?.id).find(Boolean);
    if (!uid) continue;
    const userTargets = targetsByUid.get(uid) ?? [];
    userTargets.push(target);
    targetsByUid.set(uid, userTargets);
  }

  const payloadByToken = new Map<string, ChatPayload>();
  const recipients = [...targetsByUid.entries()];
  for (const recipientBatch of chunks(recipients, 50)) {
    await Promise.all(recipientBatch.map(async ([uid, userTargets]) => {
      const messages = await appendUnreadChatMessage(uid, aggregation);
      if (!messages.length) return;
      const userPayload = buildIosChatNotificationPayload(payload, aggregation, messages);
      userTargets.forEach(target => payloadByToken.set(target.token, userPayload));
    }));
  }
  return payloadByToken;
}

function buildIosChatNotificationPayload(payload: ChatPayload, aggregation: ChatAggregation, messages: UnreadChatMessage[]) {
  const tag = `chat-${createHash('sha256').update(aggregation.threadKey).digest('hex').slice(0, 24)}`;
  const baseData: Record<string, string> = {
    ...payload.data,
    threadKey: aggregation.threadKey,
  };
  if (typeof baseData['senderName'] === 'string') baseData['senderName'] = truncateUtf8(baseData['senderName'], 96);
  const tokenForSizeCheck = 'ExpoPushToken[' + 'x'.repeat(128) + ']';
  const title = truncateUtf8(
    messages.length > 1 ? `${payload.title} · ${messages.length} tin nhắn` : payload.title,
    96,
  );

  for (let lineByteLimit = MAX_CHAT_NOTIFICATION_LINE_BYTES; lineByteLimit >= 48; lineByteLimit -= 24) {
    const lines = [...messages].reverse().map(item => {
      const messageText = preview(item.body.replace(/\s+/g, ' ').trim());
      const line = aggregation.includeAuthorName ? `${item.title}: ${messageText}` : messageText;
      return truncateUtf8(line, lineByteLimit);
    });
    const body = lines.join('\n');
    const candidate: ChatPayload = {
      ...payload,
      title,
      body,
      tag,
      data: baseData,
    };
    if (Buffer.byteLength(JSON.stringify(expoMessage(tokenForSizeCheck, candidate, 'ios')), 'utf8') <= MAX_EXPO_PAYLOAD_BYTES) {
      return candidate;
    }
  }

  // Keep delivery possible if an unexpectedly large route field consumes most of the budget.
  const lastMessage = messages[messages.length - 1];
  const line = lastMessage
    ? `${aggregation.includeAuthorName ? `${lastMessage.title}: ` : ''}${preview(lastMessage.body.replace(/\s+/g, ' ').trim())}`
    : payload.body;
  return {
    ...payload,
    title,
    body: lastMessage ? truncateUtf8(line, 48) : payload.body,
    tag,
    data: baseData,
  };
}

export const notifyDirectMessage = onDocumentCreated(
  {document: 'directChats/{chatId}/messages/{messageId}', region: PUSH_REGION, retry: true},
  async event => {
    const snapshot = event.data;
    const message = snapshot?.data();
    if (!snapshot || !message) return;
    const recipientId = typeof message.recipientId === 'string' ? message.recipientId : '';
    const senderId = typeof message.senderId === 'string' ? message.senderId : '';
    if (!recipientId || recipientId === senderId) return;
    await deliverMessagePush(snapshot.ref, event.time, {
      title: typeof message.senderName === 'string' && message.senderName ? message.senderName : 'Tin nhắn mới',
      body: preview(String(message.body ?? '')),
      data: {type: 'direct-message', chatId: event.params.chatId, senderId, senderName: String(message.senderName ?? '')},
    }, async () => {
      const tokens = await getFirestore().collection('users').doc(recipientId).collection('pushTokens').get();
      return tokens.docs.map(doc => ({token: String(doc.get('token') ?? ''), platform: String(doc.get('platform') ?? ''), ref: doc.ref}));
    }, {
      threadKey: `direct:${event.params.chatId}`,
      message: {
        id: snapshot.ref.id,
        title: typeof message.senderName === 'string' && message.senderName ? message.senderName : 'Tin nhắn mới',
        body: String(message.body ?? ''),
        createdAt: message.createdAt instanceof Timestamp ? message.createdAt : Timestamp.fromDate(new Date(event.time)),
      },
    });
  },
);

async function notifyProjectChatMessage(event: ChatCreatedEvent, type: 'project-message' | 'event-comment') {
  const snapshot = event.data;
  const message = snapshot?.data();
  if (!snapshot || !message) return;
  const authorId = typeof message.authorId === 'string' ? message.authorId : '';
  const eventId = typeof event.params.eventId === 'string' ? event.params.eventId : '';
  const projectId = event.params.projectId;
  await deliverMessagePush(snapshot.ref, event.time, {
    title: typeof message.authorName === 'string' && message.authorName ? message.authorName : 'Tin nhắn mới',
    body: preview(String(message.body ?? '')),
    data: type === 'event-comment'
      ? {type, projectId, eventId, authorId}
      : {type, projectId, authorId},
  }, async () => {
    const tokens = await getFirestore().collectionGroup('pushTokens').get();
    return tokens.docs
      .filter(doc => doc.ref.parent.parent?.id !== authorId)
      .map(doc => ({token: String(doc.get('token') ?? ''), platform: String(doc.get('platform') ?? ''), ref: doc.ref}));
  }, {
    threadKey: type === 'event-comment' ? `event:${projectId}:${eventId}` : `project:${projectId}`,
    includeAuthorName: true,
    message: {
      id: snapshot.ref.id,
      title: typeof message.authorName === 'string' && message.authorName ? message.authorName : 'Tin nhắn mới',
      body: String(message.body ?? ''),
      createdAt: message.createdAt instanceof Timestamp ? message.createdAt : Timestamp.fromDate(new Date(event.time)),
    },
  });
}

export const notifyProjectMessage = onDocumentCreated(
  {document: 'projects/{projectId}/messages/{messageId}', region: PUSH_REGION, retry: true},
  event => notifyProjectChatMessage(event, 'project-message'),
);

export const notifyEventComment = onDocumentCreated(
  {document: 'projects/{projectId}/events/{eventId}/comments/{messageId}', region: PUSH_REGION, retry: true},
  event => notifyProjectChatMessage(event, 'event-comment'),
);
