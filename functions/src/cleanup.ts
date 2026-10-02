import {
  getFirestore,
  Timestamp,
} from 'firebase-admin/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';

const db = getFirestore();

function startOfTodayVietnam() {
  const VIETNAM_OFFSET = 7 * 60 * 60 * 1000;

  const vietnamNow = new Date(
    Date.now() + VIETNAM_OFFSET
  );

  const startUtc =
    Date.UTC(
      vietnamNow.getUTCFullYear(),
      vietnamNow.getUTCMonth(),
      vietnamNow.getUTCDate()
    ) - VIETNAM_OFFSET;

  return startUtc;
}

export const cleanupOldEvents = onSchedule(
  {
    schedule: '5 0 * * *',
    timeZone: 'Asia/Ho_Chi_Minh',
    region: 'asia-east2',
  },
  async () => {
    const startToday = Timestamp.fromMillis(
      startOfTodayVietnam()
    );

    const cancelledEvents = await db
      .collectionGroup('events')
      .where('status', '==', 'cancelled')
      .get();

    const expiredEvents = cancelledEvents.docs.filter(event => {
      const startsAt = event.get('startsAt') as Timestamp | undefined;
      return !!startsAt && startsAt.toMillis() < startToday.toMillis();
    });

    for (const event of expiredEvents) {
      await db.recursiveDelete(event.ref);
    }

    console.log(
      `Deleted ${expiredEvents.length} expired cancelled events`
    );
  }
);
