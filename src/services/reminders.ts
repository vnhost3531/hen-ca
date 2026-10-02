import AsyncStorage from '@react-native-async-storage/async-storage';
import {httpsCallable, getFunctions} from 'firebase/functions';
import {Platform} from 'react-native';
import {firebaseApp} from '@/lib/firebase';
import {cancelAllEventRemindersLocally} from '@/lib/notifications';

let serverReminderBackfill: Promise<void>|undefined;
let legacyReminderCleanup: Promise<void>|undefined;
const LEGACY_REMINDER_CLEANUP_KEY='hen-ca:legacy-event-reminders-cleared:v1';

export function ensureUpcomingEventReminders() {
  if (!serverReminderBackfill) {
    const ensure = httpsCallable(getFunctions(firebaseApp, 'asia-east2'), 'ensureUpcomingEventReminders');
    serverReminderBackfill = ensure({}).then(() => undefined).catch(error => {
      serverReminderBackfill = undefined;
      throw error;
    });
  }
  return serverReminderBackfill;
}

// Server-side reminders replaced the per-project local listeners. Clear old
// local alarms once per device, then leave event synchronization to the server.
export function subscribeAppReminders() {
  if (Platform.OS === 'web') return () => {};
  if (!legacyReminderCleanup) {
    legacyReminderCleanup = AsyncStorage.getItem(LEGACY_REMINDER_CLEANUP_KEY)
      .then(async cleared => {
        if (cleared === '1') return;
        await cancelAllEventRemindersLocally();
        await AsyncStorage.setItem(LEGACY_REMINDER_CLEANUP_KEY, '1');
      })
      .catch(error => {
        legacyReminderCleanup = undefined;
        console.info('Could not clear legacy event reminders.', error);
      });
  }
  return () => {};
}
