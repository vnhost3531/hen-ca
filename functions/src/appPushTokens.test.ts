import { describe, expect, it, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import { tokensForApp } from './appPushTokens.js';

describe('app-wide push recipients', () => {
  it('loads devices without project membership and deduplicates valid tokens', async () => {
    const a='ExpoPushToken[aaaaaaaaaaaaaaaaaaaaaa]', b='ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]';
    const collectionGroup=vi.fn(() => ({get: async () => ({docs:[a,b,a,'invalid',null,42].map(token => ({get: () => token}))})}));
    const db={collectionGroup} as unknown as Firestore;
    expect(await tokensForApp(db)).toEqual([a,b]);
    expect(collectionGroup).toHaveBeenCalledExactlyOnceWith('pushTokens');
  });
  it('handles an app with no registered devices', async () => {
    const db={collectionGroup: () => ({get: async () => ({docs:[]})})} as unknown as Firestore;
    expect(await tokensForApp(db)).toEqual([]);
  });
});
