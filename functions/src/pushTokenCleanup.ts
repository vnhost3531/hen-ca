import {getFirestore, Timestamp, type QueryDocumentSnapshot} from 'firebase-admin/firestore';

const TOKEN_RETENTION_MS = 60 * 24 * 60 * 60 * 1000;
const PAGE_SIZE = 300;
const TRANSACTION_BATCH_SIZE = 40;

export async function pruneStalePushTokens(nowMillis = Date.now()) {
  const db = getFirestore();
  const cutoff = Timestamp.fromMillis(nowMillis - TOKEN_RETENTION_MS);
  let deleted = 0;

  while (true) {
    const page = await db.collectionGroup('pushTokens')
      .where('updatedAt', '<', cutoff)
      .limit(PAGE_SIZE)
      .get();
    if (page.empty) return deleted;

    for (let offset = 0; offset < page.docs.length; offset += TRANSACTION_BATCH_SIZE) {
      const documents: QueryDocumentSnapshot[] = page.docs.slice(offset, offset + TRANSACTION_BATCH_SIZE);
      const results = await Promise.all(documents.map(document => db.runTransaction(async transaction => {
        const latest = await transaction.get(document.ref);
        const updatedAt = latest.get('updatedAt');
        if (!latest.exists || !(updatedAt instanceof Timestamp) || updatedAt.toMillis() >= cutoff.toMillis()) return false;
        transaction.delete(document.ref);
        return true;
      })));
      deleted += results.filter(Boolean).length;
    }

    if (page.size < PAGE_SIZE) return deleted;
  }
}
