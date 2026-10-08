import {getFunctions, httpsCallable} from 'firebase/functions';
import {firebaseApp} from '@/lib/firebase';

export type AiChatRole = 'user' | 'assistant';
export type AiChatMessage = {role: AiChatRole; content: string};
export type AiMode = 'schedule' | 'payroll';

export type AiFieldOption = {value: string; label: string};
export type AiField = {
  key: string;
  label: string;
  value: string;
  type?: 'text' | 'number' | 'datetime' | 'enum';
  options?: AiFieldOption[];
};

// A write the assistant wants to perform. The server never applies it; the
// client shows it for confirmation and then runs it through the real services.
export type AiProposal = {
  id: string;
  kind: string;
  projectId: string;
  eventId?: string;
  summary: string;
  params: Record<string, unknown>;
  fields?: AiField[];
};

export type AiAssistantReply = {reply: string; proposals: AiProposal[]};

const callable = httpsCallable<{messages: AiChatMessage[]; mode: AiMode; projectId?: string}, AiAssistantReply>(getFunctions(firebaseApp, 'asia-southeast1'), 'aiAssistant', {timeout: 120_000});
const transcribeCallable = httpsCallable<{audio: string; mimeType: string}, {text: string}>(getFunctions(firebaseApp, 'asia-southeast1'), 'aiTranscribe', {timeout: 120_000});
const liveTokenCallable = httpsCallable<{mode: AiMode; projectId: string}, {token: string; setup: Record<string, unknown>}>(getFunctions(firebaseApp, 'asia-southeast1'), 'aiLiveToken', {timeout: 30_000});
const liveToolCallable = httpsCallable<{mode: AiMode; projectId: string; name: string; args: Record<string, unknown>}, {result?: unknown; proposal?: AiProposal; requiresConfirmation?: boolean}>(getFunctions(firebaseApp, 'asia-southeast1'), 'aiLiveTool', {timeout: 60_000});

export async function createLiveVoiceSession(mode: AiMode, projectId: string) {
  return (await liveTokenCallable({mode, projectId})).data;
}

export async function runLiveTool(mode: AiMode, projectId: string, name: string, args: Record<string, unknown>) {
  return (await liveToolCallable({mode, projectId, name, args})).data;
}

export async function transcribeVoice(audio: string, mimeType: string): Promise<string> {
  const result = await transcribeCallable({audio, mimeType});
  return result.data.text;
}

export async function askAssistant(mode: AiMode, messages: AiChatMessage[], projectId?: string): Promise<AiAssistantReply> {
  const result = await callable({mode, messages: messages.slice(-20), projectId});
  const data = result.data ?? {reply: '', proposals: []};
  return {reply: data.reply ?? '', proposals: Array.isArray(data.proposals) ? data.proposals : []};
}
