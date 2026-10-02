import {getMessaging, type Message} from 'firebase-admin/messaging';
import {HttpsError, onCall} from 'firebase-functions/v2/https';
import {removeInvalidPushTokens} from './pushDelivery.js';

type WebPushMessage = {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
};

function stringData(data: Record<string, unknown> | undefined) {
  return Object.fromEntries(Object.entries(data ?? {}).map(([key, value]) => [key, String(value)]));
}

export const sendWebPush = onCall({region: 'asia-east2'}, async request => {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'Sign-in required.');
  const messages = request.data?.messages;
  if (!Array.isArray(messages) || messages.length > 500) {
    throw new HttpsError('invalid-argument', 'Invalid push message list.');
  }

  const payload = (messages as WebPushMessage[]).filter(item =>
    item && typeof item.to === 'string' && item.to && typeof item.title === 'string' && typeof item.body === 'string');
  if (!payload.length) return {sent: 0};
  const pushMessages: Message[] = payload.map(item => ({
    token: item.to,
    notification: {title: item.title, body: item.body},
    data: stringData(item.data),
    webpush: {
      headers: {Urgency: 'high'},
      notification: {icon: '/icon-192.png', badge: '/icon-192.png'},
      fcmOptions: {link: '/'},
    },
  }));
  const response = await getMessaging().sendEach(pushMessages);
  const invalidTokens: string[] = [];
  const failures: string[] = [];
  response.responses.forEach((result, index) => {
    if (result.success) return;
    const code = result.error?.code ?? 'messaging/unknown-error';
    if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') {
      invalidTokens.push(payload[index].to);
    } else failures.push(code);
  });
  await removeInvalidPushTokens(invalidTokens);
  if (failures.length) throw new HttpsError('unavailable', 'FCM sends failed: ' + [...new Set(failures)].join(', '));
  return {sent: response.successCount};
});
