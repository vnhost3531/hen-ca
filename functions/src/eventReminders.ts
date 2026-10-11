import {createHash} from 'node:crypto';
import {getFirestore, FieldValue, Timestamp, type QueryDocumentSnapshot} from 'firebase-admin/firestore';
import {getMessaging} from 'firebase-admin/messaging';
import {getFunctions} from 'firebase-admin/functions';
import {HttpsError, onCall} from 'firebase-functions/v2/https';
import {onDocumentWritten} from 'firebase-functions/v2/firestore';
import {onSchedule} from 'firebase-functions/v2/scheduler';
import {onTaskDispatched} from 'firebase-functions/v2/tasks';
import {sendPush, uniqueValidTokens} from './expoPush.js';
import {pruneStalePushTokens} from './pushTokenCleanup.js';
import {sendTelegramNotification, telegramBotTokenSecret} from './telegram.js';

const REGION = 'asia-east2';
const VIETNAM_TIME_ZONE = 'Asia/Ho_Chi_Minh';
const REMINDER_LEAD_MS = 20 * 60 * 1000;
// Cloud Tasks accepts scheduled times up to 30 days ahead. Leave room for
// trigger latency, then chain a preparation task for farther appointments.
const MAX_TASK_AHEAD_MS = 29 * 24 * 60 * 60 * 1000;
const REMINDER_CLAIM_LEASE_MS = 10 * 60 * 1000;
const REMINDER_QUEUE = `locations/${REGION}/functions/dispatchEventReminder`;

type ReminderTask = {
  projectId: string;
  eventId: string;
  startsAtMillis: number;
  phase: 'prepare' | 'deliver';
};

const reminderQueue = getFunctions().taskQueue<ReminderTask>(REMINDER_QUEUE);
const db = getFirestore();

function isScheduledEvent(value: FirebaseFirestore.DocumentData) {
  return value.allDay !== true && (value.status ?? 'scheduled') === 'scheduled'
    && value.startsAt instanceof Timestamp
    && value.reminderSentAt == null;
}

function taskId(task: ReminderTask, scheduledAtMillis: number) {
  return createHash('sha256')
    .update(`${task.projectId}/${task.eventId}:${task.startsAtMillis}:${task.phase}:${scheduledAtMillis}`)
    .digest('hex');
}

function isAlreadyQueued(error: unknown) {
  if (!error || typeof error !== 'object') return false;
  const value = error as {code?: unknown; message?: unknown};
  return String(value.code ?? '').includes('task-already-exists')
    || String(value.message ?? '').includes('already exists');
}

async function enqueueReminderTask(task: ReminderTask, nowMillis = Date.now()) {
  const reminderAtMillis = task.startsAtMillis - REMINDER_LEAD_MS;
  if (reminderAtMillis <= nowMillis) return false;

  const aheadMillis = reminderAtMillis - nowMillis;
  const phase: ReminderTask['phase'] = aheadMillis <= MAX_TASK_AHEAD_MS ? 'deliver' : 'prepare';
  const scheduledAtMillis = phase === 'deliver'
    ? reminderAtMillis
    : reminderAtMillis - (Math.ceil(aheadMillis / MAX_TASK_AHEAD_MS) - 1) * MAX_TASK_AHEAD_MS;
  const queuedTask = {...task, phase};

  try {
    await reminderQueue.enqueue(queuedTask, {
      id: taskId(queuedTask, scheduledAtMillis),
      scheduleTime: new Date(scheduledAtMillis),
      dispatchDeadlineSeconds: 540,
    });
  } catch (error) {
    if (isAlreadyQueued(error)) return true;
    throw error;
  }
  return true;
}

function tokensByKind(docs: QueryDocumentSnapshot[]) {
  const expoTokens: string[] = [];
  const webTokens: string[] = [];
  const refsByToken = new Map<string, FirebaseFirestore.DocumentReference[]>();

  for (const tokenDoc of docs) {
    const token = tokenDoc.get('token');
    if (typeof token !== 'string' || !token) continue;
    const refs = refsByToken.get(token) ?? [];
    refs.push(tokenDoc.ref);
    refsByToken.set(token, refs);
    if (tokenDoc.get('platform') === 'web') webTokens.push(token);
    else expoTokens.push(token);
  }

  return {
    expoTokens: uniqueValidTokens(expoTokens),
    webTokens: [...new Set(webTokens)],
    refsByToken,
  };
}

const INVALID_FCM_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  // Tokens created for another Firebase project can never be sent by this app.
  'messaging/mismatched-credential',
]);

async function sendWebReminder(tokens: string[], refsByToken: Map<string, FirebaseFirestore.DocumentReference[]>, title: string, body: string, data: Record<string, string>) {
  const messaging = getMessaging();
  for (let offset = 0; offset < tokens.length; offset += 500) {
    const batch = tokens.slice(offset, offset + 500);
    const result = await messaging.sendEachForMulticast({
      tokens: batch,
      notification: {title, body},
      data,
      android: {ttl: 120_000},
      webpush: {
        headers: {Urgency: 'high', TTL: '120'},
        notification: {icon: '/icon-192.png', badge: '/icon-192.png'},
      },
    });

    const invalidRefs: FirebaseFirestore.DocumentReference[] = [];
    const retryErrors: string[] = [];
    result.responses.forEach((response, index) => {
      if (response.success) return;
      const code = response.error?.code ?? 'unknown';
      if (INVALID_FCM_TOKEN_CODES.has(code)) invalidRefs.push(...(refsByToken.get(batch[index]) ?? []));
      else retryErrors.push(code);
    });
    await Promise.all(invalidRefs.map(ref => ref.delete()));
    if (retryErrors.length) throw new Error(`FCM reminder push failed: ${retryErrors.join(', ')}`);
  }
}

async function sendReminderChannel(
  task: ReminderTask,
  title: string,
  startsAt: Date,
  channel: 'expo' | 'web' | 'telegram',
  tokens: string[],
  refsByToken: Map<string, FirebaseFirestore.DocumentReference[]>,
) {
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: VIETNAM_TIME_ZONE,
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(startsAt);
  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone: VIETNAM_TIME_ZONE,
    day: '2-digit', month: '2-digit', year: 'numeric',
  }).format(startsAt);
  const notificationTitle = '⏰ Sắp đến giờ hẹn';
  const body = `${time} - ${date} - ${title} bắt đầu sau 20 phút`;
  const data = {kind: 'event-reminder', projectId: task.projectId, eventId: task.eventId};
  let recipientCount = tokens.length;

  if (channel === 'expo') {
    if (!tokens.length) return;
    const tickets = await sendPush(tokens, notificationTitle, body, data, {
      sound: 'custom_sound.wav', channelId: 'hen-ca-alarm-v4', ttl: 120,
    });
    const invalidTokens = tickets.flatMap((ticket, index) =>
      ticket.status === 'error' && ticket.details?.error === 'DeviceNotRegistered'
        ? refsByToken.get(tokens[index]) ?? []
        : []);
    await Promise.all(invalidTokens.map(ref => ref.delete()));
  } else if (channel === 'web' && tokens.length) {
    await sendWebReminder(tokens, refsByToken, notificationTitle, body, data);
  } else if (channel === 'telegram') {
    recipientCount = await sendTelegramNotification(notificationTitle, body);
  }

  console.info('event reminder channel sent', {
    projectId: task.projectId,
    eventId: task.eventId,
    channel,
    tokens: recipientCount,
  });
}

type ReminderClaim = {
  ref: FirebaseFirestore.DocumentReference;
  title: string;
  startsAt: Timestamp;
  claimedAt: Timestamp;
  expoSent: boolean;
  webSent: boolean;
  telegramSent: boolean;
};

async function claimReminder(task: ReminderTask) {
  const ref = db.doc(`projects/${task.projectId}/events/${task.eventId}`);
  const claimedAt = Timestamp.now();

  return db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) return null;
    const value = snapshot.data()!;
    if (!isScheduledEvent(value) || value.startsAt.toMillis() !== task.startsAtMillis) return null;

    const priorClaim = value.reminderSendingAt;
    if (priorClaim instanceof Timestamp && claimedAt.toMillis() - priorClaim.toMillis() < REMINDER_CLAIM_LEASE_MS) {
      throw new Error('Event reminder delivery is already in progress.');
    }

    const sameReminder = value.reminderDeliveryStartsAtMillis === task.startsAtMillis;
    transaction.update(ref, {
      reminderSendingAt: claimedAt,
      ...(!sameReminder ? {
        reminderDeliveryStartsAtMillis: task.startsAtMillis,
        reminderExpoSentAt: FieldValue.delete(),
        reminderWebSentAt: FieldValue.delete(),
        reminderTelegramSentAt: FieldValue.delete(),
      } : {}),
    });
    return {
      ref,
      title: String(value.title ?? 'Lịch hẹn'),
      startsAt: value.startsAt as Timestamp,
      claimedAt,
      expoSent: sameReminder && value.reminderExpoSentAt instanceof Timestamp,
      webSent: sameReminder && value.reminderWebSentAt instanceof Timestamp,
      telegramSent: sameReminder && value.reminderTelegramSentAt instanceof Timestamp,
    } satisfies ReminderClaim;
  });
}

async function markReminderChannelSent(
  claim: ReminderClaim,
  task: ReminderTask,
  channel: 'expo' | 'web' | 'telegram',
) {
  await db.runTransaction(async transaction => {
    const snapshot = await transaction.get(claim.ref);
    if (!snapshot.exists) throw new Error('Event disappeared during reminder delivery.');
    const value = snapshot.data()!;
    if (!(value.reminderSendingAt instanceof Timestamp)
      || value.reminderSendingAt.toMillis() !== claim.claimedAt.toMillis()
      || value.reminderDeliveryStartsAtMillis !== task.startsAtMillis
      || (value.status ?? 'scheduled') !== 'scheduled'
      || !(value.startsAt instanceof Timestamp)
      || value.startsAt.toMillis() !== task.startsAtMillis
      || value.reminderSentAt != null) {
      throw new Error('Event reminder delivery claim is no longer valid.');
    }
    transaction.update(claim.ref, {
      [channel === 'expo' ? 'reminderExpoSentAt'
        : channel === 'web' ? 'reminderWebSentAt' : 'reminderTelegramSentAt']: Timestamp.now(),
    });
  });
}

async function releaseReminderClaim(ref: FirebaseFirestore.DocumentReference, claimedAt: Timestamp) {
  await db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) return;
    const value = snapshot.data()!;
    if (value.reminderSendingAt instanceof Timestamp
      && value.reminderSendingAt.toMillis() === claimedAt.toMillis()
      && value.reminderSentAt == null) {
      transaction.update(ref, {reminderSendingAt: FieldValue.delete()});
    }
  });
}

async function finishReminderClaim(ref: FirebaseFirestore.DocumentReference, claimedAt: Timestamp, task: ReminderTask) {
  await db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) return;
    const value = snapshot.data()!;
    if (!(value.reminderSendingAt instanceof Timestamp)
      || value.reminderSendingAt.toMillis() !== claimedAt.toMillis()) return;
    if ((value.status ?? 'scheduled') === 'scheduled'
      && value.startsAt instanceof Timestamp
      && value.startsAt.toMillis() === task.startsAtMillis
      && value.reminderDeliveryStartsAtMillis === task.startsAtMillis
      && value.reminderExpoSentAt instanceof Timestamp
      && value.reminderWebSentAt instanceof Timestamp
      && value.reminderTelegramSentAt instanceof Timestamp) {
      transaction.update(ref, {
        reminderSentAt: Timestamp.now(),
        reminderSendingAt: FieldValue.delete(),
      });
    } else {
      transaction.update(ref, {reminderSendingAt: FieldValue.delete()});
    }
  });
}

async function deliverReminder(task: ReminderTask) {
  const now = Date.now();
  if (task.startsAtMillis <= now) return;
  const claim = await claimReminder(task);
  if (!claim) return;

  try {
    const tokenSnapshot = await db.collectionGroup('pushTokens').get();
    const {expoTokens, webTokens, refsByToken} = tokensByKind(tokenSnapshot.docs);
    const channels: Array<Promise<void>> = [];
    if (!claim.expoSent) {
      channels.push(sendReminderChannel(task, claim.title, claim.startsAt.toDate(), 'expo', expoTokens, refsByToken)
        .then(() => markReminderChannelSent(claim, task, 'expo')));
    }
    if (!claim.webSent) {
      channels.push(sendReminderChannel(task, claim.title, claim.startsAt.toDate(), 'web', webTokens, refsByToken)
        .then(() => markReminderChannelSent(claim, task, 'web')));
    }
    if (!claim.telegramSent) {
      channels.push(sendReminderChannel(task, claim.title, claim.startsAt.toDate(), 'telegram', [], refsByToken)
        .then(() => markReminderChannelSent(claim, task, 'telegram')));
    }
    const results = await Promise.allSettled(channels);
    const failed = results.find(result => result.status === 'rejected');
    if (failed?.status === 'rejected') throw failed.reason;
    await finishReminderClaim(claim.ref, claim.claimedAt, task);
  } catch (error) {
    await releaseReminderClaim(claim.ref, claim.claimedAt).catch(releaseError =>
      console.error('Failed to release event reminder claim', releaseError));
    throw error;
  }
}

async function loadEventForTask(task: ReminderTask) {
  const snapshot = await db.doc(`projects/${task.projectId}/events/${task.eventId}`).get();
  if (!snapshot.exists) return false;
  const value = snapshot.data()!;
  return isScheduledEvent(value) && value.startsAt.toMillis() === task.startsAtMillis;
}

export const scheduleEventReminderOnWrite = onDocumentWritten(
  {document: 'projects/{projectId}/events/{eventId}', region: REGION, retry: true},
  async event => {
    if (!event.data?.after.exists) return;
    const value = event.data.after.data();
    if (!value || !isScheduledEvent(value)) return;

    if (event.data.before.exists) {
      const before = event.data.before.data();
      if (before && (before.status ?? 'scheduled') === (value.status ?? 'scheduled')
        && before.startsAt instanceof Timestamp
        && before.startsAt.toMillis() === value.startsAt.toMillis()
        && before.reminderSentAt == null) return;
    }

    await enqueueReminderTask({
      projectId: event.params.projectId,
      eventId: event.params.eventId,
      startsAtMillis: value.startsAt.toMillis(),
      phase: 'deliver',
    });
  }
);

export const dispatchEventReminder = onTaskDispatched<ReminderTask>(
  {
    region: REGION,
    timeoutSeconds: 540,
    secrets: [telegramBotTokenSecret],
    retryConfig: {
      maxAttempts: 20,
      maxRetrySeconds: 600,
      minBackoffSeconds: 1,
      maxBackoffSeconds: 30,
    },
  },
  async request => {
    const task = request.data;
    if (!task || typeof task.projectId !== 'string' || typeof task.eventId !== 'string'
      || !Number.isFinite(task.startsAtMillis) || !['prepare', 'deliver'].includes(task.phase)) {
      throw new Error('Invalid event reminder task payload.');
    }
    if (!await loadEventForTask(task)) return;

    const now = Date.now();
    const reminderAtMillis = task.startsAtMillis - REMINDER_LEAD_MS;
    if (task.phase === 'prepare' && reminderAtMillis > now) {
      await enqueueReminderTask(task, now);
      return;
    }
    if (reminderAtMillis > now) {
      await enqueueReminderTask(task, now);
      return;
    }
    await deliverReminder(task);
  }
);

async function enqueueUpcomingReminders(maxStartsAtMillis: number) {
  const now = Date.now();
  let cursor: QueryDocumentSnapshot | undefined;
  let scheduled = 0;

  while (true) {
    let query = db.collectionGroup('events')
      .where('reminderSentAt', '==', null)
      .where('startsAt', '>', Timestamp.fromMillis(now))
      .where('startsAt', '<=', Timestamp.fromMillis(maxStartsAtMillis))
      .orderBy('startsAt')
      .limit(200);
    if (cursor) query = query.startAfter(cursor);
    const page = await query.get();
    if (page.empty) break;

    await Promise.all(page.docs.map(async snapshot => {
      const value = snapshot.data();
      if (!isScheduledEvent(value)) return;
      const projectId = snapshot.ref.parent.parent?.id;
      if (!projectId) return;
      const queued = await enqueueReminderTask({
        projectId,
        eventId: snapshot.id,
        startsAtMillis: value.startsAt.toMillis(),
        phase: 'deliver',
      });
      if (queued) scheduled += 1;
    }));

    cursor = page.docs[page.docs.length - 1];
    if (page.size < 200) break;
  }

  return scheduled;
}

export const ensureUpcomingEventReminders = onCall(
  {region: REGION, timeoutSeconds: 540},
  async request => {
    if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'Bạn cần đăng nhập.');
    const maxStartsAtMillis = Date.now() + MAX_TASK_AHEAD_MS + REMINDER_LEAD_MS;
    const scheduled = await enqueueUpcomingReminders(maxStartsAtMillis);
    return {scheduled};
  }
);

export const backfillEventRemindersDaily = onSchedule(
  {schedule: 'every day 00:05', timeZone: VIETNAM_TIME_ZONE, region: REGION},
  async () => {
    const maxStartsAtMillis = Date.now() + MAX_TASK_AHEAD_MS + REMINDER_LEAD_MS;
    const scheduled = await enqueueUpcomingReminders(maxStartsAtMillis);
    let staleTokensDeleted = 0;
    try {
      staleTokensDeleted = await pruneStalePushTokens();
    } catch (error) {
      console.error('stale push token cleanup failed', error);
    }
    console.info('event reminder task backfill', {scheduled, staleTokensDeleted});
  }
);
