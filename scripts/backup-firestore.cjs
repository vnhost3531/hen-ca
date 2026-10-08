/* Local, typed Firestore backup. No cloud storage or scheduled service required. */
const fs=require('node:fs');
const path=require('node:path');
const admin=require('../functions/node_modules/firebase-admin');
const ROOT=path.resolve(__dirname,'..');
const PROJECT='duyanh-36c5b';
const SCOPE=/^(projects\/[^/]+(?:\/(?:payroll|events)\/[^/]+(?:\/comments\/[^/]+)?)?|users\/[^/]+(?:\/eventTrash\/[^/]+)?)$/;

function encode(value){
  if(value instanceof admin.firestore.Timestamp)return {type:'timestamp',seconds:value.seconds,nanoseconds:value.nanoseconds};
  if(value instanceof admin.firestore.GeoPoint)return {type:'geopoint',latitude:value.latitude,longitude:value.longitude};
  if(value instanceof admin.firestore.DocumentReference)return {type:'reference',path:value.path};
  if(Buffer.isBuffer(value)||value instanceof Uint8Array)return {type:'bytes',value:Buffer.from(value).toString('base64')};
  if(Array.isArray(value))return {type:'array',value:value.map(encode)};
  if(value&&typeof value==='object')return {type:'map',value:Object.fromEntries(Object.entries(value).map(([key,item])=>[key,encode(item)]))};
  if(typeof value==='number'&&!Number.isFinite(value))return {type:'number',value:String(value)};
  return value;
}
function decode(value,db){
  if(value===null||typeof value!=='object')return value;
  switch(value.type){
    case 'timestamp':return new admin.firestore.Timestamp(value.seconds,value.nanoseconds);
    case 'geopoint':return new admin.firestore.GeoPoint(value.latitude,value.longitude);
    case 'reference':return db.doc(value.path);
    case 'bytes':return Buffer.from(value.value,'base64');
    case 'array':return value.value.map(item=>decode(item,db));
    case 'map':return Object.fromEntries(Object.entries(value.value).map(([key,item])=>[key,decode(item,db)]));
    case 'number':return Number(value.value);
    default:throw new Error('Unsupported backup value type.');
  }
}
function connect(){
  const explicit=process.env.GOOGLE_APPLICATION_CREDENTIALS;
  const local=fs.readdirSync(ROOT).filter(name=>name.includes('firebase-adminsdk')&&name.endsWith('.json'));
  const validExplicit=explicit&&fs.existsSync(explicit)?explicit:undefined;
  if(explicit&&!validExplicit)console.warn('Credential path in GOOGLE_APPLICATION_CREDENTIALS is missing; trying the local key.');
  const key=validExplicit||(local.length===1?path.join(ROOT,local[0]):undefined);
  const credential=key?admin.credential.cert(JSON.parse(fs.readFileSync(key,'utf8'))):admin.credential.applicationDefault();
  admin.initializeApp({credential,projectId:PROJECT});
  return admin.firestore();
}
async function backup(db){
  const documents=[];
  const add=snapshot=>{if(snapshot.exists)documents.push({path:snapshot.ref.path,data:encode(snapshot.data())});};
  async function collection(ref,visit){
    let last;
    for(;;){
      let query=ref.orderBy(admin.firestore.FieldPath.documentId()).limit(200);
      if(last)query=query.startAfter(last);
      const page=await query.get();
      for(const snapshot of page.docs){add(snapshot);if(visit)await visit(snapshot.ref);}
      if(page.size<200)break;
      last=page.docs[page.size-1];
    }
  }
  // listDocuments includes missing parent documents such as projects/_common.
  const projects=await db.collection('projects').listDocuments();
  for(const ref of projects){
    add(await ref.get());
    await collection(ref.collection('events'),event=>collection(event.collection('comments')));
    await collection(ref.collection('payroll'));
  }
  const users=await db.collection('users').listDocuments();
  for(const ref of users){add(await ref.get());await collection(ref.collection('eventTrash'));}
  const startedAt=new Date().toISOString();
  const dir=path.join(ROOT,'backups');fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,`firestore-${startedAt.replace(/[:.]/g,'-')}.json`);
  const content={format:'hen-ca-firestore-v1',projectId:PROJECT,createdAt:startedAt,scope:['projects','events','comments','payroll','user-profiles','eventTrash'],documents};
  fs.writeFileSync(`${file}.partial`,JSON.stringify(content,null,2),{flag:'wx',mode:0o600});
  fs.renameSync(`${file}.partial`,file);
  const counts={};for(const item of documents){const key=item.path.split('/').filter((_,i)=>i%2===0).join('/');counts[key]=(counts[key]||0)+1;}
  console.log(JSON.stringify({file,documents:documents.length,counts,bytes:fs.statSync(file).size},null,2));
}
async function restore(db,file,apply){
  if(!file)throw new Error('Usage: node scripts/backup-firestore.cjs restore <file.json> [--apply]');
  const backup=JSON.parse(fs.readFileSync(path.resolve(file),'utf8'));
  if(backup.format!=='hen-ca-firestore-v1'||backup.projectId!==PROJECT||!Array.isArray(backup.documents))throw new Error('Invalid backup format or Firebase project.');
  const seen=new Set();
  const entries=backup.documents.map(item=>{
    if(typeof item.path!=='string'||!SCOPE.test(item.path)||seen.has(item.path))throw new Error('Invalid or duplicate document path.');
    seen.add(item.path);
    if(item.data?.type!=='map')throw new Error('Invalid document data.');
    return {ref:db.doc(item.path),data:decode(item.data,db)};
  });
  if(!apply){console.log(`DRY RUN: ${entries.length} documents validated. No Firestore reads or writes. Use --apply to restore MISSING documents only.`);return;}
  let created=0,skipped=0;
  for(const entry of entries){
    try{await entry.ref.create(entry.data);created++;}
    catch(error){if(error.code===6||error.code==='already-exists')skipped++;else throw error;}
  }
  console.log(JSON.stringify({created,skippedExisting:skipped}));
}
async function main(){
  const mode=process.argv[2]||'backup';
  if(!['backup','restore'].includes(mode))throw new Error('Mode must be backup or restore.');
  const db=connect();
  try{if(mode==='backup')await backup(db);else await restore(db,process.argv[3],process.argv.includes('--apply'));}
  finally{await db.terminate();await admin.app().delete();}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
