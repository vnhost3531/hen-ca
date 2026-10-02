import {AppState, Platform} from 'react-native';
import {onDisconnect,onValue,ref,serverTimestamp,set,update} from 'firebase/database';
import {rtdb} from '@/lib/firebase';

export type PresenceUser={uid:string;displayName:string;online:boolean;lastSeen?:number};

const WEB = Platform.OS === 'web';

// The web build uses the page visibility API: AppState reports 'active' only
// for focused desktop windows, which would leave background tabs marked away.
function isForeground() {
  if (!WEB) return AppState.currentState === 'active';
  if (typeof document === 'undefined') return true;
  return document.visibilityState === 'visible';
}

export function startPresence(uid:string,displayName:string){
  const userRef=ref(rtdb,`presence/${uid}`);
  let connected=false;
  let active=isForeground();
  let stopped=false;
  const offline=()=>update(userRef,{online:false,lastSeen:serverTimestamp()}).catch(()=>{});
  const sync=async()=>{
    if(stopped||!connected||!active)return;
    try{
      await onDisconnect(userRef).set({displayName,online:false,lastSeen:serverTimestamp()});
      if(!stopped&&active)await update(userRef,{displayName,online:true});
    }catch{}
  };
  const stopConnection=onValue(ref(rtdb,'.info/connected'),snapshot=>{connected=snapshot.val()===true;void sync();});
  if(WEB){
    const onVisibility=()=>{active=isForeground();if(active)void sync();else if(connected)void offline();};
    if(typeof document!=='undefined')document.addEventListener('visibilitychange',onVisibility);
    window.addEventListener('pagehide',onVisibility);
    window.addEventListener('pageshow',onVisibility);
    return()=>{stopped=true;stopConnection();if(typeof document!=='undefined')document.removeEventListener('visibilitychange',onVisibility);window.removeEventListener('pagehide',onVisibility);window.removeEventListener('pageshow',onVisibility);if(connected)void offline();};
  }
  const appState=AppState.addEventListener('change',state=>{active=state==='active';if(active)void sync();else if(connected)void offline();});
  return()=>{stopped=true;stopConnection();appState.remove();if(connected)void offline();};
}

export async function markPresenceOffline(uid:string){
  await update(ref(rtdb,`presence/${uid}`),{online:false,lastSeen:serverTimestamp()});
}

export function subscribePresence(callback:(users:PresenceUser[])=>void){
  return onValue(ref(rtdb,'presence'),snapshot=>{
    const values=snapshot.val() as Record<string,{displayName?:string;online?:boolean;lastSeen?:number}>|null;
    callback(Object.entries(values??{}).map(([uid,value])=>({uid,displayName:value.displayName||'Người dùng',online:value.online===true,lastSeen:typeof value.lastSeen==='number'?value.lastSeen:undefined})).sort((a,b)=>Number(b.online)-Number(a.online)||a.displayName.localeCompare(b.displayName)));
  });
}

export function subscribePresenceUser(uid:string,callback:(user:PresenceUser)=>void){
  return onValue(ref(rtdb,`presence/${uid}`),snapshot=>{
    const value=snapshot.val() as {displayName?:string;online?:boolean;lastSeen?:number}|null;
    callback({uid,displayName:value?.displayName||'Người dùng',online:value?.online===true,lastSeen:typeof value?.lastSeen==='number'?value.lastSeen:undefined});
  });
}
