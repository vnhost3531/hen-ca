import * as Device from 'expo-device';
import type * as ExpoNotifications from 'expo-notifications';
import Constants from 'expo-constants';
import {
  deleteDoc,
  doc,
  getDocFromServer,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { Platform } from 'react-native';
import {httpsCallable} from 'firebase/functions';
import { db, functions } from './firebase';
import {VIETNAM_TIME_ZONE} from './vietnamTime';
import {appPushTokens, appWebPushTokens, sendAppPush, sendWebPush} from './appPush';
import {registerWebPushToken, showWebNotification, unregisterWebPushToken} from './webNotifications';

// Expo Notifications installs a push-token listener as a package side effect.
// Load it only on native so its unsupported-web warning never runs in browsers.
const Notifications: typeof import('expo-notifications') = Platform.OS === 'web'
  ? {} as typeof import('expo-notifications')
  : require('expo-notifications') as typeof import('expo-notifications');

// The web build has no scheduled local notifications, so every native path is
// gated behind this flag while the shared fan-out keeps working on both.
const WEB = Platform.OS === 'web';

const ALARM_CHANNEL_ID = 'hen-ca-alarm-v4';
const ALARM_SOUND = 'custom_sound.wav';
const CHAT_SOUND = 'chat_sound.wav';
export const DELETION_CHANNEL_ID = 'hen-ca-deletion-v4';
const DIRECT_MESSAGE_CHANNEL_ID = 'hen-ca-direct-message-v6';
const PUSH_TOKEN_REFRESH_MS=12*60*60*1000;
const PUSH_TOKEN_RETRY_MS=60*1000;
const RECONCILE_COOLDOWN_MS=60*1000;
let nativePushTokenSync:{uid:string;at:number;succeeded:boolean;task?:Promise<boolean>}|undefined;
let reminderReconcileAt=0;
let reminderReconcileTask:Promise<void>|undefined;

async function ensureDirectMessageChannel() {
  if (WEB || Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(DIRECT_MESSAGE_CHANNEL_ID, {
    name: 'Tin nhắn riêng', importance: Notifications.AndroidImportance.HIGH,
    sound: CHAT_SOUND, vibrationPattern: [0, 250],
  });
}

export async function cancelAllEventRemindersLocally() {
  if (WEB) return;
  await reminderSync.catch(() => {});
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(scheduled
    .filter(item => item.content.data?.kind === 'event-reminder')
    .map(item => Notifications.cancelScheduledNotificationAsync(item.identifier)));
}

export async function ensureDeletionChannel() {
  if (WEB || Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(DELETION_CHANNEL_ID, {
    name: 'Lịch hẹn bị xóa', importance: Notifications.AndroidImportance.MAX,
    sound: ALARM_SOUND, vibrationPattern: [0, 500, 300, 500],
  });
}

export async function cancelEventReminderLocally(projectId: string, eventId: string) {
  if (WEB) return;
  await reminderSync.catch(() => {});
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(scheduled.filter(item => item.content.data?.kind === 'event-reminder'
    && item.content.data.eventId === eventId
    && (!item.content.data.projectId || item.content.data.projectId === projectId))
    .map(item => Notifications.cancelScheduledNotificationAsync(item.identifier)));
}

// On return to the app, reconcile persisted reminders even if the project page
// was closed when another member deleted an event. Offline errors retain alarms.
export function reconcileDeletedReminders() {
  if (WEB) return Promise.resolve();
  if (reminderReconcileTask) return reminderReconcileTask;
  if (Date.now()-reminderReconcileAt<RECONCILE_COOLDOWN_MS) return Promise.resolve();
  reminderReconcileAt=Date.now();
  reminderReconcileTask=(async()=>{
    await reminderSync.catch(() => {});
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(scheduled.map(async item => {
      const data = item.content.data;
      if (data?.kind !== 'event-reminder' || typeof data.projectId !== 'string' || typeof data.eventId !== 'string') return;
      const snapshot = await getDocFromServer(doc(db, 'projects', data.projectId, 'events', data.eventId));
      if (!snapshot.exists()) await Notifications.cancelScheduledNotificationAsync(item.identifier);
    }));
  })().finally(()=>{reminderReconcileTask=undefined;});
  return reminderReconcileTask;
}

export function listenForEventDeletions() {
  if (WEB) return () => {};
  const cancel = (notification: ExpoNotifications.Notification) => {
    const data = notification.request.content.data;
    if ((data?.kind === 'event-deleted' || data?.kind === 'event-cancelled') && typeof data.projectId === 'string' && typeof data.eventId === 'string') {
      cancelEventReminderLocally(data.projectId, data.eventId).catch(error => console.info('Không hủy được nhắc cục bộ.', error));
    }
  };
  const received = Notifications.addNotificationReceivedListener(cancel);
  const opened = Notifications.addNotificationResponseReceivedListener(response => cancel(response.notification));
  return () => { received.remove(); opened.remove(); };
}

export async function clearPresentedChatNotification(threadKey: string) {
  if (WEB) return;
  const presented = await Notifications.getPresentedNotificationsAsync();
  await Promise.all(presented
    .filter(item => item.request.content.data?.threadKey === threadKey)
    .map(item => Notifications.dismissNotificationAsync(item.request.identifier)));
}

let pendingChatMessageOpen: (() => void) | null = null;
let chatMessageOpenHandler: ((open: () => void) => void) | null = null;
const handledChatNotificationIds = new Map<string, number>();

function queueChatMessageOpen(open: () => void) {
  if (chatMessageOpenHandler) {
    chatMessageOpenHandler(open);
    return;
  }
  pendingChatMessageOpen = open;
}

export function listenForPendingChatMessageOpen(onOpen: (open: () => void) => void) {
  chatMessageOpenHandler = onOpen;
  if (pendingChatMessageOpen) {
    const open = pendingChatMessageOpen;
    pendingChatMessageOpen = null;
    onOpen(open);
  }
  return () => {
    if (chatMessageOpenHandler === onOpen) chatMessageOpenHandler = null;
  };
}

function openChatMessage(notification: ExpoNotifications.Notification) {
  const data = notification.request.content.data;
  if (data?.type === 'project-message' && typeof data.projectId === 'string') {
    const projectId = data.projectId;
    import('expo-router').then(({router}) => {
      if (projectId === '_common') {
        queueChatMessageOpen(() => router.push('/(app)/chat/group'));
        return;
      }
      queueChatMessageOpen(() => router.push({pathname: '/(app)/projects/[projectId]/chat', params: {projectId}}));
    }).catch(error => console.info('Unable to open group chat notification.', error));
    return;
  }
  if (data?.type === 'event-comment' && typeof data.projectId === 'string' && typeof data.eventId === 'string') {
    const {projectId, eventId} = data;
    import('expo-router').then(({router}) => queueChatMessageOpen(() => router.push({
      pathname: '/(app)/projects/[projectId]/events/[eventId]',
      params: {projectId, eventId},
    }))).catch(error => console.info('Unable to open event comment notification.', error));
    return;
  }
  if (data?.type !== 'direct-message' || typeof data.senderId !== 'string') return;
  const senderName = typeof data.senderName === 'string' ? data.senderName : 'Người dùng';
  import('expo-router').then(({router}) => queueChatMessageOpen(() => router.push({
    pathname: '/(app)/chat/direct/[uid]',
    params: {uid: String(data.senderId), name: senderName},
  }))).catch(error => console.info('Unable to open direct message notification.', error));
}

export function listenForChatMessageOpens() {
  if (WEB) return () => {};
  const handleResponse = (response: ExpoNotifications.NotificationResponse) => {
    const data = response.notification.request.content.data;
    const notificationId = typeof data?.notificationId === 'string'
      ? `message:${data.notificationId}`
      : `request:${response.notification.request.identifier}`;
    const now = Date.now();
    for (const [id, handledAt] of handledChatNotificationIds) {
      if (now - handledAt > 10_000) handledChatNotificationIds.delete(id);
    }
    const handledAt = handledChatNotificationIds.get(notificationId);
    if (handledAt && now - handledAt < 10_000) return;
    handledChatNotificationIds.set(notificationId, now);
    openChatMessage(response.notification);
    void Notifications.clearLastNotificationResponseAsync().catch(() => {});
  };
  const opened = Notifications.addNotificationResponseReceivedListener(handleResponse);
  Notifications.getLastNotificationResponseAsync().then(response => {
    if (response) handleResponse(response);
  }).catch(error => console.info('Could not read chat notification response.', error));
  return () => opened.remove();
}
let reminderSync: Promise<void> = Promise.resolve();
export function syncProjectReminders(projectId: string, _events: {id:string;title:string;startsAt:{toDate():Date}}[]) {
  if (WEB) return Promise.resolve();
  reminderSync = reminderSync.catch(() => {}).then(async () => {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    for (const item of scheduled) {
      const data = item.content.data;
      if (data?.kind === 'event-reminder' && (!data.projectId || data.projectId === projectId)) {
        await Notifications.cancelScheduledNotificationAsync(item.identifier);
      }
    }
  });
  return reminderSync;
}

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

async function ensureAlarmChannel() {
  if (WEB || Platform.OS !== 'android') return;

  await Notifications.setNotificationChannelAsync(ALARM_CHANNEL_ID, {
    name: 'Thông báo lịch hẹn',
    importance: Notifications.AndroidImportance.MAX,
    sound: ALARM_SOUND,
    vibrationPattern: [0, 500, 300, 500, 300, 500],
  });
}

export function registerPushToken(uid: string) {
  if (WEB) return registerWebPushToken(uid);
  const now=Date.now();
  if(nativePushTokenSync?.uid===uid){
    if(nativePushTokenSync.task)return nativePushTokenSync.task;
    if(now-nativePushTokenSync.at<(nativePushTokenSync.succeeded?PUSH_TOKEN_REFRESH_MS:PUSH_TOKEN_RETRY_MS))return Promise.resolve();
  }
  const task=registerNativePushToken(uid);
  nativePushTokenSync={uid,at:now,succeeded:false,task};
  void task.then(succeeded=>{if(nativePushTokenSync?.task===task)nativePushTokenSync={uid,at:Date.now(),succeeded};},()=>{
    if(nativePushTokenSync?.task===task)nativePushTokenSync=undefined;
  });
  return task;
}

async function registerNativePushToken(uid:string):Promise<boolean>{
  await ensureDeletionChannel();
  await ensureDirectMessageChannel();
  if (!Device.isDevice) return false;

  const permission = await Notifications.getPermissionsAsync();

  const status =
    permission.status === 'granted'
      ? permission.status
      : (await Notifications.requestPermissionsAsync()).status;

  if (status !== 'granted') return false;

  await ensureAlarmChannel();

  const projectId =
    process.env.EXPO_PUBLIC_EAS_PROJECT_ID ||
    Constants.expoConfig?.extra?.eas?.projectId;

  if (!projectId || projectId.startsWith('REPLACE_')) return false;

  const token = (
    await Notifications.getExpoPushTokenAsync({
      projectId,
    })
  ).data;

  const id = encodeURIComponent(token);

  await setDoc(
    doc(db, 'users', uid, 'pushTokens', id),
    {
      token,
      platform: Device.osName ?? 'unknown',
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  return true;
}

export async function unregisterPushTokens(uid: string) {
  if (!uid) return;
  try {
    if (WEB) {
      await unregisterWebPushToken(uid);
      return;
    }
    const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID || Constants.expoConfig?.extra?.eas?.projectId;
    if (!projectId || projectId.startsWith('REPLACE_')) return;
    const token = (await Notifications.getExpoPushTokenAsync({projectId})).data;
    if (!token) return;
    await deleteDoc(doc(db, 'users', uid, 'pushTokens', encodeURIComponent(token)));
  } catch (error) {
    console.info('Chưa gỡ được token thông báo.', error);
  }
}

function notificationCustomerTitle(title: string, startsAt: Date) {
  const date = new Intl.DateTimeFormat('en-GB',{timeZone:VIETNAM_TIME_ZONE,day:'2-digit',month:'2-digit',year:'numeric'}).format(startsAt);
  const time = new Intl.DateTimeFormat('en-GB',{timeZone:VIETNAM_TIME_ZONE,hour:'2-digit',minute:'2-digit',hour12:false}).format(startsAt);
  return `${time} - ${date} - ${title}`;
}
export async function notifyEventCreatedLocally(title: string, startsAt: Date) {
  if (WEB) {
    showWebNotification('🔔 Lịch hẹn mới', {
      body: `Khách hàng: ${notificationCustomerTitle(title,startsAt)}`,
      sound: '/sounds/custom_sound.wav',
      data: {kind: 'event-created'},
    });
    return;
  }
  const permission = await Notifications.getPermissionsAsync();

  const status =
    permission.status === 'granted'
      ? permission.status
      : (await Notifications.requestPermissionsAsync()).status;

  if (status !== 'granted') return;

  await ensureAlarmChannel();

  await Notifications.scheduleNotificationAsync({
    content: {
      title: '🔔 Lịch hẹn mới',
      body: `Khách hàng: ${notificationCustomerTitle(title,startsAt)}`,
      sound: ALARM_SOUND,
    },
    trigger:
      Platform.OS === 'android'
        ? {
            type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
            seconds: 1,
            channelId: ALARM_CHANNEL_ID,
          }
        : null,
  });
}
export async function sendEventPushToAllUsers(
  projectId: string,
  creatorUid: string,
  title: string,
  eventId: string,
  startsAt: Date
) {
  const send = httpsCallable(functions, 'sendEventPush');
  await send({
    title: '🔔 Lịch hẹn mới',
    body: `Khách hàng: ${notificationCustomerTitle(title, startsAt)}`,
    data: {kind: 'event-created', projectId, eventId},
    includeCreator: WEB,
  });
}

export async function sendEventCancelledPush(projectId: string, eventId: string, title: string, startsAt: Date) {
  const [tokens, webTokens] = await Promise.all([appPushTokens(), appWebPushTokens()]);
  if (tokens.length) {
    await sendAppPush(tokens.map(to => ({
      to, title:'Khách hủy', body:`Khách hủy: ${notificationCustomerTitle(title,startsAt)}`,
      sound:ALARM_SOUND, channelId:ALARM_CHANNEL_ID,
      data:{kind:'event-cancelled',projectId,eventId},
    })));
  }
  if (webTokens.length) {
    await sendWebPush(webTokens.map(to => ({
      to, title:'Khách hủy', body:`Khách hủy: ${notificationCustomerTitle(title,startsAt)}`,
      data:{kind:'event-cancelled',projectId,eventId},
    })));
  }
}
export async function notifyEventRestoredLocally(title: string, startsAt: Date) {
  if (WEB) {
    showWebNotification('Khách đã trở lại', {body: `Khách đã trở lại: ${notificationCustomerTitle(title,startsAt)}`, sound: '/sounds/custom_sound.wav'});
    return;
  }
  const permission = await Notifications.getPermissionsAsync();
  const status = permission.status === 'granted'
    ? permission.status
    : (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return;
  await ensureAlarmChannel();
  await Notifications.scheduleNotificationAsync({
    content: {title: 'Khách đã trở lại', body: `Khách đã trở lại: ${notificationCustomerTitle(title,startsAt)}`, sound: ALARM_SOUND},
    trigger: Platform.OS === 'android'
      ? {type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 1, channelId: ALARM_CHANNEL_ID}
      : null,
  });
}
export async function sendEventRestoredPush(projectId: string, eventId: string, title: string, startsAt: Date, excludeUid?: string) {
  const [tokens, webTokens] = await Promise.all([
    appPushTokens(excludeUid),
    appWebPushTokens(excludeUid),
  ]);
  if (tokens.length) {
    await sendAppPush(tokens.map(to => ({
      to,
      title: 'Khách đã trở lại',
      body: `Khách đã trở lại: ${notificationCustomerTitle(title,startsAt)}`,
      sound: ALARM_SOUND,
      channelId: ALARM_CHANNEL_ID,
      data: {kind: 'event-restored', projectId, eventId},
    })));
  }
  if (webTokens.length) {
    await sendWebPush(webTokens.map(to => ({
      to,
      title: 'Khách đã trở lại',
      body: `Khách đã trở lại: ${notificationCustomerTitle(title,startsAt)}`,
      data: {kind: 'event-restored', projectId, eventId},
    })));
  }
}
