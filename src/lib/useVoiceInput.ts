import {useCallback, useEffect, useRef, useState} from 'react';
import {Platform} from 'react-native';
import {transcribeVoice} from '@/services/ai';

export function useVoiceInput(onTranscript: (text: string) => void, enabled: boolean) {
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const generation = useRef(0);
  const pending = useRef(false);

  const release = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
  }, []);

  const cancel = useCallback(() => {
    generation.current += 1;
    pending.current = false;
    const current = recorder.current;
    recorder.current = null;
    if (current && current.state !== 'inactive') current.stop();
    release();
  }, [release]);

  useEffect(() => {
    if (!enabled) {
      cancel();
      setRecording(false);
      setStarting(false);
      setProcessing(false);
    }
    return cancel;
  }, [cancel, enabled]);

  const toggle = useCallback(async () => {
    if (recorder.current?.state === 'recording') {
      recorder.current.stop();
      return;
    }
    if (!enabled || pending.current) return;
    setError('');
    if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Ghi âm cần trình duyệt hỗ trợ micro và trang HTTPS. Hãy mở bản web Hosting.');
      return;
    }
    pending.current = true;
    setStarting(true);
    const currentGeneration = ++generation.current;
    try {
      const media = await navigator.mediaDevices.getUserMedia({audio: true});
      if (currentGeneration !== generation.current) {
        media.getTracks().forEach(track => track.stop());
        return;
      }
      stream.current = media;
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(type => MediaRecorder.isTypeSupported(type));
      const current = mimeType ? new MediaRecorder(media, {mimeType, audioBitsPerSecond: 64000}) : new MediaRecorder(media);
      const chunks: Blob[] = [];
      recorder.current = current;
      current.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      current.onerror = () => {
        cancel();
        setRecording(false);
        setStarting(false);
        setError('Không ghi được âm thanh. Bạn thử lại nhé.');
      };
      current.onstop = async () => {
        if (currentGeneration !== generation.current) return;
        recorder.current = null;
        release();
        setRecording(false);
        setProcessing(true);
        try {
          const blob = new Blob(chunks, {type: current.mimeType});
          if (!blob.size || blob.size > 4 * 1024 * 1024) throw new Error('Bản ghi trống hoặc quá lớn. Hãy ghi lại đoạn ngắn hơn.');
          const audio = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(',')[1]);
            reader.onerror = () => reject(new Error('Không đọc được bản ghi.'));
            reader.readAsDataURL(blob);
          });
          if (currentGeneration !== generation.current) return;
          const recordedType = current.mimeType.split(';')[0];
          const text = await transcribeVoice(audio, recordedType === 'audio/mp4' ? 'audio/m4a' : recordedType);
          if (currentGeneration === generation.current) onTranscript(text);
        } catch (cause) {
          if (currentGeneration === generation.current) setError(cause instanceof Error ? cause.message : 'Không chuyển được giọng nói.');
        } finally {
          if (currentGeneration === generation.current) {
            pending.current = false;
            setProcessing(false);
          }
        }
      };
      current.start();
      setStarting(false);
      setRecording(true);
      timer.current = setTimeout(() => { if (current.state === 'recording') current.stop(); }, 60_000);
    } catch (cause) {
      if (currentGeneration !== generation.current) return;
      release();
      pending.current = false;
      setStarting(false);
      setError(cause instanceof Error && cause.name === 'NotAllowedError' ? 'Bạn cần cấp quyền micro để ghi âm.' : 'Không mở được micro. Kiểm tra thiết bị và quyền ghi âm.');
    }
  }, [cancel, enabled, onTranscript, release]);

  return {recording, processing, starting, error, toggle};
}
