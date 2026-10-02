import { FieldValue, Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';

export function documentId(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.includes('/') || value === '.' || value === '..' || value.length > 256) {
    throw new HttpsError('invalid-argument', 'Mã dự án hoặc lịch hẹn không hợp lệ.');
  }
  return value;
}

// The deletion and notification job commit together. Retrying an already deleted
// event does not produce another job. Automatic cleanup does not use this path.
export async function deleteProjectEvents(db: Firestore, uid: string | undefined, data: {projectId?: unknown; eventId?: unknown; all?: unknown}) {
  if (!uid) throw new HttpsError('unauthenticated', 'Bạn cần đăng nhập.');
  const projectId = documentId(data.projectId);
  const all = data.all === true;
  const eventId = all ? undefined : documentId(data.eventId);
  const project = db.doc(`projects/${projectId}`);
  let deletedCount = 0;

  // Bounded pages also cover old events hidden by the mobile date filter.
  do {
    const job = db.collection('eventDeletionJobs').doc();
    const count = await db.runTransaction(async tx => {
      const p = await tx.get(project);
      if (!p.exists) throw new HttpsError('not-found', 'Dự án không còn tồn tại.');
      const owner = p.get('ownerId') === uid;
      if (all && !owner) throw new HttpsError('permission-denied', 'Chỉ chủ dự án được xóa tất cả lịch hẹn.');
      const events = all
        ? (await tx.get(project.collection('events').limit(200))).docs
        : [await tx.get(project.collection('events').doc(eventId!))].filter(s => s.exists);
      if (!all && events.some(s => !owner && s.get('createdBy') !== uid)) {
        throw new HttpsError('permission-denied', 'Chỉ người tạo hoặc chủ dự án được xóa lịch này.');
      }
      if (!events.length) return 0;
      for (const event of events) tx.delete(event.ref);
      tx.set(job, {
        projectId, deletedBy: uid, notify: !all,
        events: events.map(event => ({id: event.id, title: String(event.get('title') ?? 'Lịch hẹn')})),
        createdAt: FieldValue.serverTimestamp(), processedAt: null,
      });
      return events.length;
    });
    deletedCount += count;
    if (!all || count < 200) break;
  } while (true);
  return {deletedCount};
}
