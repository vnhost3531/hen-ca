import {geminiApiKey} from './secret.js';

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const REQUEST_TIMEOUT_MS = 90_000;

export type GeminiToolCall = {
  id: string;
  type: 'function';
  function: {name: string; arguments: string};
  extra_content?: {google?: {thought_signature?: string}};
};

export type GeminiMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: GeminiToolCall[];
  tool_call_id?: string;
  name?: string;
};

export type ToolDefinition = {
  type: 'function';
  function: {name: string; description: string; parameters: Record<string, unknown>};
};

export type GeminiReply = {content: string | null; tool_calls: GeminiToolCall[]};

// Preserve tool calls, including Gemini thought signatures, across agent steps.
export async function callGemini(messages: GeminiMessage[], tools: ToolDefinition[]): Promise<GeminiReply> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await fetch(GEMINI_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${geminiApiKey.value()}`,
      },
      body: JSON.stringify({
        model: GEMINI_MODEL,
        messages,
        tools,
        tool_choice: 'auto',
        temperature: 0.2,
        reasoning_effort: 'low',
        max_tokens: 2048,
        stream: false,
      }),
      signal: controller.signal,
    });
    if (response.status === 503) {
      await response.text().catch(() => '');
      if (attempt < 2 && !controller.signal.aborted) {
        await new Promise(resolve => setTimeout(resolve, (attempt + 1) * 1000));
        continue;
      }
      throw new Error('Gemini Flash-Lite đang quá tải. Đã thử lại 2 lần, bạn thử lại sau ít phút nhé.');
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`Gemini HTTP ${response.status}${detail ? `: ${detail.slice(0, 300)}` : ''}`);
    }
    const data = (await response.json()) as {
      choices?: Array<{message?: {content?: string | null; tool_calls?: GeminiToolCall[]}}>;
    };
    const message = data.choices?.[0]?.message;
    if (!message) throw new Error('Gemini trả về phản hồi rỗng.');
    return {content: message.content ?? null, tool_calls: message.tool_calls ?? []};
    }
    throw new Error('Không gọi được Gemini.');
  } finally {
    clearTimeout(timer);
  }
}
