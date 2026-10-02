import { describe, expect, it, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import { deleteProjectEvents } from './eventDeletion.js';
import { pushMessages } from './expoPush.js';

function fixture(count=1) {
  const rows = new Map<string, Record<string,unknown>>([
    ['projects/p', {ownerId:'owner'}],
    ['projects/p/members/owner', {}], ['projects/p/members/author', {}], ['projects/p/members/member', {}],
  ]);
  for(let i=0;i<count;i++) rows.set(`projects/p/events/e${i}`, {title:`Lịch ${i}`,createdBy:'author'});
  let nextId=0;
  const ref = (path:string): any => ({path,id:path.split('/').pop(),collection:(name:string)=>col(`${path}/${name}`)});
  const col = (path:string): any => ({doc:(id=`job${nextId++}`)=>ref(`${path}/${id}`),limit:(limit:number)=>({path,limit})});
  const snapshot = (path:string): any => {
    const value=rows.get(path);
    return {exists:!!value,ref:ref(path),id:path.split('/').pop(),get:(key:string)=>value?.[key]};
  };
  const tx = {
    get: vi.fn(async (target:any) => target.limit
      ? {docs:[...rows.keys()].filter(path=>path.startsWith(target.path+'/')&&!path.slice(target.path.length+1).includes('/')).slice(0,target.limit).map(snapshot)}
      : snapshot(target.path)),
    delete: vi.fn((target:any)=>rows.delete(target.path)),
    set: vi.fn((target:any,data:Record<string,unknown>)=>rows.set(target.path,data)),
  };
  const db = {doc:ref,collection:col,runTransaction:vi.fn(async callback=>callback(tx))} as unknown as Firestore;
  return {rows,db,tx,jobs:()=>[...rows.entries()].filter(([p])=>p.startsWith('eventDeletionJobs/')).map(([,v])=>v)};
}

describe('manual event deletion',()=>{
  it('requires login and rejects malformed paths',async()=>{
    const f=fixture();
    await expect(deleteProjectEvents(f.db,undefined,{projectId:'p',eventId:'e0'})).rejects.toMatchObject({code:'unauthenticated'});
    await expect(deleteProjectEvents(f.db,'owner',{projectId:'p/other',all:true})).rejects.toMatchObject({code:'invalid-argument'});
    expect(f.tx.delete).not.toHaveBeenCalled();
  });
  it('denies other app users deleting someone else’s event',async()=>{
    const f=fixture();
    for(const uid of ['outsider','member']) await expect(deleteProjectEvents(f.db,uid,{projectId:'p',eventId:'e0'})).rejects.toMatchObject({code:'permission-denied'});
    expect(f.tx.delete).not.toHaveBeenCalled();expect(f.jobs()).toHaveLength(0);
  });
  it.each(['author','owner'])('allows %s to delete one event and queues its notification',async uid=>{
    const f=fixture(2);
    f.rows.delete(`projects/p/members/${uid}`);
    expect(await deleteProjectEvents(f.db,uid,{projectId:'p',eventId:'e0'})).toEqual({deletedCount:1});
    expect(f.rows.has('projects/p/events/e0')).toBe(false);
    expect(f.rows.has('projects/p/events/e1')).toBe(true);
    expect(f.jobs()).toEqual([expect.objectContaining({projectId:'p',notify:true,events:[{id:'e0',title:'Lịch 0'}]})]);
  });
  it('rejects a missing project before creating jobs',async()=>{
    const f=fixture();
    f.rows.delete('projects/p');
    await expect(deleteProjectEvents(f.db,'author',{projectId:'p',eventId:'e0'})).rejects.toMatchObject({code:'not-found'});
    expect(f.tx.delete).not.toHaveBeenCalled();
    expect(f.jobs()).toHaveLength(0);
  });
  it('a retry for an already removed event sends no additional notification',async()=>{
    const f=fixture();
    await deleteProjectEvents(f.db,'author',{projectId:'p',eventId:'e0'});
    expect(await deleteProjectEvents(f.db,'author',{projectId:'p',eventId:'e0'})).toEqual({deletedCount:0});
    expect(f.jobs()).toHaveLength(1);
  });
  it('only the owner can delete all, including events of other creators',async()=>{
    const f=fixture(451);
    await expect(deleteProjectEvents(f.db,'author',{projectId:'p',all:true})).rejects.toMatchObject({code:'permission-denied'});
    expect(await deleteProjectEvents(f.db,'owner',{projectId:'p',all:true})).toEqual({deletedCount:451});
    expect([...f.rows.keys()].some(p=>p.startsWith('projects/p/events/'))).toBe(false);
    expect(f.jobs()).toHaveLength(3);
    expect(f.jobs().every(job=>job.notify===false)).toBe(true);
    expect(f.rows.has('projects/p/members/author')).toBe(true);
  });
  it('an empty project creates no notification jobs',async()=>{
    const f=fixture(0);
    expect(await deleteProjectEvents(f.db,'owner',{projectId:'p',all:true})).toEqual({deletedCount:0});
    expect(f.jobs()).toHaveLength(0);
  });
  it('builds custom-sound deletion pushes for every unique valid device',()=>{
    const a='ExpoPushToken[aaaaaaaaaaaaaaaaaaaaaa]', b='ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]';
    const messages=pushMessages([a,b,a,'invalid'],'Lịch hẹn đã bị xóa','Đã hủy',{kind:'event-deleted',projectId:'p',eventId:'e0'}, {sound:'custom_sound.wav',channelId:'hen-ca-deletion-v4'});
    expect(messages).toHaveLength(2);
    expect(messages.map(m=>m.to)).toEqual([a,b]);
    expect(messages.every(m=>m.sound==='custom_sound.wav'&&m.channelId==='hen-ca-deletion-v4'&&m.data?.kind==='event-deleted')).toBe(true);
  });
});
