import {eventDateLabel,isMultiDayEvent} from '@/lib/multiDayEvents';
import {
  addDoc, arrayUnion,
  type Query, type DocumentData,
  getDoc,
  getDocs,
  getCountFromServer,
  collection,
  doc,
  deleteField, onSnapshot, runTransaction, updateDoc,
  orderBy, where, limit,
  query,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore'; import { Platform } from 'react-native'; import { auth, db, functions } from '@/lib/firebase'; import { EventInput,normalizeEvent,validateEvent } from '@/lib/validation'; import { EventType, ProjectEvent } from '@/lib/types';
import {vietnamDayNumber, vietnamPickerDateAfterMonths, vietnamPickerDateToInstant} from '@/lib/vietnamTime';
import { cancelEventReminderLocally, notifyEventRestoredLocally, sendEventCancelledPush, sendEventRestoredPush } from '@/lib/notifications';
import {httpsCallable} from 'firebase/functions';

export const COMMON_EVENTS_PROJECT_ID = '_common';

function isBillingOrFunctionUnavailable(error:unknown){
  const value=(error??{}) as {code?:string;message?:string};
  return value.code==='functions/internal' || value.code==='functions/unavailable' || /billing is disabled|service unavailable|function.*unavailable/i.test(value.message??'');
}

// Billing outages must not make the primary delete action impossible. This
// fallback is intentionally limited to operations allowed by Firestore Rules
// (the callable also supports deleting an event created by a project member).
async function deleteArchivedEventDirectly(projectId:string,eventId:string,deletionNote?:string){
  const uid=auth.currentUser?.uid;
  if(!uid)throw new Error('Bạn cần đăng nhập.');
  const eventRef=doc(db,'projects',projectId,'events',eventId);
  const trashRef=doc(collection(db,'users',uid,'eventTrash'));
  return runTransaction(db,async transaction=>{
    const event=await transaction.get(eventRef);
    if(!event.exists())return {deletedCount:0};
    if(projectId!=='_common'){
      const project=await transaction.get(doc(db,'projects',projectId));
      if(!project.exists()||project.get('ownerId')!==uid)throw new Error('Chỉ chủ dự án mới có thể xóa lịch khi máy chủ chức năng tạm thời không khả dụng.');
    }
    const value=event.data();
    const note=deletionNote?.trim()??'';
    if(note.length>500)throw new Error('Chú thích xóa tối đa 500 ký tự.');
    transaction.set(trashRef,{projectId,eventId,title:String(value.title??'Lịch hẹn'),event:value,...(note?{deletionNote:note}:{}),deletedAt:serverTimestamp(),...(value.status==='completed'?{}:{expiresAt:Timestamp.fromMillis(Date.now()+24*60*60*1000)})});
    transaction.delete(eventRef);
    return {deletedCount:1};
  });
}

async function deleteEventFromClient(projectId:string,eventId:string,deletionNote?:string){
  const remove=httpsCallable<{projectId:string;eventId:string;archive:true;deletionNote?:string},{deletedCount:number}>(functions,'deleteEvents');
  let result;
  try{
    result=await remove({projectId,eventId,archive:true,...(deletionNote?{deletionNote}: {})});
  }catch(error){
    if(!isBillingOrFunctionUnavailable(error))throw error;
    result={data:await deleteArchivedEventDirectly(projectId,eventId,deletionNote)};
  }
  void cancelEventReminderLocally(projectId,eventId).catch(error=>console.info('Lịch đã xóa; chưa hủy được nhắc cục bộ.',error));
  return result.data;
}
export async function deleteEvent(projectId:string,eventId:string,deletionNote?:string){
  return deleteEventFromClient(projectId,eventId,deletionNote);
}
export async function deleteAllEvents(projectId:string){
  const events=await getDocs(collection(db,'projects',projectId,'events'));
  const deleted=await Promise.all(events.docs.filter(event=>event.get('status')!=='completed').map(event=>deleteEventFromClient(projectId,event.id)));
  return {deletedCount:deleted.reduce((count,result)=>count+result.deletedCount,0)};
}
export async function deleteEventsOnDate(projectId:string,date:Date){
  const events=await getDocs(collection(db,'projects',projectId,'events'));
  const matching=events.docs.filter(event=>{
    const startsAt=event.get('startsAt') as Timestamp|undefined;
    return event.get('status')!=='completed'&&!!startsAt&&vietnamDayNumber(startsAt.toDate())===vietnamDayNumber(date);
  });
  const deleted=await Promise.all(matching.map(event=>deleteEventFromClient(projectId,event.id)));
  return {deletedCount:deleted.reduce((count,result)=>count+result.deletedCount,0)};
}
export async function createEvent(projectId:string,uid:string,input:EventInput){
  const v=normalizeEvent(input);
  const errors=validateEvent(v);
  if(errors.length)throw new Error(errors.join('\n'));
  const latestAllowedDay=vietnamDayNumber(vietnamPickerDateToInstant(vietnamPickerDateAfterMonths(2)));
  const lastDay=vietnamDayNumber(v.allDay&&v.endsAt?new Date(v.endsAt.getTime()-1):v.startsAt);
  if(lastDay>latestAllowedDay)throw new Error('Không thể tạo lịch hẹn quá hai tháng kể từ hôm nay.');
  if(v.allDay&&vietnamDayNumber(v.startsAt)<vietnamDayNumber(new Date()))throw new Error('Ngày bắt đầu không được ở quá khứ.');
  return addDoc(collection(db,'projects',projectId,'events'),{...v,type:v.type??'solo',startsAt:Timestamp.fromDate(v.startsAt),...(v.allDay&&v.endsAt?{endsAt:Timestamp.fromDate(v.endsAt)}:{}),createdBy:uid,createdPlatform:Platform.OS==='web'?'web':'native',createdAt:serverTimestamp(),reminderSentAt:null,status:'scheduled'});
}
export async function editScheduledEvent(projectId:string,eventId:string,input:{title:string;phoneNumber:string;startsAt:Date;startsAtChanged:boolean;description:string;type:EventType;allDay?:boolean;endsAt?:Date}){
  const value=normalizeEvent(input);
  const errors=validateEvent(value);
  if(errors.length)throw new Error(errors.join('\n'));
  const eventRef=doc(db,'projects',projectId,'events',eventId);
  await runTransaction(db,async transaction=>{
    const event=await transaction.get(eventRef);
    if(!event.exists())throw new Error('Không tìm thấy lịch hẹn.');
    const current=event.data();
    if(current.allDay===true&&!input.allDay&&input.startsAtChanged)throw new Error('Hãy dùng biểu mẫu khoảng ngày để sửa ngày của lịch nhiều ngày.');
    const update:Record<string,unknown>={};
    if(String(current.title??'')!==value.title)update.title=value.title;
    if(String(current.phoneNumber??'')!==value.phoneNumber)update.phoneNumber=value.phoneNumber;
    if(String(current.description??'')!==value.description)update.description=value.description;
    if(String(current.type??'solo')!==value.type)update.type=value.type;
    const previousStartsAt=current.startsAt as Timestamp|undefined;
    if(input.startsAtChanged&&previousStartsAt?.toMillis()!==value.startsAt.getTime()){
      update.startsAt=Timestamp.fromDate(value.startsAt);
      update.reminderSentAt=null;
    }
    if(input.allDay&&value.endsAt){
      if(vietnamDayNumber(new Date(value.endsAt.getTime()-1))>vietnamDayNumber(vietnamPickerDateToInstant(vietnamPickerDateAfterMonths(2))))throw new Error('Ngày kết thúc phải nằm trong hai tháng tới.');
      if(current.allDay!==true)update.allDay=true;
      if((current.endsAt as Timestamp|undefined)?.toMillis()!==value.endsAt.getTime())update.endsAt=Timestamp.fromDate(value.endsAt);
    }
    if(!Object.keys(update).length)return;
    transaction.update(eventRef,{...update,status:'scheduled',scheduleEditHistory:arrayUnion({editedAt:Timestamp.now()})});
  });
}
export async function setEventStatus(projectId:string,eventId:string,status:'cancelled'|'not-arrived',cancellationNotes?:string,eventDetails?:{title:string;startsAt:Date;dateLabel?:string}){
  if(status==='cancelled'){
    const notes=cancellationNotes?.trim()??'';
    if(notes.length>500)throw new Error('Chú thích hủy tối đa 500 ký tự.');
    const eventRef=doc(db,'projects',projectId,'events',eventId);
    let title=eventDetails?.title;
    let startsAt=eventDetails?.startsAt;
  let dateLabel=eventDetails?.dateLabel;
    if(!title||!startsAt){
      const event=await getDoc(eventRef);
      if(!event.exists())throw new Error('Không tìm thấy lịch hẹn.');
      title=String(event.get('title')??'Khách hàng');
      startsAt=(event.get('startsAt') as Timestamp).toDate();
    if(isMultiDayEvent(event.data() as ProjectEvent))dateLabel=eventDateLabel(event.data() as ProjectEvent);
    }
    await updateDoc(eventRef,{status,cancellationNotes:notes,cancelledAt:serverTimestamp()});
    void cancelEventReminderLocally(projectId,eventId).catch(error=>console.info('Lịch đã hủy; chưa hủy được nhắc cục bộ.',error));
    void sendEventCancelledPush(projectId,eventId,title!,startsAt!,dateLabel).catch(error=>console.info('Lịch đã hủy; thông báo sẽ không làm thay đổi kết quả hủy.',error));
    return;
  }
  await updateDoc(doc(db,'projects',projectId,'events',eventId),{status});
}
export async function restoreCancelledEvent(projectId:string,eventId:string,eventDetails?:{title:string;startsAt:Date;dateLabel?:string}){
  const eventRef=doc(db,'projects',projectId,'events',eventId);
  let title=eventDetails?.title;
  let startsAt=eventDetails?.startsAt;
  let dateLabel=eventDetails?.dateLabel;
  if(!title||!startsAt){
    const event=await getDoc(eventRef);
    if(!event.exists())throw new Error('Không tìm thấy lịch hẹn.');
    title=String(event.get('title')??'Khách hàng');
    startsAt=(event.get('startsAt') as Timestamp).toDate();
    if(isMultiDayEvent(event.data() as ProjectEvent))dateLabel=eventDateLabel(event.data() as ProjectEvent);
  }
  await updateDoc(eventRef,{status:'scheduled',cancellationNotes:deleteField(),cancelledAt:deleteField()});
  const uid=auth.currentUser?.uid;
  void notifyEventRestoredLocally(title!,startsAt!,dateLabel).catch(error=>console.info('Lịch đã được khôi phục; thông báo cục bộ sẽ không làm thay đổi kết quả khôi phục.',error));
  void sendEventRestoredPush(projectId,eventId,title!,startsAt!,uid,dateLabel).catch(error=>console.info('Lịch đã được khôi phục; thông báo sẽ không làm thay đổi kết quả khôi phục.',error));
}
export async function startRecording(projectId:string,eventId:string,recordingBy:string,form?:{type:EventType;description:string}){
  if(!projectId||!eventId)throw new Error('Không tìm thấy lịch hẹn.');
  if(!['Sơn','Duy Anh','Duy'].includes(recordingBy))throw new Error('Người thu không hợp lệ.');
  let recordingUpdate:{type:EventType;description:string}|undefined;
  if(form!==undefined){
    if(!['solo','duet','spoken','group'].includes(form.type))throw new Error('Hình thức không hợp lệ.');
    const description=form.description.trim();
    if(description.length>100)throw new Error('Chú thích tốp ca tối đa 100 ký tự.');
    recordingUpdate={type:form.type,description};
  }
  const events=await getDocs(query(collection(db,'projects',projectId,'events'),where('status','==','recording'),limit(1)));
  if(events.docs.some(item=>item.id!==eventId&&item.get('status')==='recording'))throw new Error('Cần hoàn tất lịch đang thu trước khi bắt đầu lịch khác.');
  await runTransaction(db,async transaction=>{
    const eventRef=doc(db,'projects',projectId,'events',eventId);
    const event=await transaction.get(eventRef);
    if(!event.exists())throw new Error('Không tìm thấy lịch hẹn.');
    if(event.get('status')==='recording'){
      transaction.update(eventRef,{recordingBy});
      return;
    }
    transaction.update(eventRef,{status:'recording',recordingStartedAt:serverTimestamp(),recordingBy,...(recordingUpdate??{type:deleteField()})});
  });
}
export async function completeEvent(projectId:string,eventId:string,amount:number,completionNotes:string,songCount:number,form:{type:EventType;description:string;recordingBy:string;quickTakeSongCount?:number|null;groupSize?:number|null}){
  if(!Number.isFinite(amount)||amount<0)throw new Error('Số tiền phải là số từ 0 trở lên.');
  if(!Number.isInteger(songCount)||songCount<1)throw new Error('Số bài phải là số nguyên từ 1 trở lên.');
  if(form.quickTakeSongCount!=null&&(!Number.isInteger(form.quickTakeSongCount)||form.quickTakeSongCount<1||form.quickTakeSongCount>songCount))throw new Error('Số bài lấy nhanh phải từ 1 đến số bài đã nhập.');
  const notes=completionNotes.trim();
  if(notes.length>500)throw new Error('Chú thích tối đa 500 ký tự.');
  if(!['solo','duet','spoken','group'].includes(form.type))throw new Error('Hình thức không hợp lệ.');
  const groupSize=form.type==='group'?form.groupSize??null:null;
  if(form.type==='group'&&(!Number.isInteger(groupSize)||(groupSize as number)<3))throw new Error('Số người trong tốp ca phải là số nguyên từ 3 trở lên.');
  if(!['S\u01a1n','Duy Anh','Duy'].includes(form.recordingBy))throw new Error('Ng\u01b0\u1eddi thu kh\u00f4ng h\u1ee3p l\u1ec7.');
  const description=form.description.trim();
  if(description.length>100)throw new Error('Chú thích tốp ca tối đa 100 ký tự.');
  await updateDoc(doc(db,'projects',projectId,'events',eventId),{status:'completed',completedAmount:amount,completedSongCount:songCount,quickTakeSongCount:form.quickTakeSongCount??null,completionNotes:notes,completedAt:serverTimestamp(),recordingBy:form.recordingBy,type:form.type,description,groupSize});
}
export async function editCompletedEvent(projectId:string,eventId:string,amount:number,reason:string){
  if(!Number.isFinite(amount)||amount<0)throw new Error('Số tiền phải là số từ 0 trở lên.');
  const trimmedReason=reason.trim();
  if(!trimmedReason)throw new Error('Cần nhập lý do sửa.');
  if(trimmedReason.length>500)throw new Error('Lý do sửa tối đa 500 ký tự.');
  const eventRef=doc(db,'projects',projectId,'events',eventId);
  const snapshot=await getDoc(eventRef);
  if(!snapshot.exists())throw new Error('Không tìm thấy lịch hẹn.');
  const previousAmount=Number(snapshot.get('completedAmount')??0);
  await updateDoc(eventRef,{completedAmount:amount,completionEditHistory:arrayUnion({previousAmount,updatedAmount:amount,reason:trimmedReason,editedAt:Timestamp.now()})});
}
export async function editCompletedSongCount(projectId:string,eventId:string,songCount:number,reason:string){
  if(!Number.isInteger(songCount)||songCount<1)throw new Error('Số bài phải là số nguyên từ 1 trở lên.');
  const trimmedReason=reason.trim();
  if(!trimmedReason)throw new Error('Cần nhập lý do sửa số bài.');
  if(trimmedReason.length>500)throw new Error('Lý do sửa tối đa 500 ký tự.');
  const eventRef=doc(db,'projects',projectId,'events',eventId);
  const snapshot=await getDoc(eventRef);
  if(!snapshot.exists())throw new Error('Không tìm thấy lịch hẹn.');
  const previousSongCount=Number(snapshot.get('completedSongCount')??1);
  const quickTakeSongCount=snapshot.get('quickTakeSongCount');
  if(typeof quickTakeSongCount==='number'&&quickTakeSongCount>songCount)throw new Error('Số bài không thể nhỏ hơn số bài lấy nhanh.');
  await updateDoc(eventRef,{completedSongCount:songCount,completionSongEditHistory:arrayUnion({previousSongCount,updatedSongCount:songCount,reason:trimmedReason,editedAt:Timestamp.now()})});
}
export async function editCompletedQuickTakeSongCount(projectId:string,eventId:string,songCount:number,reason:string){
  if(!Number.isInteger(songCount)||songCount<1)throw new Error('Số bài lấy nhanh phải là số nguyên từ 1 trở lên.');
  const trimmedReason=reason.trim();
  if(!trimmedReason)throw new Error('Cần nhập lý do sửa số bài lấy nhanh.');
  if(trimmedReason.length>500)throw new Error('Lý do sửa tối đa 500 ký tự.');
  const eventRef=doc(db,'projects',projectId,'events',eventId);
  const snapshot=await getDoc(eventRef);
  if(!snapshot.exists())throw new Error('Không tìm thấy lịch hẹn.');
  const completedSongCount=Number(snapshot.get('completedSongCount')??1);
  if(songCount>completedSongCount)throw new Error('Số bài lấy nhanh không thể lớn hơn tổng số bài của lịch.');
  const currentQuickTakeSongCount=snapshot.get('quickTakeSongCount');
  const previousSongCount=typeof currentQuickTakeSongCount==='number'?currentQuickTakeSongCount:null;
  await updateDoc(eventRef,{quickTakeSongCount:songCount,quickTakeSongEditHistory:arrayUnion({previousSongCount,updatedSongCount:songCount,reason:trimmedReason,editedAt:Timestamp.now()})});
}
export async function markCompletedQuickTakeDoneSongCount(projectId:string,eventId:string,songCount:number){
  if(!Number.isInteger(songCount)||songCount<1)throw new Error('Số bài làm nhanh phải là số nguyên từ 1 trở lên.');
  const eventRef=doc(db,'projects',projectId,'events',eventId);
  const snapshot=await getDoc(eventRef);
  if(!snapshot.exists())throw new Error('Không tìm thấy lịch hẹn.');
  if(snapshot.get('status')!=='completed')throw new Error('Chỉ có thể ghi nhận bài làm nhanh cho lịch đã hoàn thành.');
  const quickTakeSongCount=snapshot.get('quickTakeSongCount');
  if(typeof quickTakeSongCount!=='number'||!Number.isInteger(quickTakeSongCount)||songCount>quickTakeSongCount)throw new Error('Số bài làm nhanh không thể vượt quá số bài lấy nhanh của lịch.');
  await updateDoc(eventRef,{quickTakeDoneSongCount:songCount});
}
export async function editCompletedRecorder(projectId:string,eventId:string,recordingBy:string,reason:string){
  if(!['Sơn','Duy Anh','Duy'].includes(recordingBy))throw new Error('Người thu không hợp lệ.');
  const trimmedReason=reason.trim();
  if(!trimmedReason)throw new Error('Cần nhập lý do đổi người thu.');
  if(trimmedReason.length>500)throw new Error('Lý do đổi tối đa 500 ký tự.');
  const eventRef=doc(db,'projects',projectId,'events',eventId);
  const snapshot=await getDoc(eventRef);
  if(!snapshot.exists())throw new Error('Không tìm thấy lịch hẹn.');
  const previousRecorder=String(snapshot.get('recordingBy')??'Chưa chọn');
  await updateDoc(eventRef,{recordingBy,recorderEditHistory:arrayUnion({previousRecorder,updatedRecorder:recordingBy,reason:trimmedReason,editedAt:Timestamp.now()})});
}
// Prefer the first server snapshot; fall back to cache if connectivity is slow.
function subscribeFreshSchedule(eventsQuery:Query<DocumentData>,cb:(events:ProjectEvent[])=>void,onError?:(error:Error)=>void){
  let ready=false;
  let cached:ProjectEvent[]|undefined;
  const fallback=setTimeout(()=>{ready=true;if(cached)cb(cached);},5000);
  const stop=onSnapshot(eventsQuery,{includeMetadataChanges:true},snapshot=>{
    const events=snapshot.docs.map(d=>({id:d.id,...d.data()} as ProjectEvent));
    cached=events;
    if(!snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites){ready=true;clearTimeout(fallback);}
    if(ready)cb(events);
  },error=>{clearTimeout(fallback);onError?.(error);});
  return()=>{clearTimeout(fallback);stop();};
}
export function subscribeEventsInRange(
  projectId:string,
  startAt:Date,
  endAt:Date,
  cb:(v:ProjectEvent[])=>void,
  onError?:(error:Error)=>void
) {
  const events=collection(db,'projects',projectId,'events');
  return subscribeFreshSchedule(
    query(events,where('startsAt','>=',Timestamp.fromDate(startAt)),where('startsAt','<',Timestamp.fromDate(endAt)),orderBy('startsAt')),
    cb,onError
  );
}
export function subscribeMultiDayEvents(projectId:string,from:Date,cb:(events:ProjectEvent[])=>void,onError?:(error:Error)=>void){
  return subscribeFreshSchedule(query(collection(db,'projects',projectId,'events'),where('endsAt','>',Timestamp.fromDate(from))),cb,onError);
}
export function subscribeCompletedEventsInRange(
  projectId:string,
  startAt:Date,
  endAt:Date,
  cb:(v:ProjectEvent[])=>void,
  onError?:(error:Error)=>void
) {
  const events=collection(db,'projects',projectId,'events');
  return onSnapshot(
    query(
      events,
      where('status','==','completed'),
      where('startsAt','>=',Timestamp.fromDate(startAt)),
      where('startsAt','<',Timestamp.fromDate(endAt)),
      orderBy('startsAt')
    ),
    {includeMetadataChanges:true},
    snapshot=>cb(snapshot.docs.map(d=>({id:d.id,...d.data()} as ProjectEvent))),
    onError
  );
}
export function subscribePinnedEvents(projectId:string,cb:(v:ProjectEvent[])=>void,onError?:(error:Error)=>void) {
  return subscribeFreshSchedule(
    query(collection(db,'projects',projectId,'events'),where('status','in',['recording','not-arrived'])),
    cb,onError
  );
}
export function subscribeOverdueEvents(projectId:string,through:Date,cb:(v:ProjectEvent[])=>void,onError?:(error:Error)=>void) {
  return subscribeFreshSchedule(
    query(
      collection(db,'projects',projectId,'events'),
      where('status','==','scheduled'),
      where('startsAt','<',Timestamp.fromDate(through)),
      orderBy('startsAt')
    ),
    cb,
    onError
  );
}
export async function getEventCounts(projectId:string) {
  const events=collection(db,'projects',projectId,'events');
  const [total,nonRemaining]=await Promise.all([
    getCountFromServer(events),
    getCountFromServer(query(events,where('status','in',['completed','cancelled']))),
  ]);
  const totalCount=total.data().count;
  return {total:totalCount,remaining:Math.max(0,totalCount-nonRemaining.data().count)};
}
export function subscribeEvents(
  projectId: string,
  cb: (v: ProjectEvent[]) => void,
  onServerSnapshot?: (v: ProjectEvent[]) => void,
  onError?: (error: Error) => void
) {
  return onSnapshot(
    query(
      collection(db, 'projects', projectId, 'events'),
      orderBy('startsAt')
    ),
    {includeMetadataChanges: true},
    (snapshot) => {
      const events = snapshot.docs.map(
          (d) =>
            ({
              id: d.id,
              ...d.data(),
            }) as ProjectEvent
        );
      cb(events);
      if (!snapshot.metadata.fromCache) onServerSnapshot?.(events);
    },
    onError
  );
}
export function subscribeEvent(projectId:string,eventId:string,cb:(v:ProjectEvent|null)=>void){return onSnapshot(doc(db,'projects',projectId,'events',eventId),s=>cb(s.exists()?({id:s.id,...s.data()} as ProjectEvent):null),error=>console.info('Chưa tải được lịch hẹn.',error));}
