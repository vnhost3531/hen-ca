import {HttpsError, onCall} from 'firebase-functions/v2/https';
import {geminiApiKey} from './secret.js';

const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const MIME_TYPES = new Set(['audio/webm', 'audio/ogg', 'audio/m4a', 'audio/wav', 'audio/mp3', 'audio/mpeg', 'audio/aac']);
const recentRequests = new Map<string, number[]>();

export const aiTranscribe = onCall({region: 'asia-southeast1', secrets: [geminiApiKey], timeoutSeconds: 120}, async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Bạn cần đăng nhập.');
  const audio = request.data?.audio;
  const mimeType = request.data?.mimeType;
  if (typeof audio !== 'string' || !audio.length || audio.length > Math.ceil(MAX_AUDIO_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(audio) || !MIME_TYPES.has(mimeType)) {
    throw new HttpsError('invalid-argument', 'Bản ghi âm không hợp lệ hoặc vượt quá 4 MB.');
  }
  const now = Date.now();
  const recent = (recentRequests.get(uid) ?? []).filter(at => now - at < 60_000);
  if (recent.length >= 12) throw new HttpsError('resource-exhausted', 'Bạn ghi âm quá nhanh, thử lại sau một phút.');
  recentRequests.set(uid, [...recent, now]);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90_000);
  try {
    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'x-goog-api-key': geminiApiKey.value()},
      body: JSON.stringify({
        model: 'gemini-3.5-transcribe',
        input: [{type: 'audio', data: audio, mime_type: mimeType}],
        generation_config: {transcription_config: {language_codes: ['vi-VN']}},
        store: false,
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const detail = await response.text();
      throw new HttpsError(response.status === 429 ? 'resource-exhausted' : 'unavailable', `Không chuyển được giọng nói: Gemini HTTP ${response.status} ${detail.slice(0, 300)}`);
    }
    const result = await response.json() as {steps?: {type?: string; content?: {type?: string; text?: string}[]}[]};
    const text = (result.steps ?? []).filter(step => step.type === 'model_output').flatMap(step => step.content ?? []).filter(content => content.type === 'text').map(content => content.text ?? '').join(' ').trim();
    if (!text) throw new HttpsError('failed-precondition', 'Không nhận được lời nói. Bạn thử nói rõ hơn nhé.');
    return {text};
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    if (error instanceof Error && error.name === 'AbortError') throw new HttpsError('deadline-exceeded', 'Chuyển giọng nói quá lâu. Bạn thử lại nhé.');
    throw new HttpsError('unavailable', 'Không kết nối được dịch vụ chuyển giọng nói.');
  } finally {
    clearTimeout(timer);
  }
});
