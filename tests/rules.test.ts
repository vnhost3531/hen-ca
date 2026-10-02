import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { deleteProjectEvents } from '../functions/src/eventDeletion';
import { assertFails, assertSucceeds, initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, collectionGroup, doc, getDoc, getDocs, query, where, setDoc, Timestamp, updateDoc, deleteDoc } from 'firebase/firestore';

let env: RulesTestEnvironment;
const requireFunctions = createRequire(resolve('functions/package.json'));
const {initializeApp: initializeAdminApp, deleteApp: deleteAdminApp} = requireFunctions('firebase-admin/app');
const {getFirestore: getAdminFirestore} = requireFunctions('firebase-admin/firestore');
let adminApp: ReturnType<typeof initializeAdminApp>;
const project = (ownerId='owner') => ({name:'Nhóm hát',ownerId,ownerName:'Chủ dự án',memberIds:[ownerId],createdAt:Timestamp.now()});
const event = (createdBy='owner') => ({title:'Tập hát',startsAt:Timestamp.fromMillis(Date.now()+3600000),description:'Tập bài mới',type:'solo',createdBy,createdAt:Timestamp.now(),reminderSentAt:null,status:'scheduled'});
const anonymous = (uid: string) => env.authenticatedContext(uid, {firebase: {sign_in_provider: 'anonymous'}}).firestore();

beforeAll(async()=>{env=await initializeTestEnvironment({projectId:'hen-ca-rules-test',firestore:{host:'127.0.0.1',port:8080,rules:readFileSync('firestore.rules','utf8')}})});
afterEach(async()=>env.clearFirestore());
afterAll(async()=>{await env?.cleanup();if(adminApp)await deleteAdminApp(adminApp);});

async function seed(){await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();await setDoc(doc(db,'projects/p1'),project());await setDoc(doc(db,'projects/p1/members/owner'),{role:'owner'});await setDoc(doc(db,'projects/p1/events/e1'),event());});}

describe('Firestore rules',()=>{
  it('commits deletion and exactly one notification job together under the emulator',async()=>{
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('This test must only run against the emulator');
    await seed();
    adminApp ??= initializeAdminApp({projectId:'hen-ca-rules-test'},'deletion-tests');
    const admin=getAdminFirestore(adminApp);
    await expect(deleteProjectEvents(admin,'stranger',{projectId:'p1',eventId:'e1'})).rejects.toMatchObject({code:'permission-denied'});
    expect(await deleteProjectEvents(admin,'owner',{projectId:'p1',eventId:'e1'})).toEqual({deletedCount:1});
    expect(await deleteProjectEvents(admin,'owner',{projectId:'p1',eventId:'e1'})).toEqual({deletedCount:0});
    const jobs=await admin.collection('eventDeletionJobs').get();
    expect(jobs.size).toBe(1);
    expect(jobs.docs[0].data()).toMatchObject({notify:true,events:[{id:'e1',title:'Tập hát'}]});
    expect((await admin.doc('projects/p1/events/e1').get()).exists).toBe(false);
  });
  it('bulk deletion crosses batch boundaries without deleting project data',async()=>{
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('This test must only run against the emulator');
    await seed();
    adminApp ??= initializeAdminApp({projectId:'hen-ca-rules-test'},'deletion-tests');
    const admin=getAdminFirestore(adminApp);
    const batch=admin.batch();
    for(let i=0;i<205;i++)batch.set(admin.doc(`projects/p1/events/b${i}`),{title:`Event ${i}`,createdBy:'other'});
    await batch.commit();
    expect(await deleteProjectEvents(admin,'owner',{projectId:'p1',all:true})).toEqual({deletedCount:206});
    expect((await admin.collection('projects/p1/events').get()).size).toBe(0);
    expect((await admin.doc('projects/p1').get()).exists).toBe(true);
    expect((await admin.doc('projects/p1/members/owner').get()).exists).toBe(true);
  },20000);
  it('allows only the project owner to delete events and blocks outsiders and forged jobs',async()=>{
    await seed();
    const stranger=env.authenticatedContext('stranger').firestore();
    await assertFails(deleteDoc(doc(stranger,'projects/p1/events/e1')));
    await assertFails(setDoc(doc(stranger,'eventDeletionJobs/fake'),{projectId:'p1',notify:true}));
    await assertSucceeds(deleteDoc(doc(env.authenticatedContext('owner').firestore(),'projects/p1/events/e1')));
  });
  it('blocks comments added to an already deleted event',async()=>{
    await seed();
    await env.withSecurityRulesDisabled(async c=>deleteDoc(doc(c.firestore(),'projects/p1/events/e1')));
    await assertFails(setDoc(doc(env.authenticatedContext('owner').firestore(),'projects/p1/events/e1/comments/new'),{body:'Late comment',authorId:'owner'}));
  });
  it('allows an owner to create a project and owner membership',async()=>{const db=env.authenticatedContext('owner').firestore();await assertSucceeds(setDoc(doc(db,'projects/p1'),project()));await assertSucceeds(setDoc(doc(db,'projects/p1/members/owner'),{role:'owner'}))});
  it('lets an anonymous profile list every legacy and new project without membership',async()=>{
    await seed();
    const db=anonymous('new-person');
    await assertSucceeds(setDoc(doc(db,'projects/p2'),{name:'Dự án chung',ownerId:'new-person',ownerName:'Người mới',createdAt:Timestamp.now()}));
    const projects=await assertSucceeds(getDocs(collection(db,'projects')));
    expect(projects.size).toBe(2);
    await assertSucceeds(getDoc(doc(db,'projects/p1')));
    await assertSucceeds(getDocs(collection(db,'projects/p1/events')));
    await assertSucceeds(getDoc(doc(db,'projects/p1/events/e1')));
    await assertSucceeds(getDoc(doc(anonymous('another-person'),'projects/p2')));
  });
  it('still requires an app identity before accessing shared content',async()=>{
    await seed();
    const db=env.unauthenticatedContext().firestore();
    for(const path of ['projects/p1','projects/p1/events/e1','projects/p1/messages/m1','projects/p1/events/e1/comments/c1']) {
      await assertFails(getDoc(doc(db,path)));
    }
    await assertFails(getDocs(collection(db,'projects')));
    await assertFails(setDoc(doc(db,'projects/p2'),project()));
    await assertFails(setDoc(doc(db,'projects/p1/events/invalid'),event()));
  });
  it('allows every signed-in user to chat and comment, but only the owner to create events',async()=>{
    await seed();
    const db=anonymous('new-person');
    await assertFails(setDoc(doc(db,'projects/p1/events/mine'),event('new-person')));
    await assertSucceeds(setDoc(doc(db,'projects/p1/messages/m1'),{authorId:'new-person',authorName:'Tên mới',body:'Xin chào'}));
    await assertSucceeds(setDoc(doc(db,'projects/p1/events/e1/comments/c1'),{authorId:'new-person',authorName:'Tên mới',body:'Hỏi lịch'}));
    const other=anonymous('another-person');
    await assertSucceeds(getDocs(collection(other,'projects/p1/messages')));
    await assertSucceeds(getDocs(collection(other,'projects/p1/events/e1/comments')));
    await assertFails(setDoc(doc(db,'projects/missing/events/e1'),event('new-person')));
    await assertFails(setDoc(doc(db,'projects/missing/messages/m1'),{authorId:'new-person',body:'Orphan'}));
    await assertFails(setDoc(doc(db,'projects/p1/events/missing/comments/c1'),{authorId:'new-person',body:'Orphan'}));
  });
  it('keeps project ownership and event authorship protected for anonymous profiles',async()=>{
    await seed();
    const db=anonymous('new-person');
    await assertFails(setDoc(doc(db,'projects/forged'),{name:'Fake',ownerId:'owner'}));
    await assertFails(updateDoc(doc(db,'projects/p1'),{name:'Renamed by someone else'}));
    await assertFails(updateDoc(doc(db,'projects/p1'),{ownerId:'new-person'}));
    await assertFails(deleteDoc(doc(db,'projects/p1')));
    await assertFails(setDoc(doc(db,'projects/p1/events/forged'),event('owner')));
    await assertFails(setDoc(doc(db,'projects/p1/events/mine'),event('new-person')));
    await assertFails(updateDoc(doc(db,'projects/p1/events/mine'),{createdBy:'owner'}));
    await assertFails(deleteDoc(doc(db,'projects/p1/events/e1')));
    const owner=anonymous('owner');
    await assertSucceeds(updateDoc(doc(owner,'projects/p1'),{name:'Tên dự án mới'}));
    await assertFails(updateDoc(doc(owner,'projects/p1'),{ownerId:'new-person'}));
    await assertFails(updateDoc(doc(owner,'projects/p1'),{memberIds:['owner','new-person']}));
  });
  it('denies direct membership forgery',async()=>{await seed();const db=env.authenticatedContext('stranger').firestore();await assertFails(setDoc(doc(db,'projects/p1/members/stranger'),{role:'member'}))});
  it('validates event creation and blocks every client update',async()=>{await seed();const db=env.authenticatedContext('owner').firestore();await assertSucceeds(setDoc(doc(db,'projects/p1/events/good'),event()));await assertSucceeds(setDoc(doc(db,'projects/p1/events/legacy'),{...event(),durationMinutes:60,groupNotes:'4 người'}));await assertSucceeds(setDoc(doc(db,'projects/p1/events/group-draft'),{...event(),type:'group',description:''}));await assertFails(setDoc(doc(db,'projects/p1/events/long'),{...event(),description:'x'.repeat(101)}));await assertFails(setDoc(doc(db,'projects/p1/events/bad-duration'),{...event(),durationMinutes:-1}));await assertFails(setDoc(doc(db,'projects/p1/events/bad-type'),{...event(),type:'invalid'}));await assertFails(setDoc(doc(db,'projects/p1/events/premarked'),{...event(),reminderSentAt:Timestamp.now()}));const missing=event();delete (missing as Partial<typeof missing>).reminderSentAt;await assertFails(setDoc(doc(db,'projects/p1/events/missing-reminder'),missing));await assertFails(updateDoc(doc(db,'projects/p1/events/e1'),{reminderSentAt:Timestamp.now()}));await assertFails(updateDoc(doc(db,'projects/p1/events/e1'),{description:'x'.repeat(101)}))});
  it('allows completing with a changed recording form and an optional group note',async()=>{
    await seed();
    const db=env.authenticatedContext('owner').firestore();
    await assertSucceeds(updateDoc(doc(db,'projects/p1/events/e1'),{status:'recording',recordingStartedAt:Timestamp.now(),recordingBy:'Sơn'}));
    await assertSucceeds(updateDoc(doc(db,'projects/p1/events/e1'),{status:'completed',type:'duet',description:'Tập bài mới',completedAmount:50,completedSongCount:2,completionNotes:'',completedAt:Timestamp.now()}));
    await env.withSecurityRulesDisabled(async c=>{
      await setDoc(doc(c.firestore(),'projects/p1/events/g1'),{...event(),type:'group',description:'',status:'recording',recordingBy:'Sơn',recordingStartedAt:Timestamp.now()});
    });
    await assertSucceeds(updateDoc(doc(db,'projects/p1/events/g1'),{status:'completed',type:'group',description:'',completedAmount:50,completedSongCount:1,completionNotes:'',completedAt:Timestamp.now()}));
    await env.withSecurityRulesDisabled(async c=>{
      await setDoc(doc(c.firestore(),'projects/p1/events/g2'),{...event(),type:'group',description:'',status:'recording',recordingBy:'Sơn',recordingStartedAt:Timestamp.now()});
    });
    await assertSucceeds(updateDoc(doc(db,'projects/p1/events/g2'),{status:'completed',type:'group',description:'4 người',completedAmount:50,completedSongCount:1,completionNotes:'',completedAt:Timestamp.now()}));
  });
  it('denies forged chat and comment authors',async()=>{await seed();const db=env.authenticatedContext('owner').firestore();await assertFails(setDoc(doc(db,'projects/p1/messages/m1'),{body:'Xin chào',authorId:'stranger'}));await assertFails(setDoc(doc(db,'projects/p1/events/e1/comments/c1'),{body:'Hỏi lịch',authorId:'stranger'}))});
  it('keeps legacy emails, profiles and memberships private and retires invitations',async()=>{
    await seed();
    await env.withSecurityRulesDisabled(async c=>{
      await setDoc(doc(c.firestore(),'users/owner'),{displayName:'Owner',email:'private@example.com'});
      await setDoc(doc(c.firestore(),'projectInvites/i1'),{projectId:'p1',emailNormalized:'private@example.com',status:'pending'});
    });
    const db=anonymous('new-person');
    await assertFails(getDoc(doc(db,'users/owner')));
    await assertFails(getDocs(collection(db,'users')));
    await assertFails(updateDoc(doc(db,'users/owner'),{displayName:'Forged name'}));
    await assertFails(getDoc(doc(db,'projects/p1/members/owner')));
    await assertFails(getDoc(doc(db,'projectInvites/i1')));
    await assertFails(setDoc(doc(anonymous('owner'),'projectInvites/new'),{projectId:'p1',invitedBy:'owner',status:'pending'}));
    await assertSucceeds(setDoc(doc(db,'users/new-person'),{displayName:'Tên ban đầu'}));
    await assertSucceeds(updateDoc(doc(db,'users/new-person'),{displayName:'Tên mới'}));
    expect((await assertSucceeds(getDoc(doc(db,'users/new-person')))).get('displayName')).toBe('Tên mới');
    await assertSucceeds(getDoc(doc(anonymous('owner'),'users/owner')));
  });
  it('supports app-wide notification token queries but only own device writes',async()=>{
    const owner=anonymous('owner');
    const other=anonymous('other');
    await assertSucceeds(setDoc(doc(owner,'users/owner/pushTokens/phone'),{token:'ExpoPushToken[owner]'}));
    await assertSucceeds(setDoc(doc(other,'users/other/pushTokens/phone'),{token:'ExpoPushToken[other]'}));
    const tokens=await assertSucceeds(getDocs(collectionGroup(other,'pushTokens')));
    expect(tokens.size).toBe(2);
    await assertFails(setDoc(doc(other,'users/owner/pushTokens/fake'),{token:'Fake'}));
    await assertFails(deleteDoc(doc(other,'users/owner/pushTokens/phone')));
    await assertFails(getDocs(collectionGroup(env.unauthenticatedContext().firestore(),'pushTokens')));
    await assertSucceeds(deleteDoc(doc(other,'users/other/pushTokens/phone')));
  });
  it('keeps private direct chats visible and writable only to their two participants',async()=>{
    const owner=anonymous('owner');
    const other=anonymous('other');
    const outsider=anonymous('outsider');
    const chat=doc(owner,'directChats/other:owner');
    await assertSucceeds(setDoc(chat,{participants:['other','owner'],updatedAt:Timestamp.now(),lastMessage:'Chào',lastSenderId:'owner'}));
    await assertSucceeds(setDoc(doc(owner,'directChats/other:owner/messages/m1'),{senderId:'owner',senderName:'Owner',recipientId:'other',body:'Chào',createdAt:Timestamp.now()}));
    await assertSucceeds(getDoc(doc(other,'directChats/other:owner')));
    await assertSucceeds(getDocs(query(collection(other,'directChats'),where('participants','array-contains','other'))));
    await assertFails(getDocs(query(collection(outsider,'directChats'),where('participants','array-contains','other'))));
    await assertSucceeds(getDocs(collection(other,'directChats/other:owner/messages')));
    await assertFails(getDoc(doc(outsider,'directChats/other:owner')));
    await assertFails(getDocs(collection(outsider,'directChats/other:owner/messages')));
    await assertFails(setDoc(doc(outsider,'directChats/other:owner/messages/forged'),{senderId:'outsider',senderName:'Outsider',recipientId:'owner',body:'Xem trộm',createdAt:Timestamp.now()}));
  });
});
