import {getFirestore} from 'firebase-admin/firestore';

function chunks<T>(items: T[], size: number) {
  const result: T[][] = [];
  for (let offset = 0; offset < items.length; offset += size) result.push(items.slice(offset, offset + size));
  return result;
}

// Expo and FCM return permanent token errors per recipient. Remove those tokens
// so later pushes do not spend time retrying devices that can no longer receive.
export async function removeInvalidPushTokens(tokens: string[]) {
  const db = getFirestore();
  const unique = [...new Set(tokens.filter(Boolean))];
  for (const tokenBatch of chunks(unique, 30)) {
    const snapshot = await db.collectionGroup('pushTokens').where('token', 'in', tokenBatch).get();
    for (const documents of chunks(snapshot.docs, 400)) {
      const batch = db.batch();
      documents.forEach(document => batch.delete(document.ref));
      if (documents.length) await batch.commit();
    }
  }
}
