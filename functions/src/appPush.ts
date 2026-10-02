import {HttpsError, onCall} from 'firebase-functions/v2/https';
import {removeInvalidPushTokens} from './pushDelivery.js';

type ExpoPushMessage = {to: string; title: string; body: string; sound?: string; channelId?: string; data?: Record<string, unknown>};
type ExpoTicket = {status?: string; details?: {error?: string}};

// Trình duyệt bị chặn CORS khi gọi trực tiếp exp.host, nên bản web gửi nhờ
// function này để thiết bị Android/iOS vẫn nhận được thông báo.
export const sendExpoPush = onCall({region: 'asia-east2'}, async request => {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'Bạn cần đăng nhập.');
  const messages = request.data?.messages;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 100) {
    throw new HttpsError('invalid-argument', 'Danh sách thông báo không hợp lệ.');
  }
  const payload = (messages as ExpoPushMessage[]).filter(item =>
    item && typeof item.to === 'string' && item.to.length > 0
    && typeof item.title === 'string' && typeof item.body === 'string');
  if (!payload.length) return {sent: 0};
  const response = await fetch('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: {Accept: 'application/json', 'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new HttpsError('internal', `Expo Push lỗi: ${response.status}`);
  const result = await response.json() as {data?: ExpoTicket[]; errors?: unknown[]};
  const tickets = result.data ?? [];
  if (result.errors?.length || tickets.length !== payload.length) {
    throw new HttpsError('unavailable', 'Expo returned an incomplete push response.');
  }
  const invalidTokens: string[] = [];
  const failures: string[] = [];
  tickets.forEach((ticket, index) => {
    if (ticket?.status === 'ok') return;
    const code = ticket?.details?.error ?? 'unknown-expo-error';
    if (code === 'DeviceNotRegistered') invalidTokens.push(payload[index].to);
    else failures.push(code);
  });
  await removeInvalidPushTokens(invalidTokens);
  if (failures.length) throw new HttpsError('unavailable', `Expo tickets failed: ${[...new Set(failures)].join(', ')}`);
  return {sent: tickets.filter(ticket => ticket?.status === 'ok').length};
});
