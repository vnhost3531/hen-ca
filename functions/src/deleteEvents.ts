import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { onCall } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { deleteProjectEvents } from './eventDeletion.js';
import { sendPush } from './expoPush.js';
import { tokensForApp } from './appPushTokens.js';

export const deleteEvents = onCall({region: 'asia-east2', timeoutSeconds: 540}, req =>
  deleteProjectEvents(getFirestore(), req.auth?.uid, req.data ?? {}));

export const processEventDeletion = onDocumentCreated({
  document: 'eventDeletionJobs/{jobId}', region: 'asia-east2', retry: true, timeoutSeconds: 540,
}, async event => {
  if (!event.data) return;
  const db = getFirestore();
  const snapshot = await event.data.ref.get();
  const job = snapshot.data();
  if (!job || job.processedAt) return;
  // Delete comments too; deleting a document alone leaves subcollections behind.
  for (const item of job.events as {id: string; title: string}[]) {
    await db.recursiveDelete(db.collection(`projects/${job.projectId}/events/${item.id}/comments`));
  }
  if (job.notify) {
    const tokens = await tokensForApp(db);
    await sendPush(tokens, 'Lịch hẹn đã bị xóa', `${job.events[0].title} đã bị hủy.`, {
      kind: 'event-deleted', projectId: job.projectId, eventId: job.events[0].id,
    }, {sound: 'custom_sound.wav', channelId: 'hen-ca-deletion-v4'});
  }
  await snapshot.ref.update({processedAt: FieldValue.serverTimestamp()});
});
