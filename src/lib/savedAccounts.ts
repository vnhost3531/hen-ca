import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = '@hen-ca/saved-accounts-v1';
const MAX_SAVED_ACCOUNTS = 6;

function cleanAccount(value: unknown) {
  return typeof value === 'string' ? value.trim().toLowerCase().slice(0, 100) : '';
}

export async function getSavedAccounts() {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.map(cleanAccount).filter(Boolean))].slice(0, MAX_SAVED_ACCOUNTS);
  } catch {
    return [];
  }
}

export async function rememberAccount(account: string) {
  const value = cleanAccount(account);
  if (!value) return;
  const previous = await getSavedAccounts();
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify([value, ...previous.filter(item => item !== value)].slice(0, MAX_SAVED_ACCOUNTS)));
}
