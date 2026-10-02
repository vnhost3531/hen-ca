import {getFunctions, httpsCallable} from 'firebase/functions';
import {firebaseApp} from './firebase';

const telegramFunctions = getFunctions(firebaseApp, 'asia-east2');

type TelegramStatus = {connected: boolean; username: string | null};
type TelegramLink = {url: string; expiresAtMillis: number};

export async function getTelegramStatus() {
  const call = httpsCallable<void, TelegramStatus>(telegramFunctions, 'getTelegramStatus');
  return (await call()).data;
}

export async function createTelegramLink() {
  const call = httpsCallable<void, TelegramLink>(telegramFunctions, 'createTelegramLink');
  return (await call()).data;
}

export async function unlinkTelegram() {
  const call = httpsCallable<void, {unlinked: boolean}>(telegramFunctions, 'unlinkTelegram');
  return (await call()).data;
}
