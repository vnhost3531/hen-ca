import {collection, collectionGroup, getDocs} from 'firebase/firestore';
import {httpsCallable} from 'firebase/functions';
import {db, functions} from './firebase';
import {Platform} from 'react-native';

const EXPO_TOKEN = /^(Expo|Exponent)PushToken\[.+\]$/;

// Spark fallback: registered devices across the whole app, including legacy users.
// Native devices use Expo tokens; web installs register platform 'web' and are
// delivered through the FCM web endpoint instead.
export async function appPushTokens(excludeUid?: string) {
  const snapshot = await getDocs(collectionGroup(db, 'pushTokens'));
  return [...new Set(snapshot.docs
    .filter(item => item.ref.parent.parent?.id !== excludeUid)
    .map(item => item.get('token'))
    .filter((value): value is string => typeof value === 'string' && EXPO_TOKEN.test(value)))];
}

export async function appWebPushTokens(excludeUid?: string) {
  const snapshot = await getDocs(collectionGroup(db, 'pushTokens'));
  return [...new Set(snapshot.docs
    .filter(item => item.ref.parent.parent?.id !== excludeUid)
    .filter(item => item.get('platform') === 'web')
    .map(item => item.get('token'))
    .filter((value): value is string => typeof value === 'string' && value.length > 0))];
}

export async function recipientPushTokens(uid: string) {
  const snapshot = await getDocs(collection(db, 'users', uid, 'pushTokens'));
  return [...new Set(snapshot.docs
    .map(item => item.get('token'))
    .filter((value): value is string => typeof value === 'string' && EXPO_TOKEN.test(value)))];
}

export async function recipientWebPushTokens(uid: string) {
  const snapshot = await getDocs(collection(db, 'users', uid, 'pushTokens'));
  return [...new Set(snapshot.docs
    .filter(item => item.get('platform') === 'web')
    .map(item => item.get('token'))
    .filter((value): value is string => typeof value === 'string' && value.length > 0))];
}

type PushMessage = {to: string; title: string; body: string; sound: string; channelId: string; data: Record<string, unknown>};
export async function sendAppPush(messages: PushMessage[]) {
  // Trình duyệt không gọi được exp.host (CORS) nên web gửi qua Cloud Functions.
  if (Platform.OS === 'web') {
    const call = httpsCallable<{messages: PushMessage[]}, {sent: number}>(functions, 'sendExpoPush');
    for (let offset = 0; offset < messages.length; offset += 100) {
      await call({messages: messages.slice(offset, offset + 100)});
    }
    return;
  }
  // Expo accepts at most 100 messages per request.
  for (let offset = 0; offset < messages.length; offset += 100) {
    const batch = messages.slice(offset, offset + 100);
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await fetch('https://exp.host/--/api/v2/push/send', {
          method: 'POST', headers: {Accept: 'application/json', 'Content-Type': 'application/json'},
          body: JSON.stringify(batch),
        });
        if (!response.ok) throw new Error(`Expo Push lỗi: ${response.status}`);
        const result = await response.json();
        if (!result || result.errors?.length || !Array.isArray(result.data)
          || result.data.length !== batch.length
          || result.data.some((ticket: unknown) => !ticket || typeof ticket !== 'object' || !('status' in ticket) || ticket.status !== 'ok')) {
          throw new Error('Một số thiết bị chưa nhận được thông báo từ Expo.');
        }
        lastError=undefined;
        break;
      } catch (error) {
        lastError=error;
        if(attempt<2)await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));
      }
    }
    if(lastError)throw lastError;
  }
}

type WebPushMessage = {to: string; title: string; body: string; data?: Record<string, unknown>};
// FCM web push is sent straight from the client with the public API key, the
// same way Expo pushes are sent from the device on the Spark plan.
export async function sendWebPush(messages: WebPushMessage[]) {
  if (!messages.length) return;
  const send = httpsCallable<{messages: WebPushMessage[]}, {sent: number}>(functions, 'sendWebPush');
  await send({messages});
}

export const webPushAvailable = Platform.OS === 'web';
