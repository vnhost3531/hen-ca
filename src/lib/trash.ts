import {collection, deleteDoc, doc, getDocs, onSnapshot, orderBy, query, serverTimestamp, setDoc, Timestamp, writeBatch} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import {ProjectEvent} from '@/lib/types';

const RETENTION_MS = 24 * 60 * 60 * 1000;
export type TrashedEvent = {id:string; projectId:string; eventId:string; title:string; event:Record<string,unknown>; deletionNote?:string; deletedAt?:Timestamp; expiresAt?:Timestamp};

function newTrashId(){return doc(collection(db,'users','_','eventTrash')).id;}
export async function archiveEvent(uid:string,projectId:string,eventId:string,event:ProjectEvent,deletionNote?:string) {
  const ref=doc(db,'users',uid,'eventTrash',newTrashId());
  const {id,...eventData}=event;
  const note=deletionNote?.trim();
  await setDoc(ref,{projectId,eventId,title:event.title,event:eventData,...(note?{deletionNote:note}:{}),deletedAt:serverTimestamp(),...(event.status==='completed'?{}:{expiresAt:Timestamp.fromMillis(Date.now()+RETENTION_MS)})});
}
export function subscribeTrash(uid:string,callback:(events:TrashedEvent[])=>void) {
  return onSnapshot(query(collection(db,'users',uid,'eventTrash'),orderBy('deletedAt','desc')),snapshot=>callback(snapshot.docs.map(item=>({id:item.id,...item.data()} as TrashedEvent))),error=>console.info('Chưa tải được rác lưu trữ.',error));
}
export async function restoreTrashedEvent(uid:string,item:TrashedEvent) {
  const {completedAmount,completionNotes,completedAt,recordingStartedAt,...event}=item.event;
  await setDoc(doc(db,'projects',item.projectId,'events',item.eventId),{...event,createdBy:uid,status:'scheduled',reminderSentAt:null});
  await deleteDoc(doc(db,'users',uid,'eventTrash',item.id));
}
export async function permanentlyDeleteTrash(uid:string,itemId:string) { await deleteDoc(doc(db,'users',uid,'eventTrash',itemId)); }
export async function permanentlyDeleteAllTrash(uid:string) {
  const snapshot=await getDocs(collection(db,'users',uid,'eventTrash'));
  for(let start=0;start<snapshot.docs.length;start+=500){
    const batch=writeBatch(db);
    snapshot.docs.slice(start,start+500).forEach(item=>batch.delete(item.ref));
    await batch.commit();
  }
  return snapshot.docs.length;
}
export async function purgeExpiredTrash(uid:string) {
  const snapshot=await getDocs(collection(db,'users',uid,'eventTrash'));
  const now=Date.now();
  await Promise.all(snapshot.docs.filter(item=>item.get('expiresAt')?.toMillis?.()<=now).map(item=>deleteDoc(item.ref)));
}
