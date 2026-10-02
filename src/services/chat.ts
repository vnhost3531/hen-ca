import { addDoc,collection,doc,DocumentData,getDoc,getDocs,limit,onSnapshot,orderBy,QueryDocumentSnapshot,QuerySnapshot,query,serverTimestamp,setDoc,startAfter,Timestamp,where,writeBatch } from 'firebase/firestore'; import { httpsCallable } from 'firebase/functions'; import { db,functions } from '@/lib/firebase'; import { ChatMessage } from '@/lib/types';
const path=(p:string,e?:string)=>e?collection(db,'projects',p,'events',e,'comments'):collection(db,'projects',p,'messages');
export const CHAT_PAGE_SIZE=30;
export type ChatCursor=QueryDocumentSnapshot<DocumentData>;
export type ChatPage={messages:ChatMessage[];cursor?:ChatCursor;hasMore:boolean};
type ChatMessageMapper=(snapshot:QueryDocumentSnapshot<DocumentData>)=>ChatMessage;
type ChatPageListener=(page:ChatPage)=>void;
type CachedChat={page?:ChatPage;listeners:Set<ChatPageListener>;holds:number;lastUsedAt:number;unsubscribe?:()=>void};
type ChatCacheMap=Map<string,CachedChat>;
const MAX_INACTIVE_CHAT_CACHES=12;
function trimInactiveChatCaches(caches:ChatCacheMap){
  while(caches.size>MAX_INACTIVE_CHAT_CACHES){
    const oldest=[...caches.entries()]
      .filter(([,cache])=>cache.holds===0&&cache.listeners.size===0&&!cache.unsubscribe)
      .sort((a,b)=>a[1].lastUsedAt-b[1].lastUsedAt)[0];
    if(!oldest)return;
    caches.delete(oldest[0]);
  }
}
function chatPage(snapshot:QuerySnapshot<DocumentData>,map:ChatMessageMapper):ChatPage{
  const docs=snapshot.docs;
  return {messages:docs.map(map).reverse(),cursor:docs[docs.length-1],hasMore:docs.length===CHAT_PAGE_SIZE};
}
export async function sendMessage(projectId:string,uid:string,authorName:string,body:string,eventId?:string){await addDoc(path(projectId,eventId),{body:body.trim(),authorId:uid,authorName,createdAt:serverTimestamp()});}
const projectMessage=(d:QueryDocumentSnapshot<DocumentData>)=>({id:d.id,...d.data()} as ChatMessage);
const projectCache=new Map<string,CachedChat>();
const cacheKey=(projectId:string,eventId?:string)=>`${projectId}:${eventId??''}`;
function stopCacheWhenUnused(cache:CachedChat,caches:ChatCacheMap){
  if(cache.holds===0&&cache.listeners.size===0){
    cache.unsubscribe?.();
    cache.unsubscribe=undefined;
    cache.lastUsedAt=Date.now();
    trimInactiveChatCaches(caches);
  }
}
function subscribeCached(cache:CachedChat,cb:ChatPageListener,caches:ChatCacheMap){
  cache.listeners.add(cb);
  cache.lastUsedAt=Date.now();
  if(cache.page)cb(cache.page);
  return()=>{cache.listeners.delete(cb);stopCacheWhenUnused(cache,caches);};
}
function startProjectCache(projectId:string,eventId?:string){
  const key=cacheKey(projectId,eventId);
  let cache=projectCache.get(key);
  if(!cache){cache={listeners:new Set(),holds:0,lastUsedAt:Date.now()};projectCache.set(key,cache);}
  cache.lastUsedAt=Date.now();
  if(!cache.unsubscribe){
    const messages=path(projectId,eventId);
    cache.unsubscribe=onSnapshot(query(messages,orderBy('createdAt','desc'),limit(CHAT_PAGE_SIZE)),s=>{
      cache!.page=chatPage(s,projectMessage);
      cache!.listeners.forEach(listener=>listener(cache!.page!));
    },error=>{cache!.unsubscribe=undefined;console.info('Chưa tải được tin nhắn.',error);});
  }
  return cache;
}
export function subscribeMessages(projectId:string,cb:ChatPageListener,eventId?:string){return subscribeCached(startProjectCache(projectId,eventId),cb,projectCache);}
export function prefetchMessages(projectId:string,eventId?:string){
  const cache=startProjectCache(projectId,eventId);
  cache.holds+=1;
  return()=>{cache.holds=Math.max(0,cache.holds-1);stopCacheWhenUnused(cache,projectCache);};
}
export async function loadOlderMessages(projectId:string,cursor:ChatCursor|undefined,eventId?:string){
  if(!cursor)return {messages:[],cursor:undefined,hasMore:false} satisfies ChatPage;
  const older=await getDocs(query(path(projectId,eventId),orderBy('createdAt','desc'),startAfter(cursor),limit(CHAT_PAGE_SIZE)));
  return chatPage(older,projectMessage);
}

export function directChatId(firstUid:string,secondUid:string){return [firstUid,secondUid].sort().map(encodeURIComponent).join(':');}
export async function markChatNotificationsRead(threadKey:string){await httpsCallable(functions,'markChatNotificationsRead')({threadKey});}
const directMessages=(chatId:string)=>collection(db,'directChats',chatId,'messages');
export type DirectChatPreview={lastMessage:string;lastSenderId:string|null};
export function subscribeDirectChatPreviews(uid:string,callback:(previews:Record<string,DirectChatPreview>)=>void){
  return onSnapshot(query(collection(db,'directChats'),where('participants','array-contains',uid)),snapshot=>{
    const previews:Record<string,DirectChatPreview>={};
    for(const item of snapshot.docs){
      const participants=item.get('participants') as string[]|undefined;
      const otherUid=participants?.find(participant=>participant!==uid);
      const body=item.get('lastMessage');
      if(otherUid&&typeof body==='string'&&body.trim()){
        const senderId=item.get('lastSenderId');
        previews[otherUid]={lastMessage:body,lastSenderId:typeof senderId==='string'?senderId:null};
      }
    }
    callback(previews);
  },error=>console.info('Could not load direct message previews.',error));
}
export async function ensureDirectChat(chatId:string,firstUid:string,secondUid:string){
  const chatRef=doc(db,'directChats',chatId);
  try{
    const existing=await getDoc(chatRef);
    if(existing.exists())return;
  }catch(error){
    if((error as {code?:string})?.code!=='permission-denied')throw error;
  }
  await setDoc(chatRef,{participants:[firstUid,secondUid].sort(),updatedAt:serverTimestamp(),lastMessage:null,lastSenderId:null},{merge:true});
}
const DIRECT_MESSAGE_RETENTION_MS=15*24*60*60*1000;
const directCleanup=new Map<string,Promise<void>>();
const directMessage=(d:QueryDocumentSnapshot<DocumentData>)=>{const data=d.data();return {id:d.id,body:data.body,authorId:data.senderId,authorName:data.senderName,createdAt:data.createdAt} as ChatMessage;};
const directCache=new Map<string,CachedChat>();
function startDirectCache(chatId:string){
  let cache=directCache.get(chatId);
  if(!cache){cache={listeners:new Set(),holds:0,lastUsedAt:Date.now()};directCache.set(chatId,cache);}
  cache.lastUsedAt=Date.now();
  if(!cache.unsubscribe){
    const messages=directMessages(chatId);
    cache.unsubscribe=onSnapshot(query(messages,orderBy('createdAt','desc'),limit(CHAT_PAGE_SIZE)),s=>{
      cache!.page=chatPage(s,directMessage);
      cache!.listeners.forEach(listener=>listener(cache!.page!));
    },error=>{cache!.unsubscribe=undefined;console.info('Chưa tải được tin nhắn riêng.',error);});
  }
  return cache;
}
export function subscribeDirectMessages(chatId:string,cb:ChatPageListener){return subscribeCached(startDirectCache(chatId),cb,directCache);}
export function prefetchDirectMessages(chatId:string){
  let active=true;
  let release=()=>{};
  const start=()=>{
    if(!active)return;
    const cache=startDirectCache(chatId);
    cache.holds+=1;
    release=()=>{cache.holds=Math.max(0,cache.holds-1);stopCacheWhenUnused(cache,directCache);};
  };
  void getDoc(doc(db,'directChats',chatId)).then(snapshot=>{if(snapshot.exists())start();}).catch(()=>{});
  return()=>{active=false;release();};
}
export async function loadOlderDirectMessages(chatId:string,cursor:ChatCursor|undefined){
  if(!cursor)return {messages:[],cursor:undefined,hasMore:false} satisfies ChatPage;
  const older=await getDocs(query(directMessages(chatId),orderBy('createdAt','desc'),startAfter(cursor),limit(CHAT_PAGE_SIZE)));
  return chatPage(older,directMessage);
}
export async function deleteDirectMessages(chatId:string){
  const messages=directMessages(chatId);
  const batchSize=400;
  let deletedCount=0;
  while(true){
    const snapshot=await getDocs(query(messages,limit(batchSize)));
    if(snapshot.empty)break;
    const batch=writeBatch(db);
    snapshot.docs.forEach(message=>batch.delete(message.ref));
    await batch.commit();
    deletedCount+=snapshot.size;
    if(snapshot.size<batchSize)break;
  }
  await setDoc(doc(db,'directChats',chatId),{updatedAt:serverTimestamp(),lastMessage:null,lastSenderId:null},{merge:true});
  return deletedCount;
}
export function cleanupExpiredDirectMessages(chatId:string){
  const running=directCleanup.get(chatId);
  if(running)return running;
  const task=(async()=>{
    const cutoff=Timestamp.fromMillis(Date.now()-DIRECT_MESSAGE_RETENTION_MS);
    const messages=directMessages(chatId);
    const expired=query(messages,where('createdAt','<',cutoff),orderBy('createdAt'),limit(400));
    // The client SDK cannot run a query inside a transaction, so the expired
    // messages are read first and deleted in one batch. The preview is cleared
    // only when the chat really has no message left.
    const stale=await getDocs(expired);
    if(stale.empty)return;
    const batch=writeBatch(db);
    stale.docs.forEach(message=>batch.delete(message.ref));
    await batch.commit();
    const remaining=await getDocs(query(messages,orderBy('createdAt','desc'),limit(1)));
    if(remaining.empty)await setDoc(doc(db,'directChats',chatId),{updatedAt:serverTimestamp(),lastMessage:null,lastSenderId:null},{merge:true});
  })().finally(()=>directCleanup.delete(chatId));
  directCleanup.set(chatId,task);
  return task;
}
export async function sendDirectMessage(chatId:string,senderId:string,senderName:string,recipientId:string,body:string){
  const text=body.trim();
  const chatRef=doc(db,'directChats',chatId);
  const messageRef=doc(directMessages(chatId));
  const batch=writeBatch(db);
  batch.set(chatRef,{participants:[senderId,recipientId].sort(),updatedAt:serverTimestamp(),lastMessage:text,lastSenderId:senderId},{merge:true});
  batch.set(messageRef,{senderId,senderName,recipientId,body:text,createdAt:serverTimestamp()});
  await batch.commit();
  // Thông báo do Cloud Functions (notifyDirectMessage) gửi để mọi nền tảng đều nhận được.
}
