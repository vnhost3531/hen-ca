import {getMessaging} from 'firebase-admin/messaging';
import {getFirestore} from 'firebase-admin/firestore';
import {HttpsError, onCall} from 'firebase-functions/v2/https';
import {sendPush, uniqueValidTokens} from './expoPush.js';

type EventPushData = {projectId: string; eventId: string; kind: string};

export const sendEventPush = onCall({region: 'asia-east2'}, async request => {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'Bạn cần đăng nhập.');
  const {title, body, data, includeCreator} = request.data ?? {};
  if (typeof title !== 'string' || typeof body !== 'string' || !data || typeof data !== 'object') {
    throw new HttpsError('invalid-argument', 'Thông tin thông báo không hợp lệ.');
  }

  const snapshot = await getFirestore().collectionGroup('pushTokens').get();
  const expoTokens: string[] = [];
  const webTokens: string[] = [];
  for (const tokenDoc of snapshot.docs) {
    if (!includeCreator && tokenDoc.ref.parent.parent?.id === request.auth.uid) continue;
    const token = tokenDoc.get('token');
    if (typeof token !== 'string') continue;
    if (tokenDoc.get('platform') === 'web') webTokens.push(token);
    else expoTokens.push(token);
  }

  const eventData = data as EventPushData;
  if (expoTokens.length) {
    await sendPush(uniqueValidTokens(expoTokens), title, body, eventData, {
      sound: 'custom_sound.wav', channelId: 'hen-ca-alarm-v4',
    });
  }
  if (webTokens.length) {
    await getMessaging().sendEachForMulticast({
      tokens: [...new Set(webTokens)],
      notification: {title, body},
      data: Object.fromEntries(Object.entries(eventData).map(([key, value]) => [key, String(value)])),
      webpush: {
        headers: {Urgency: 'high'},
        notification: {icon: '/icon-192.png', badge: '/icon-192.png'},
      },
    });
  }
  return {expo: expoTokens.length, web: webTokens.length};
});
