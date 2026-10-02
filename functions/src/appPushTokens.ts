import type { Firestore } from 'firebase-admin/firestore';
import { uniqueValidTokens } from './expoPush.js';

// Every registered device participates in the shared app, including users who
// have never had a legacy project membership document.
export async function tokensForApp(db: Firestore): Promise<string[]> {
  const tokens = await db.collectionGroup('pushTokens').get();
  return uniqueValidTokens(tokens.docs.map(doc => doc.get('token')).filter((token): token is string => typeof token === 'string'));
}
