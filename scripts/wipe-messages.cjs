/* Backup + wipe all chat messages (project, event-thread, direct). */
const fs = require('fs');
const path = require('path');
const admin = require(path.join(__dirname, '..', 'functions', 'node_modules', 'firebase-admin'));

const keyPath = path.join(__dirname, '..', 'duyanh-36c5b-firebase-adminsdk-fbsvc-746abf045e.json');
const serviceAccount = require(keyPath);

admin.initializeApp({ credential: admin.credential.cert(serviceAccount), projectId: serviceAccount.project_id });
const db = admin.firestore();

const MODE = process.argv[2] === 'wipe' ? 'wipe' : 'count';
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const logPath = path.join(__dirname, '..', '_wipe-messages.log');
const log = msg => {
  const line = `${new Date().toISOString()} ${msg}`;
  fs.appendFileSync(logPath, line + '\n');
  console.log(line);
};

function uniqueBackupPath() {
  let candidate = path.join(__dirname, '..', `_backup_messages_${stamp}.jsonl`);
  let index = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(__dirname, '..', `_backup_messages_${stamp}_${index}.jsonl`);
    index += 1;
  }
  return candidate;
}

function encode(_key, value) {
  if (value && typeof value.toDate === 'function' && typeof value.seconds === 'number') {
    return { __type: 'timestamp', iso: value.toDate().toISOString(), seconds: value.seconds, nanoseconds: value.nanoseconds };
  }
  if (value && typeof value.path === 'string' && typeof value.id === 'string' && value.firestore) {
    return { __type: 'ref', path: value.path };
  }
  if (value && typeof value.latitude === 'number' && typeof value.longitude === 'number') {
    return { __type: 'geo', lat: value.latitude, lng: value.longitude };
  }
  return value;
}

async function collectTargets() {
  const targets = [];
  const projects = await db.collection('projects').listDocuments();
  for (const project of projects) {
    targets.push({ label: `projects/${project.id}/messages`, ref: project.collection('messages') });
    const events = await project.collection('events').listDocuments();
    for (const event of events) {
      targets.push({ label: `projects/${project.id}/events/${event.id}/comments`, ref: event.collection('comments') });
    }
  }
  const chats = await db.collection('directChats').listDocuments();
  for (const chat of chats) {
    targets.push({ label: `directChats/${chat.id}/messages`, ref: chat.collection('messages'), chatRef: chat });
  }
  return { targets, chats };
}

async function main() {
  const { targets, chats } = await collectTargets();

  if (MODE === 'count') {
    let total = 0;
    for (const target of targets) {
      const snap = await target.ref.count().get();
      const count = snap.data().count;
      total += count;
      if (count > 0) log(`${count}\t${target.label}`);
    }
    log(`TOTAL\t${total}\tcollections=${targets.length}\tdirectChats=${chats.length}`);
    return;
  }

  const backupPath = uniqueBackupPath();
  const out = fs.createWriteStream(backupPath, { flags: 'wx' });
  const write = line => new Promise((resolve, reject) => out.write(line, err => (err ? reject(err) : resolve())));
  let backedUp = 0;

  for (const target of targets) {
    let targetBackedUp = 0;
    let last = null;
    for (;;) {
      let pageQuery = target.ref.orderBy(admin.firestore.FieldPath.documentId()).limit(300);
      if (last) pageQuery = pageQuery.startAfter(last);
      const snap = await pageQuery.get();
      if (snap.empty) break;
      for (const doc of snap.docs) {
        await write(JSON.stringify({ path: doc.ref.path, data: doc.data() }) + '\n');
        backedUp += 1;
        targetBackedUp += 1;
      }
      last = snap.docs[snap.docs.length - 1];
      if (snap.size < 300) break;
    }
    if (targetBackedUp > 0) log(`backup\t${targetBackedUp}\t${target.label}`);
  }

  await new Promise((resolve, reject) => out.end(err => (err ? reject(err) : resolve())));
  log(`backup_done=${backedUp}\tfile=${backupPath}`);

  let deleted = 0;
  const failures = [];
  for (const target of targets) {
    const snap = await target.ref.get();
    if (snap.empty) continue;
    for (const doc of snap.docs) {
      try {
        await doc.ref.delete();
        deleted += 1;
      } catch (err) {
        failures.push(`${doc.ref.path}: ${err.message}`);
      }
    }
    log(`deleted\t${target.label}`);
  }
  log(`deleted_total=${deleted}`);
  if (failures.length) log(`failures=${JSON.stringify(failures.slice(0, 10))}`);

  let chatsReset = 0;
  for (const chat of chats) {
    const snap = await chat.get();
    const data = snap.data() || {};
    if (data.lastMessage !== undefined || data.lastSenderId !== undefined) {
      await chat.set({ lastMessage: null, lastSenderId: null }, { merge: true });
      chatsReset += 1;
    }
  }

  log(`messages_backed_up=${backedUp}`);
  log(`messages_deleted=${deleted}`);
  log(`directChats_reset=${chatsReset}`);

  let remaining = 0;
  for (const target of targets) remaining += (await target.ref.count().get()).data().count;
  log(`remaining=${remaining}`);
}

main()
  .then(() => process.exit(0))
  .catch(err => {
    console.error(err);
    process.exit(1);
  });
