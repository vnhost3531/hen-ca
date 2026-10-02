import React, {createContext, useCallback, useContext, useEffect, useState} from 'react';
import {onAuthStateChanged, User} from 'firebase/auth';
import {auth, authPersistenceReady} from '@/lib/firebase';
import {saveDisplayName, signInAccount, signInWithoutPassword, signOutAccount} from '@/services/auth';
import {markPresenceOffline, startPresence} from '@/services/presence';

type AuthValue = {
  user: User | null;
  displayName: string;
  loading: boolean;
  persistenceError: string;
  saveName: (name: string) => Promise<void>;
  selectAccount: (account: string, name: string) => Promise<void>;
  signIn: (account: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const C = createContext<AuthValue>({
  user: null,
  displayName: '',
  loading: true,
  persistenceError: '',
  saveName: async () => {},
  selectAccount: async () => {},
  signIn: async () => {},
  signOut: async () => {},
});

export function AuthProvider({children}: {children: React.ReactNode}) {
  const [user, setUser] = useState<User | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(true);
  const [persistenceError, setPersistenceError] = useState('');

  useEffect(() => {
    let active = true;
    let stop: (() => void) | undefined;
    authPersistenceReady.then(() => {
      if (!active) return;
      stop = onAuthStateChanged(auth, current => {
        setUser(current);
        setDisplayName(current?.displayName ?? '');
        setLoading(false);
      });
    }).catch(() => {
      if (active) {
        setPersistenceError('Chưa lưu được phiên đăng nhập trên điện thoại.');
        setLoading(false);
      }
    });
    return () => {
      active = false;
      stop?.();
    };
  }, []);

  const userId = user?.uid;
  useEffect(() => userId ? startPresence(userId, displayName || 'Người dùng') : undefined, [userId, displayName]);

  const saveName = useCallback(async (name: string) => {
    const current = await saveDisplayName(name);
    setUser(current);
    setDisplayName(current.displayName ?? '');
  }, []);

  const selectAccount = useCallback(async (account: string, name: string) => {
    const current = await signInWithoutPassword(account, name);
    setUser(current);
    setDisplayName(current.displayName ?? '');
  }, []);

  const signIn = useCallback(async (account: string, password: string) => {
    const current = await signInAccount(account, password);
    setUser(current);
    setDisplayName(current.displayName ?? '');
  }, []);

  const signOut = useCallback(async () => {
    if (user) await markPresenceOffline(user.uid).catch(() => {});
    await signOutAccount();
  }, [user]);

  return <C.Provider value={{user, displayName, loading, persistenceError, saveName, selectAccount, signIn, signOut}}>{children}</C.Provider>;
}

export const useAuth = () => useContext(C);
