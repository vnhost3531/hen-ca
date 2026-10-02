import {collectionGroup, deleteDoc, doc, getDocs, serverTimestamp, setDoc} from 'firebase/firestore';
import {getMessaging, getToken, isSupported, onMessage, type Messaging} from 'firebase/messaging';
import {Platform} from 'react-native';
import {firebaseApp, db} from './firebase';

// Web push needs a VAPID key (Firebase console > Cloud Messaging > Web Push
// certificates). Without it the app runs normally, only push stays disabled.
const VAPID_KEY = process.env.EXPO_PUBLIC_FIREBASE_VAPID_KEY ?? '';
export const WEB_SERVICE_WORKER_PATH = '/service-worker.js';

export type WebPushState = 'unsupported' | 'needs-vapid' | 'prompt' | 'granted' | 'denied';

type WebNotificationOptions = {
  body?: string;
  sound?: string;
  icon?: string;
  data?: Record<string, unknown>;
};

export function isWebRuntime() {
  return Platform.OS === 'web' && typeof window !== 'undefined';
}

// iOS only delivers Web Push to a PWA added to the home screen.
export function isIosHomeScreen() {
  if (!isWebRuntime()) return false;
  const navigatorWithStandalone = navigator as Navigator & {standalone?: boolean};
  return navigatorWithStandalone.standalone === true
    || window.matchMedia('(display-mode: standalone)').matches;
}

export function isIosBrowser() {
  if (!isWebRuntime()) return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

export function webPushSupport(): {supported: boolean; reason: 'ok' | 'insecure' | 'no-sw' | 'no-push'} {
  if (!isWebRuntime()) return {supported: false, reason: 'no-sw'};
  if (!window.isSecureContext) return {supported: false, reason: 'insecure'};
  if (!('serviceWorker' in navigator)) return {supported: false, reason: 'no-sw'};
  if (!('Notification' in window) || !('PushManager' in window)) return {supported: false, reason: 'no-push'};
  return {supported: true, reason: 'ok'};
}

// The app-scope worker owns the visible notifications; Firebase messaging only
// supplies the push subscription used to mint the FCM token.
export async function registerWebServiceWorker() {
  if (!webPushSupport().supported) return null;
  try {
    await navigator.serviceWorker.register(WEB_SERVICE_WORKER_PATH, {scope: '/', updateViaCache: 'none'});
    return await navigator.serviceWorker.ready;
  } catch (error) {
    console.info('Chưa đăng ký được service worker.', error);
    return null;
  }
}

let messaging: Messaging | null = null;

async function webMessaging() {
  if (messaging) return messaging;
  if (!(await isSupported())) return null;
  messaging = getMessaging(firebaseApp);
  return messaging;
}

export async function webPushState(): Promise<WebPushState> {
  if (!webPushSupport().supported) return 'unsupported';
  if (!VAPID_KEY || VAPID_KEY.startsWith('REPLACE_')) return 'needs-vapid';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  return 'prompt';
}

export async function requestWebNotificationPermission() {
  if (!webPushSupport().supported) return false;
  const permission = Notification.permission === 'granted'
    ? 'granted'
    : await Notification.requestPermission();
  if (permission !== 'granted') return false;
  const registration = await registerWebServiceWorker();
  if (!registration) return false;
  return true;
}

export async function registerWebPushToken(uid: string) {
  if (await webPushState() !== 'granted') return null;

  const instance = await webMessaging();
  if (!instance) return null;

  const registration = await registerWebServiceWorker();
  if (!registration) return null;

  const token = await getToken(instance, {
    vapidKey: VAPID_KEY,
    serviceWorkerRegistration: registration,
  }).catch(error => {
    console.info('Chưa lấy được token web push.', error);
    return null;
  });

  if (!token) return null;

  await setDoc(doc(db, 'users', uid, 'pushTokens', encodeURIComponent(token)), {
    token,
    platform: 'web',
    updatedAt: serverTimestamp(),
  }, {merge: true});
  return token;
}

// Đăng xuất: gỡ token của thiết bị này để không nhận thông báo nữa.
export async function unregisterWebPushToken(uid: string) {
  if (!webPushSupport().supported) return;
  const instance = await webMessaging();
  if (!instance) return;
  const registration = await navigator.serviceWorker.getRegistration('/');
  if (!registration) return;
  const token = await getToken(instance, {vapidKey: VAPID_KEY, serviceWorkerRegistration: registration})
    .catch(() => null);
  if (!token) return;
  await deleteDoc(doc(db, 'users', uid, 'pushTokens', encodeURIComponent(token)));
}

export function showWebNotification(title: string, options: WebNotificationOptions = {}) {
  if (!webPushSupport().supported || Notification.permission !== 'granted') return;
  const payload = {
    body: options.body ?? '',
    icon: options.icon ?? '/icon-192.png',
    badge: '/icon-192.png',
    data: options.data,
    sound: options.sound,
  };
  const openChat = () => {
    const data = options.data;
    if (data?.type === 'direct-message' && typeof data.senderId === 'string') {
      return `/chat/direct/${encodeURIComponent(data.senderId)}?name=${encodeURIComponent(String(data.senderName ?? ''))}`;
    }
    if (data?.type === 'project-message' && data.projectId === '_common') return '/chat/group';
    if (data?.type === 'project-message' && typeof data.projectId === 'string') {
      return `/projects/${encodeURIComponent(data.projectId)}/chat`;
    }
    return undefined;
  };
  const showFallback = () => {
    const notification = new Notification(title, {body: payload.body, icon: payload.icon, data: payload.data});
    notification.onclick = () => {
      const href = openChat();
      if (!href) return;
      window.focus();
      window.location.assign(href);
    };
  };
  if (!('serviceWorker' in navigator)) {
    showFallback();
    return;
  }
  const notificationData = options.data;
  const isChatMessage = notificationData?.type === 'direct-message' || notificationData?.type === 'project-message';
  registerWebServiceWorker()
    .then(registration => {
      if (!registration) {
        showFallback();
        return;
      }
      if (isChatMessage && registration.active) {
        registration.active.postMessage({
          type: 'show-chat-notification',
          notification: {title, body: payload.body},
          data: notificationData,
        });
        return;
      }
      return registration.showNotification(title, payload);
    })
    .catch(error => {
      console.info('Chưa hiển thị được thông báo qua service worker.', error);
      showFallback();
    });
}

// Foreground pushes need an explicit notification on the web: the service
// worker cannot draw one while a tab of this origin is focused.
export async function listenForForegroundWebPush() {
  if (!webPushSupport().supported) return () => {};
  const instance = await webMessaging();
  if (!instance) return () => {};
  return onMessage(instance, payload => {
    const data = (payload.data ?? {}) as Record<string, string>;
    showWebNotification(payload.notification?.title ?? 'Hẹn Ca', {
      body: payload.notification?.body ?? '',
      data,
      sound: data.type === 'direct-message' || data.type === 'project-message'
        ? undefined : '/sounds/custom_sound.wav',
    });
  });
}

// iOS expires Web Push subscriptions that are not refreshed. Renewing the token
// on every app start keeps the device registered without extra configuration.
export async function refreshWebPushToken(uid: string) {
  if (await webPushState() !== 'granted') return null;
  return registerWebPushToken(uid);
}

export function startWebPushHeartbeat(uid: string) {
  if (!webPushSupport().supported) return () => {};
  const refresh = () => { void refreshWebPushToken(uid).catch(() => {}); };
  refresh();
  const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('focus', onVisible);
  const timer = window.setInterval(refresh, 12 * 60 * 60 * 1000);
  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('focus', onVisible);
    window.clearInterval(timer);
  };
}

export async function webPushTokens() {
  const snapshot = await getDocs(collectionGroup(db, 'pushTokens'));
  return [...new Set(snapshot.docs
    .filter(item => item.get('platform') === 'web')
    .map(item => item.get('token'))
    .filter((value): value is string => typeof value === 'string' && value.length > 0))];
}

export function webPushConfigured() {
  return Boolean(VAPID_KEY) && !VAPID_KEY.startsWith('REPLACE_');
}
