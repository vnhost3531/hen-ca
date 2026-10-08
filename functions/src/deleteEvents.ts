import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { onCall } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import {getMessaging} from 'firebase-admin/messaging';
import { deleteArchivedEvent, deleteProjectEvents } from './eventDeletion.js';
import { sendPush } from './expoPush.js';
import { tokensForApp } from './appPushTokens.js';

export const deleteEvents = onCall({region: 'asia-east2', timeoutSeconds: 540}, req =>
  req.data?.archive===true
    ? deleteArchivedEvent(getFirestore(),req.auth?.uid,req.data)
    : deleteProjectEvents(getFirestore(), req.auth?.uid, req.data ?? {}));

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
    const body=job.deletedByName==='Sơn'?`Sơn đã xóa lịch: ${job.events[0].title}`:`${job.events[0].title} đã bị hủy.`;
    const data={kind:'event-deleted',projectId:String(job.projectId),eventId:String(job.events[0].id)};
    await sendPush(tokens, 'Lịch hẹn đã bị xóa', body, data, {sound: 'custom_sound.wav', channelId: 'hen-ca-deletion-v4'});
    const tokenDocs=await db.collectionGroup('pushTokens').where('platform','==','web').get();
    const webTokens=[...new Set(tokenDocs.docs.map(item=>item.get('token')).filter((token):token is string=>typeof token==='string'&&!!token))];
    for(let offset=0;offset<webTokens.length;offset+=500){
      const result=await getMessaging().sendEachForMulticast({tokens:webTokens.slice(offset,offset+500),notification:{title:'Lịch hẹn đã bị xóa',body},data,webpush:{headers:{Urgency:'high',TTL:'120'},notification:{icon:'/icon-192.png',badge:'/icon-192.png'}}});
      const failed=result.responses.find(item=>!item.success&&!['messaging/registration-token-not-registered','messaging/invalid-registration-token'].includes(item.error?.code??''));
      if(failed)throw new Error(`Deletion web push failed: ${failed.error?.code}`);
    }
  }
  await snapshot.ref.update({processedAt: FieldValue.serverTimestamp()});
});
