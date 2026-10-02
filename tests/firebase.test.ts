import {beforeEach, describe, expect, it, vi} from 'vitest';

const mocks = vi.hoisted(() => ({
  app: {name: '[DEFAULT]'},
  auth: {name: 'persistent-auth'},
  storage: {getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn()},
  platform: {OS: 'android'},
  browserLocalPersistence: {type: 'LOCAL'},
  nativePersistence: {type: 'LOCAL', storage: 'AsyncStorage'},
  getApps: vi.fn(),
  initializeApp: vi.fn(),
  initializeAuth: vi.fn(),
  setPersistence: vi.fn(),
  getAuth: vi.fn(),
  getReactNativePersistence: vi.fn(),
  getFirestore: vi.fn(),
  getFunctions: vi.fn(),
}));

vi.mock('firebase/app', () => ({getApps: mocks.getApps, initializeApp: mocks.initializeApp}));
vi.mock('firebase/auth', () => ({
  initializeAuth: mocks.initializeAuth,
  setPersistence: mocks.setPersistence,
  getAuth: mocks.getAuth,
  getReactNativePersistence: mocks.getReactNativePersistence,
  browserLocalPersistence: mocks.browserLocalPersistence,
}));
vi.mock('@react-native-async-storage/async-storage', () => ({default: mocks.storage}));
vi.mock('react-native', () => ({Platform: mocks.platform}));
vi.mock('firebase/firestore', () => ({getFirestore: mocks.getFirestore}));
vi.mock('firebase/functions', () => ({getFunctions: mocks.getFunctions}));

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  mocks.platform.OS = 'android';
  mocks.getApps.mockReturnValue([]);
  mocks.initializeApp.mockReturnValue(mocks.app);
  mocks.initializeAuth.mockReturnValue(mocks.auth);
  mocks.setPersistence.mockResolvedValue(undefined);
  mocks.getAuth.mockReturnValue(mocks.auth);
  mocks.getReactNativePersistence.mockReturnValue(mocks.nativePersistence);
});

describe('persistent Firebase initialization', () => {
  it.each(['android', 'ios'])('uses device-backed AsyncStorage persistence on %s', async platform => {
    mocks.platform.OS = platform;
    const {auth, firebaseApp, authPersistenceReady} = await import('../src/lib/firebase');
    expect(auth).toBe(mocks.auth);
    expect(firebaseApp).toBe(mocks.app);
    expect(mocks.getReactNativePersistence).toHaveBeenCalledExactlyOnceWith(mocks.storage);
    expect(mocks.initializeAuth).toHaveBeenCalledExactlyOnceWith(mocks.app, {persistence: mocks.nativePersistence});
    expect(mocks.getAuth).not.toHaveBeenCalled();
    expect(mocks.setPersistence).not.toHaveBeenCalled();
    await expect(authPersistenceReady).resolves.toBeUndefined();
  });

  it('uses local browser persistence without calling the native storage helper on web', async () => {
    mocks.platform.OS = 'web';
    await import('../src/lib/firebase');
    expect(mocks.initializeAuth).toHaveBeenCalledWith(mocks.app, {persistence: mocks.browserLocalPersistence});
    expect(mocks.getReactNativePersistence).not.toHaveBeenCalled();
  });

  it('upgrades an already initialized Auth instance to persistent storage during Fast Refresh', async () => {
    mocks.getApps.mockReturnValue([mocks.app]);
    mocks.initializeAuth.mockImplementation(() => {throw {code: 'auth/already-initialized'};});
    const {auth, authPersistenceReady} = await import('../src/lib/firebase');
    expect(auth).toBe(mocks.auth);
    expect(mocks.initializeApp).not.toHaveBeenCalled();
    expect(mocks.getAuth).toHaveBeenCalledExactlyOnceWith(mocks.app);
    expect(mocks.setPersistence).toHaveBeenCalledExactlyOnceWith(mocks.auth, mocks.nativePersistence);
    await expect(authPersistenceReady).resolves.toBeUndefined();
  });

  it('exposes storage migration failure to the form instead of silently claiming persistence', async () => {
    const error = new Error('Cannot write persistent storage');
    mocks.initializeAuth.mockImplementation(() => {throw {code: 'auth/already-initialized'};});
    mocks.setPersistence.mockRejectedValue(error);
    const {auth, authPersistenceReady} = await import('../src/lib/firebase');
    expect(auth).toBe(mocks.auth);
    await expect(authPersistenceReady).rejects.toBe(error);
  });

  it('does not silently fall back to non-persistent auth if initialization fails for another reason', async () => {
    const error = new Error('storage configuration failed');
    mocks.initializeAuth.mockImplementation(() => {throw error;});
    await expect(import('../src/lib/firebase')).rejects.toBe(error);
    expect(mocks.getAuth).not.toHaveBeenCalled();
  });
});
