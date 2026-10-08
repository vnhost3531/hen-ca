import {useCallback, useEffect, useRef, useState} from 'react';
import {createLiveVoiceSession, type AiMode} from '@/services/ai';

let sharedAudio: AudioContext | undefined;
const workletLoads = new WeakMap<AudioContext, Promise<void>>();
export async function prepareLiveAudio() {
  if (!sharedAudio || sharedAudio.state === 'closed') sharedAudio = new AudioContext();
  await sharedAudio.resume();
  return sharedAudio;
}

export function useLiveVoiceInput(onTool: (name: string, args: Record<string, unknown>, spokenText: string) => Promise<unknown>, enabled: boolean, mode: AiMode, projectId: string, appState: string) {
  const [recording, setRecording] = useState(false);
  const [starting, setStarting] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState('');
  const resources = useRef<{socket?: WebSocket; context?: AudioContext; source?: MediaStreamAudioSourceNode; stream?: MediaStream; node?: AudioWorkletNode; timer?: ReturnType<typeof setTimeout>; finishTimer?: ReturnType<typeof setTimeout>}>({});
  const generation = useRef(0);
  const pending = useRef(false);
  const stopping = useRef(false);
  const transcript = useRef('');
  const callback = useRef(onTool);
  callback.current = onTool;
  const latestState = useRef(appState);
  latestState.current = appState;
  const sessionReady = useRef(false);
  const playing = useRef(new Set<AudioBufferSourceNode>());
  const nextPlayback = useRef(0);

  const cancel = useCallback(() => {
    generation.current++;
    pending.current = false;
    sessionReady.current = false;
    const current = resources.current;
    resources.current = {};
    clearTimeout(current.timer);
    clearTimeout(current.finishTimer);
    current.stream?.getTracks().forEach(track => track.stop());
    current.node?.disconnect();
    current.source?.disconnect();
    playing.current.forEach(source => { try { source.stop(); } catch {} });
    playing.current.clear();
    nextPlayback.current = 0;
    current.socket?.close();
  }, []);

  useEffect(() => {
    if (!enabled) {
      cancel();
      setRecording(false);
      setStarting(false);
      setProcessing(false);
    }
    return cancel;
  }, [cancel, enabled]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const socket = resources.current.socket;
      if (sessionReady.current && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({clientContent: {turns: [{role: 'user', parts: [{text: `TRẠNG THÁI ỨNG DỤNG (chỉ cập nhật ngữ cảnh, không cần trả lời): ${latestState.current}`}]}], turnComplete: false}}));
    }, 500);
    return () => clearTimeout(timer);
  }, [appState]);

  const toggle = useCallback(async () => {
    if (pending.current) {
      if (!resources.current.node || stopping.current) return;
      stopping.current = true;
      clearTimeout(resources.current.timer);
      resources.current.stream?.getTracks().forEach(track => track.stop());
      resources.current.node.port.postMessage('flush');
      setRecording(false);
      setProcessing(true);
      return;
    }
    if (!enabled) return;
    setError('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') {
      setError('Live cần trình duyệt hỗ trợ micro và trang HTTPS.');
      return;
    }
    pending.current = true;
    stopping.current = false;
    transcript.current = '';
    setPreview('');
    setStarting(true);
    const id = ++generation.current;
    const finish = () => {
      if (id !== generation.current) return;
      cancel();
      setRecording(false);
      setStarting(false);
      setProcessing(false);
      setPreview('');
    };
    const fail = (message: string) => {
      if (id !== generation.current) return;
      cancel();
      setRecording(false);
      setStarting(false);
      setProcessing(false);
      setPreview('');
      setError(message);
    };
    try {
      // Resume in the user gesture so mobile browsers permit audio capture.
      const context = await prepareLiveAudio();
      if (id !== generation.current) return;
      resources.current.context = context;
      await context.resume();
      const media = await navigator.mediaDevices.getUserMedia({audio: {channelCount: 1, echoCancellation: true, noiseSuppression: true}});
      if (id !== generation.current) { media.getTracks().forEach(track => track.stop()); return; }
      resources.current.stream = media;
      if (!workletLoads.has(context)) workletLoads.set(context, context.audioWorklet.addModule('/pcm-capture.js').catch(error => { workletLoads.delete(context); throw error; }));
      await workletLoads.get(context);
      const {token, setup} = await createLiveVoiceSession(mode, projectId);
      if (id !== generation.current) return;
      const socket = new WebSocket(`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(token)}`);
      resources.current.socket = socket;
      resources.current.timer = setTimeout(() => fail('Gemini Live kết nối quá lâu. Thử lại nhé.'), 20_000);
      socket.onopen = () => socket.send(JSON.stringify({setup}));
      socket.onmessage = async event => {
        if (id !== generation.current) return;
        try {
          const message = JSON.parse(typeof event.data === 'string' ? event.data : await event.data.text());
          if (id !== generation.current) return;
          if (message.error) { fail(message.error.message ?? 'Gemini Live gặp lỗi.'); return; }
          if (message.setupComplete) {
            sessionReady.current = true;
            clearTimeout(resources.current.timer);
            const node = new AudioWorkletNode(context, 'pcm-capture');
            resources.current.node = node;
            node.port.onmessage = pcm => {
              if (id !== generation.current || socket.readyState !== WebSocket.OPEN) return;
              const bytes = new Uint8Array(pcm.data.pcm);
              if (!bytes.length) return;
              socket.send(JSON.stringify({realtimeInput: {audio: {mimeType: 'audio/pcm;rate=16000', data: btoa(String.fromCharCode(...bytes))}}}));
            };
            const source = context.createMediaStreamSource(media);
            resources.current.source = source;
            source.connect(node);
            node.connect(context.destination);
            setStarting(false);
            setRecording(true);
            socket.send(JSON.stringify({clientContent: {turns: [{role: 'user', parts: [{text: `TRẠNG THÁI ỨNG DỤNG: ${latestState.current}\nChào bạn.`}]}], turnComplete: true}}));
            resources.current.timer = setTimeout(() => {
              stopping.current = true;
              media.getTracks().forEach(track => track.stop());
              node.port.postMessage('flush');
              setRecording(false);
              setProcessing(true);
            }, 300_000);
            // Flush acknowledgement is ordered after the final PCM message.
            const sendPcm = node.port.onmessage;
            node.port.onmessage = event => {
              sendPcm?.call(node.port, event);
              if (event.data.flushed && stopping.current && !resources.current.finishTimer) {
                node.disconnect();
                socket.send(JSON.stringify({realtimeInput: {audioStreamEnd: true}}));
                resources.current.finishTimer = setTimeout(finish, 8_000);
              }
            };
          }
          const content = message.serverContent;
          if (content?.interrupted) {
            playing.current.forEach(source => { try { source.stop(); } catch {} });
            playing.current.clear();
            nextPlayback.current = context.currentTime;
          }
          for (const part of content?.modelTurn?.parts ?? []) {
            const audio = part.inlineData;
            if (!audio?.mimeType?.startsWith('audio/pcm') || !audio.data) continue;
            const binary = atob(audio.data);
            const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
            const view = new DataView(bytes.buffer);
            const rate = Number(/rate=(\d+)/.exec(audio.mimeType)?.[1] ?? 24000);
            const buffer = context.createBuffer(1, Math.floor(bytes.length / 2), rate);
            const samples = buffer.getChannelData(0);
            for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / 32768;
            const source = context.createBufferSource();
            source.buffer = buffer;
            source.connect(context.destination);
            playing.current.add(source);
            source.onended = () => playing.current.delete(source);
            const start = Math.max(context.currentTime, nextPlayback.current);
            source.start(start);
            nextPlayback.current = start + buffer.duration;
          }
          if (content?.inputTranscription?.text) {
            transcript.current += content.inputTranscription.text;
            setPreview(transcript.current);
          }
          if (stopping.current && content?.turnComplete) finish();
          if (content?.turnComplete) { transcript.current = ''; setPreview(''); }
          for (const call of message.toolCall?.functionCalls ?? []) {
            let result: unknown;
            try {
              const spokenText = transcript.current.trim();
              transcript.current = '';
              result = await callback.current(call.name, call.args ?? {}, spokenText);
            } catch { result = 'Không xử lý được yêu cầu. Vui lòng thử lại.'; }
            if (id !== generation.current || socket.readyState !== WebSocket.OPEN) return;
            socket.send(JSON.stringify({toolResponse: {functionResponses: [{id: call.id, name: call.name, response: {result}}]}}));
          }
        } catch { fail('Không đọc được phản hồi Gemini Live.'); }
      };
      socket.onerror = () => fail('Không kết nối được Gemini Live.');
      socket.onclose = event => {
        if (id !== generation.current) return;
        if (stopping.current) finish();
        else fail(`Gemini Live ngắt kết nối (${event.code}). ${event.reason.slice(0, 180)}`);
      };
    } catch (cause) {
      fail(cause instanceof Error ? cause.message : 'Không mở được micro Live.');
    }
  }, [cancel, enabled, mode, projectId]);

  return {recording, starting, processing, error, preview, toggle};
}
