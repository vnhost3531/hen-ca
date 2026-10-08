import {getFirestore} from 'firebase-admin/firestore';
import {getMessaging} from 'firebase-admin/messaging';
import {onDocumentCreated, onDocumentUpdated} from 'firebase-functions/v2/firestore';
import {sendPush} from './expoPush.js';
import {sendTelegramNotification, telegramBotTokenSecret} from './telegram.js';

const VIETNAM_TIME_ZONE = 'Asia/Ho_Chi_Minh';

function formatQuickTakeNotification(value: Record<string, unknown>) {
  const timestamp = value.startsAt as {toDate?: () => Date} | undefined;
  const startsAt = timestamp?.toDate?.();
  const time = startsAt instanceof Date && Number.isFinite(startsAt.getTime())
    ? new Intl.DateTimeFormat('en-GB', {
      timeZone: VIETNAM_TIME_ZONE, hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(startsAt)
    : '';
  const title = String(value.title ?? 'Lịch hẹn');
  const note = typeof value.completionNotes === 'string' ? value.completionNotes.trim() : '';
  const parts = [`Lấy nhanh ${String(value.quickTakeSongCount)} bài`, time, title];
  if (note) parts.push(note);
  return parts.filter(Boolean).join(' - ');
}

// Event creation pushes are sent from the server so every registered device
// receives the same event notification.
export const notifyEventCreated = onDocumentCreated(
  {document: 'projects/{projectId}/events/{eventId}', region: 'asia-east2'},
  async event => {
    const snapshot = event.data;
    if (!snapshot) return;
    const value = snapshot.data();
    const db = getFirestore();
    const tokens = await db.collectionGroup('pushTokens').get();
    const expoTokens: string[] = [];
    const webTokens: string[] = [];
    for (const tokenDoc of tokens.docs) {
      const token = tokenDoc.get('token');
      if (typeof token !== 'string') continue;
      if (tokenDoc.get('platform') === 'web') webTokens.push(token);
      else expoTokens.push(token);
    }
    const data = {
      kind: 'event-created',
      projectId: event.params.projectId,
      eventId: event.params.eventId,
    };
    const title = '🔔 Lịch hẹn mới';
    const startsAt = value.startsAt?.toDate?.();
    const date = startsAt
      ? new Intl.DateTimeFormat('en-GB', {timeZone: VIETNAM_TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric'}).format(startsAt)
      : '';
    const time = startsAt
      ? new Intl.DateTimeFormat('en-GB', {timeZone: VIETNAM_TIME_ZONE, hour: '2-digit', minute: '2-digit', hour12: false}).format(startsAt)
      : '';
    const body = `Khách hàng: ${time}${date ? ` - ${date}` : ''} - ${String(value.title ?? 'Lịch hẹn')}`;
    console.info('event-created push fan-out', {
      projectId: event.params.projectId,
      eventId: event.params.eventId,
      expoTokens: expoTokens.length,
      webTokens: webTokens.length,
    });
    if (expoTokens.length) {
      await sendPush(expoTokens, title, body, data, {sound: 'custom_sound.wav', channelId: 'hen-ca-alarm-v4'});
    }
    if (webTokens.length) {
      const uniqueWebTokens = [...new Set(webTokens)];
      const result = await getMessaging().sendEachForMulticast({
        tokens: uniqueWebTokens,
        notification: {title, body},
        data,
        webpush: {headers: {Urgency: 'high'}, notification: {icon: '/icon-192.png', badge: '/icon-192.png'}},
      });
      console.info('event-created web push result', {
        successCount: result.successCount,
        failureCount: result.failureCount,
        failures: result.responses.filter(response => !response.success).map(response => response.error?.code),
      });
      await Promise.all(result.responses.map((response, index) => {
        const code = response.error?.code;
        if (response.success || (code !== 'messaging/registration-token-not-registered' && code !== 'messaging/invalid-registration-token')) return undefined;
        return db.collectionGroup('pushTokens').get().then(snapshot => Promise.all(snapshot.docs
          .filter(tokenDoc => tokenDoc.get('token') === uniqueWebTokens[index])
          .map(tokenDoc => tokenDoc.ref.delete())));
      }));
    }
  }
);

export const notifyEventUpdated = onDocumentUpdated(
  {document: 'projects/{projectId}/events/{eventId}', region: 'asia-east2'},
  async event => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after) return;
    const previousStartsAt = before?.startsAt?.toMillis?.();
    const currentStartsAt = after?.startsAt?.toMillis?.();
    const startsAt = after?.startsAt?.toDate?.();
    const previousEditCount = Array.isArray(before?.scheduleEditHistory) ? before.scheduleEditHistory.length : 0;
    const currentEditCount = Array.isArray(after?.scheduleEditHistory) ? after.scheduleEditHistory.length : 0;
    const scheduleDetailsChanged = previousStartsAt !== currentStartsAt
      || before?.title !== after?.title
      || (before?.phoneNumber ?? '') !== (after?.phoneNumber ?? '');
    const quickTakeCount = after.quickTakeSongCount;
    const quickTakeAdded = before.quickTakeSongCount == null
      && typeof quickTakeCount === 'number'
      && Number.isInteger(quickTakeCount)
      && quickTakeCount > 0;
    const scheduleUpdate = !!startsAt && (scheduleDetailsChanged || currentEditCount > previousEditCount);
    if (!quickTakeAdded && !scheduleUpdate) return;

    const db = getFirestore();
    const tokens = await db.collectionGroup('pushTokens').get();
    const expoTokens: string[] = [];
    const webTokens: string[] = [];
    for (const tokenDoc of tokens.docs) {
      const token = tokenDoc.get('token');
      if (typeof token !== 'string') continue;
      if (tokenDoc.get('platform') === 'web') webTokens.push(token);
      else expoTokens.push(token);
    }
    const data = {kind: 'event-updated', projectId: event.params.projectId, eventId: event.params.eventId};
    const notifications: Array<{title: string; body: string}> = [];
    if (quickTakeAdded) {
      notifications.push({title: '⚡ Lịch hẹn có lấy nhanh', body: formatQuickTakeNotification(after)});
    }
    if (scheduleUpdate) {
      const date = new Intl.DateTimeFormat('en-GB', {timeZone: VIETNAM_TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric'}).format(startsAt);
      const time = new Intl.DateTimeFormat('en-GB', {timeZone: VIETNAM_TIME_ZONE, hour: '2-digit', minute: '2-digit', hour12: false}).format(startsAt);
      notifications.push({
        title: '🗓️ Lịch hẹn đã sửa',
        body: `Lịch hẹn đã được sửa: ${time} - ${date} - ${String(after.title ?? 'Lịch hẹn')}`,
      });
    }

    const uniqueWebTokens = [...new Set(webTokens)];
    for (const notification of notifications) {
      if (expoTokens.length) {
        await sendPush(expoTokens, notification.title, notification.body, data, {sound: 'custom_sound.wav', channelId: 'hen-ca-alarm-v4'});
      }
      if (uniqueWebTokens.length) {
        const result = await getMessaging().sendEachForMulticast({
          tokens: uniqueWebTokens,
          notification,
          data,
          webpush: {headers: {Urgency: 'high'}, notification: {icon: '/icon-192.png', badge: '/icon-192.png'}},
        });
        await Promise.all(result.responses.map((response, index) => {
          const code = response.error?.code;
          if (response.success || (code !== 'messaging/registration-token-not-registered' && code !== 'messaging/invalid-registration-token')) return undefined;
          return Promise.all(tokens.docs
            .filter(tokenDoc => tokenDoc.get('token') === uniqueWebTokens[index])
            .map(tokenDoc => tokenDoc.ref.delete()));
        }));
      }
    }
  },
);

function formatTelegramEvent(title: unknown, startsAtValue: unknown) {
  const timestamp = startsAtValue as {toDate?: () => Date} | undefined;
  const startsAt = timestamp?.toDate?.();
  const eventTitle = String(title ?? 'Lịch hẹn');
  if (!(startsAt instanceof Date) || !Number.isFinite(startsAt.getTime())) return eventTitle;
  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone: VIETNAM_TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric',
  }).format(startsAt);
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: VIETNAM_TIME_ZONE, hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(startsAt);
  return `${time} - ${date} - ${eventTitle}`;
}

export const notifyEventCreatedTelegram = onDocumentCreated(
  {
    document: 'projects/{projectId}/events/{eventId}',
    region: 'asia-east2',
    secrets: [telegramBotTokenSecret],
  },
  async event => {
    const value = event.data?.data();
    if (!value) return;
    await sendTelegramNotification('🔔 Lịch hẹn mới', `Khách hàng: ${formatTelegramEvent(value.title, value.startsAt)}`);
  },
);

export const notifyEventStatusChangedTelegram = onDocumentUpdated(
  {
    document: 'projects/{projectId}/events/{eventId}',
    region: 'asia-east2',
    secrets: [telegramBotTokenSecret],
  },
  async event => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after) return;
    const previousStatus = before.status ?? 'scheduled';
    const currentStatus = after.status ?? 'scheduled';
    const details = formatTelegramEvent(after.title, after.startsAt);
    const quickTakeCount = after.quickTakeSongCount;
    const quickTakeAdded = before.quickTakeSongCount == null
      && typeof quickTakeCount === 'number'
      && Number.isInteger(quickTakeCount)
      && quickTakeCount > 0;
    const previousEditCount = Array.isArray(before.scheduleEditHistory) ? before.scheduleEditHistory.length : 0;
    const currentEditCount = Array.isArray(after.scheduleEditHistory) ? after.scheduleEditHistory.length : 0;
    const scheduleDetailsChanged = before.startsAt?.toMillis?.() !== after.startsAt?.toMillis?.()
      || before.title !== after.title
      || (before.phoneNumber ?? '') !== (after.phoneNumber ?? '');
    if (quickTakeAdded) {
      await sendTelegramNotification('⚡ Lịch hẹn có lấy nhanh', formatQuickTakeNotification(after));
    }
    if (scheduleDetailsChanged || currentEditCount > previousEditCount) {
      await sendTelegramNotification('🗓️ Lịch hẹn đã sửa', `Lịch hẹn đã được sửa: ${details}`);
    }
    if (currentStatus === 'cancelled' && previousStatus !== 'cancelled') {
      await sendTelegramNotification('Khách hủy', `Khách hủy: ${details}`);
    } else if (previousStatus === 'cancelled' && currentStatus === 'scheduled') {
      await sendTelegramNotification('Khách đã trở lại', `Khách đã trở lại: ${details}`);
    }
  },
);

export const notifyEventDeletedTelegram = onDocumentCreated(
  {
    document: 'eventDeletionJobs/{jobId}',
    region: 'asia-east2',
    secrets: [telegramBotTokenSecret],
  },
  async event => {
    const job = event.data?.data();
    const deletedEvents = job?.events as Array<{title?: unknown}> | undefined;
    if (!job?.notify || !deletedEvents?.length) return;
    const title = String(deletedEvents[0].title ?? 'Lịch hẹn');
    await sendTelegramNotification('Lịch hẹn đã bị xóa', job.deletedByName==='Sơn'?`Sơn đã xóa lịch: ${title}`:`${title} đã bị hủy.`);
  },
);
