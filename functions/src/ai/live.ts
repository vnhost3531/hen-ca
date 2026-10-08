import {HttpsError, onCall} from 'firebase-functions/v2/https';
import {geminiApiKey} from './secret.js';
import {getFirestore} from 'firebase-admin/firestore';
import {systemPrompt} from './agent.js';
import {toolsForMode, isWriteTool, buildProposal, runReadTool, type AiMode} from './tools.js';

const MODEL = 'gemini-3.1-flash-live-preview';
const recentRequests = new Map<string, number[]>();

async function projectAccess(uid: string, projectId: string) {
  if (!projectId || projectId.includes('/') || projectId.length > 150) throw new HttpsError('invalid-argument', 'Dự án không hợp lệ.');
  if (projectId === '_common') return;
  const project = await getFirestore().collection('projects').doc(projectId).get();
  if (!project.exists || project.get('ownerId') !== uid) throw new HttpsError('permission-denied', 'Bạn không có quyền truy cập dự án này.');
}

// Live's Schema omits JSON Schema's additionalProperties field.
function liveSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(liveSchema);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'additionalProperties').map(([key, child]) => [key, liveSchema(child)]));
}

export const aiLiveToken = onCall({region: 'asia-southeast1', secrets: [geminiApiKey], timeoutSeconds: 30}, async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Bạn cần đăng nhập.');
  const mode: AiMode = request.data?.mode === 'payroll' ? 'payroll' : 'schedule';
  const projectId = typeof request.data?.projectId === 'string' ? request.data.projectId : '_common';
  await projectAccess(uid, projectId);
  const setup = {
    model: `models/${MODEL}`, generationConfig: {responseModalities: ['AUDIO']}, inputAudioTranscription: {},
    systemInstruction: {parts: [{text: `${systemPrompt(new Date(), mode, projectId)}\nBạn đồng thời là người hội thoại bằng giọng nói và người chọn công cụ. Hãy trực tiếp gọi công cụ đọc/tạo/sửa, không giao cho model khác. Sau khi gọi công cụ, chỉ đọc thông tin thực tế trả về. Dữ liệu TRẠNG THÁI ỨNG DỤNG là nguồn chính xác nhất: ưu tiên giá trị mới nhất người dùng sửa trên bảng và trạng thái xác nhận/hủy/thành công/lỗi. Không cần đáp lại thông báo đồng bộ trạng thái. Khi công cụ trả requiresConfirmation, chưa lưu dữ liệu; nhắc người dùng bấm Xác nhận/Hủy. Chỉ nói đã lưu sau khi ứng dụng báo done. Nói ngắn gọn bằng tiếng Việt.`}]},
    tools: [{functionDeclarations: toolsForMode(mode).map(tool => ({name: tool.function.name, description: tool.function.description, parameters: liveSchema(tool.function.parameters)}))}],
  };
  const now = Date.now();
  const recent = (recentRequests.get(uid) ?? []).filter(at => now - at < 60_000);
  if (recent.length >= 6) throw new HttpsError('resource-exhausted', 'Bạn mở micro quá nhanh. Thử lại sau một phút.');
  recentRequests.set(uid, [...recent, now]);
  try {
    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/auth_tokens', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'x-goog-api-key': geminiApiKey.value()},
      body: JSON.stringify({uses: 1, expireTime: new Date(now + 360_000).toISOString(), newSessionExpireTime: new Date(now + 60_000).toISOString(), bidiGenerateContentSetup: setup}),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => null) as {error?: {message?: string}} | null;
      throw new HttpsError(response.status === 429 ? 'resource-exhausted' : response.status === 400 ? 'failed-precondition' : 'unavailable', `Không mở được Gemini Live (HTTP ${response.status}). ${(detail?.error?.message ?? '').slice(0, 250)}`);
    }
    const result = await response.json() as {name?: string};
    if (!result.name) throw new HttpsError('unavailable', 'Gemini Live không cấp phiên kết nối.');
    return {token: result.name, setup};
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError('unavailable', 'Không kết nối được Gemini Live. Thử lại nhé.');
  }
});

const toolRequests = new Map<string, number[]>();
export const aiLiveTool = onCall({region: 'asia-southeast1', timeoutSeconds: 60}, async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Bạn cần đăng nhập.');
  const mode: AiMode = request.data?.mode === 'payroll' ? 'payroll' : 'schedule';
  const name = request.data?.name;
  const rawArgs = request.data?.args;
  if (typeof name !== 'string' || !toolsForMode(mode).some(tool => tool.function.name === name) || !rawArgs || typeof rawArgs !== 'object' || Array.isArray(rawArgs) || JSON.stringify(rawArgs).length > 8000) throw new HttpsError('invalid-argument', 'Công cụ Live không hợp lệ.');
  const now = Date.now();
  const recent = (toolRequests.get(uid) ?? []).filter(at => now - at < 60_000);
  if (recent.length >= 24) throw new HttpsError('resource-exhausted', 'Bạn thao tác quá nhanh. Thử lại sau một phút.');
  toolRequests.set(uid, [...recent, now]);
  const args = {...rawArgs} as Record<string, unknown>;
  const projectId = typeof args.projectId === 'string' ? args.projectId : typeof request.data?.projectId === 'string' ? request.data.projectId : '_common';
  args.projectId = projectId;
  await projectAccess(uid, projectId);
  if (isWriteTool(name)) return {proposal: buildProposal(name, args), requiresConfirmation: true};
  const result = JSON.parse(await runReadTool(name, args));
  if (name === 'list_projects' && Array.isArray(result)) return {result: result.filter(project => project.projectId === '_common' || project.ownerId === uid)};
  return {result};
});
