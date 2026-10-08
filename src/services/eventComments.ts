import {addDoc,collection,limit,onSnapshot,orderBy,query,serverTimestamp} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import type {ChatMessage} from '@/lib/types';
export function subscribeEventComments(projectId:string,eventId:string,count:number,callback:(items:ChatMessage[])=>void,onError:(error:Error)=>void){
  return onSnapshot(query(collection(db,'projects',projectId,'events',eventId,'comments'),orderBy('createdAt','desc'),limit(count)),snapshot=>callback(snapshot.docs.map(item=>({id:item.id,...item.data()} as ChatMessage)).reverse()),onError);
}
export async function sendEventComment(projectId:string,eventId:string,uid:string,authorName:string,body:string){
  const text=body.trim();
  if(!text||text.length>1000)throw new Error('Bình luận cần từ 1 đến 1000 ký tự.');
  await addDoc(collection(db,'projects',projectId,'events',eventId,'comments'),{body:text,authorId:uid,authorName,createdAt:serverTimestamp()});
}
