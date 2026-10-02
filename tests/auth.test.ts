import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from 'firebase/auth';

import {
  normalizeDisplayName,
  accountAuthEmail,
  normalizeAccount,
  profileError,
  saveDisplayName,
  signInAccount,
} from '../src/services/auth';

const mocks = vi.hoisted(() => ({
  auth: { currentUser: null as User | null },
  authPersistenceReady: Promise.resolve() as Promise<void>,
  db: {},
  signInWithEmailAndPassword: vi.fn(),
  updateProfile: vi.fn(),
  signOut: vi.fn(),
  doc: vi.fn(),
  setDoc: vi.fn(),
  serverTimestamp: vi.fn(),
}));

vi.mock('../src/lib/firebase', () => ({
  auth: mocks.auth,
  db: mocks.db,
  get authPersistenceReady() {
    return mocks.authPersistenceReady;
  },
}));

vi.mock('firebase/auth', () => ({
  signInWithEmailAndPassword: mocks.signInWithEmailAndPassword,
  signOut: mocks.signOut,
  updateProfile: mocks.updateProfile,
}));

vi.mock('firebase/firestore', () => ({
  doc: mocks.doc,
  setDoc: mocks.setDoc,
  serverTimestamp: mocks.serverTimestamp,
}));

function user(uid = 'user-id', displayName: string | null = null, isAnonymous = false) {
  return { uid, displayName, isAnonymous } as User;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.currentUser = null;
  mocks.authPersistenceReady = Promise.resolve();
  mocks.doc.mockImplementation((_db: unknown, collection: string, uid: string) => `${collection}/${uid}`);
  mocks.setDoc.mockResolvedValue(undefined);
  mocks.serverTimestamp.mockReturnValue('server-time');
  mocks.updateProfile.mockImplementation(async (currentUser: User, changes: Partial<User>) => {
    Object.assign(currentUser, changes);
  });
});

describe('email/password identity', () => {
  it('normalizes display names and account names', () => {
    expect(normalizeDisplayName('  Minh   Anh  ')).toBe('Minh Anh');
    expect(normalizeAccount(' MINH.ANH ')).toBe('minh.anh');
    expect(accountAuthEmail('minh.anh')).toBe('minh.anh@hen-ca.local');
  });

  it('signs in using a normalized account name', async () => {
    const currentUser = user();
    mocks.signInWithEmailAndPassword.mockResolvedValue({ user: currentUser });

    await expect(signInAccount(' MINH.ANH ', '123456')).resolves.toBe(currentUser);
    expect(mocks.signInWithEmailAndPassword).toHaveBeenCalledWith(
      mocks.auth,
      'minh.anh@hen-ca.local',
      '123456',
    );
  });

  it('updates the display name for a signed-in password account', async () => {
    const currentUser = user('member-id', 'Tên cũ');
    mocks.auth.currentUser = currentUser;

    await expect(saveDisplayName(' Tên   mới ')).resolves.toBe(currentUser);
    expect(mocks.updateProfile).toHaveBeenCalledWith(currentUser, { displayName: 'Tên mới' });
    expect(mocks.setDoc).toHaveBeenCalledWith(
      'users/member-id',
      { displayName: 'Tên mới', updatedAt: 'server-time' },
      { merge: true },
    );
  });

  it('does not allow an anonymous session to change a profile', async () => {
    mocks.auth.currentUser = user('anonymous-id', null, true);

    await expect(saveDisplayName('Tên mới')).rejects.toThrow('Hãy đăng nhập bằng tài khoản để đổi tên.');
    expect(mocks.updateProfile).not.toHaveBeenCalled();
  });
});

describe('profile errors', () => {
  it('explains common Firebase Auth errors in Vietnamese', () => {
    expect(profileError({ code: 'auth/email-already-in-use' })).toContain('Tài khoản này');
    expect(profileError({ code: 'auth/invalid-credential' })).toContain('Tài khoản hoặc mật khẩu');
    expect(profileError({ code: 'auth/operation-not-allowed' })).toContain('Email/Password');
    expect(profileError({ code: 'auth/network-request-failed' })).toContain('Kiểm tra mạng');
  });
});
