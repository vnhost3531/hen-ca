import {useCallback, useEffect, useRef, useState} from 'react';
import {Platform} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {prepareLiveAudio} from './useLiveVoiceInput';

type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean;
  start(): void; abort(): void;
  onresult: ((event: {resultIndex: number; results: {length: number; [key: number]: {[key: number]: {transcript: string}}}}) => void) | null;
  onerror: ((event: {error: string}) => void) | null;
  onend: (() => void) | null;
};
type RecognitionConstructor = new () => Recognition;
const PREFERENCE_KEY = 'ai-wake-word-enabled-v1';
const recognitionConstructor = () => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return undefined;
  const browser = window as typeof window & {SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor};
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
};

export function useWakeWord(onWake: () => void, paused: boolean) {
  const [enabled, setEnabled] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const [audioReady, setAudioReady] = useState(false);
  const [needsActivation, setNeedsActivation] = useState(false);
  const callback = useRef(onWake);
  callback.current = onWake;
  const supported = !!recognitionConstructor();

  useEffect(() => {
    if (!supported) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    AsyncStorage.getItem(PREFERENCE_KEY).catch(() => null).then(saved => {
      if (disposed || saved === 'false') return;
      setEnabled(true);
      // Some browsers restore permission and playback; others need a tap.
      timer = setTimeout(() => { if (!disposed) setNeedsActivation(true); }, 700);
      void prepareLiveAudio().then(() => {
        if (disposed) return;
        clearTimeout(timer);
        setAudioReady(true);
        setNeedsActivation(false);
      }).catch(() => { if (!disposed) setNeedsActivation(true); });
    });
    return () => { disposed = true; clearTimeout(timer); };
  }, [supported]);

  const toggle = useCallback(() => {
    setError('');
    if (enabled && !needsActivation && audioReady) {
      setEnabled(false);
      void AsyncStorage.setItem(PREFERENCE_KEY, 'false').catch(() => {});
      return;
    }
    if (!supported) { setError('Trình duyệt chưa hỗ trợ câu gọi. Hãy dùng nút micro Live.'); return; }
    // Unlock playback during a tap, before subsequent hands-free calls.
    void prepareLiveAudio().then(() => {
      setAudioReady(true);
      setNeedsActivation(false);
      setEnabled(true);
      void AsyncStorage.setItem(PREFERENCE_KEY, 'true').catch(() => {});
    }).catch(() => { setNeedsActivation(true); setError('Không bật được âm thanh. Hãy thử lại.'); });
  }, [audioReady, enabled, needsActivation, supported]);

  useEffect(() => {
    if (!enabled || paused || !supported || !audioReady || needsActivation) { setListening(false); return; }
    const Constructor = recognitionConstructor();
    if (!Constructor) return;
    let disposed = false;
    let recognition: Recognition | null = null;
    let restart: ReturnType<typeof setTimeout> | undefined;
    let wake = false;
    const start = () => {
      if (disposed || recognition || document.visibilityState !== 'visible') return;
      const current = new Constructor();
      recognition = current;
      current.lang = 'vi-VN';
      current.continuous = true;
      current.interimResults = true;
      current.onresult = event => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const text = event.results[i][0].transcript.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z\s]/g, ' ');
          if (/\bxin\s+chao\b/.test(text)) {
            wake = true;
            current.abort();
            break;
          }
        }
      };
      current.onerror = event => {
        if (disposed) return;
        if (['not-allowed', 'service-not-allowed', 'audio-capture', 'network'].includes(event.error)) {
          disposed = true;
          setNeedsActivation(true);
          setListening(false);
          setError(event.error === 'network' ? 'Nhận diện câu gọi mất kết nối. Bật lại để thử.' : 'Không nghe được câu gọi. Kiểm tra quyền micro hoặc dùng micro Live.');
        }
      };
      current.onend = () => {
        if (recognition === current) recognition = null;
        if (disposed) return;
        setListening(false);
        if (wake) { disposed = true; callback.current(); return; }
        if (document.visibilityState === 'visible') restart = setTimeout(start, 800);
      };
      try { current.start(); setListening(true); }
      catch {
        recognition = null;
        disposed = true;
        setListening(false);
        setNeedsActivation(true);
        setError('Bấm Bật nghe xin chào để kích hoạt micro.');
      }
    };
    const visibility = () => {
      clearTimeout(restart);
      if (document.visibilityState !== 'visible') { recognition?.abort(); setListening(false); }
      else start();
    };
    document.addEventListener('visibilitychange', visibility);
    start();
    return () => {
      disposed = true;
      clearTimeout(restart);
      recognition?.abort();
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [audioReady, enabled, needsActivation, paused, supported]);

  return {enabled, listening, error, supported, needsActivation, toggle};
}
