import { initializeApp, getApps } from 'firebase/app';
import * as FirebaseAuth from 'firebase/auth';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {clearIndexedDbPersistence, getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager} from 'firebase/firestore';
import { Platform } from 'react-native';
import { getFunctions } from 'firebase/functions';
import { getDatabase } from 'firebase/database';
const config={apiKey:process.env.EXPO_PUBLIC_FIREBASE_API_KEY,authDomain:process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,projectId:process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,storageBucket:process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,messagingSenderId:process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,appId:process.env.EXPO_PUBLIC_FIREBASE_APP_ID,databaseURL:process.env.EXPO_PUBLIC_FIREBASE_DATABASE_URL??'https://duyanh-36c5b-default-rtdb.asia-southeast1.firebasedatabase.app'};
export const firebaseApp = getApps()[0] ?? initializeApp(config);
// RN exports this helper at runtime, but Firebase's shared TS declarations omit it.
const nativeAuth = FirebaseAuth as typeof FirebaseAuth & {
  getReactNativePersistence(storage: typeof AsyncStorage): FirebaseAuth.Persistence;
};
function persistentAuth() {
  const persistence = Platform.OS === 'web' ? FirebaseAuth.browserLocalPersistence
    : nativeAuth.getReactNativePersistence(AsyncStorage);
  try {
    return {
      auth: FirebaseAuth.initializeAuth(firebaseApp, {persistence}),
      persistenceReady: Promise.resolve(),
    };
  } catch (error) {
    if ((error as {code?: string}).code === 'auth/already-initialized') {
      const existingAuth = FirebaseAuth.getAuth(firebaseApp);
      // Fast Refresh can leave the previous in-memory instance alive. Upgrade it
      // without signing out or replacing the existing user's UID.
      const persistenceReady = FirebaseAuth.setPersistence(existingAuth, persistence);
      // Saving a name still awaits the original promise and reports any error.
      // Attach a handler now so failure before the form opens is not unhandled.
      void persistenceReady.catch(() => {});
      return {auth: existingAuth, persistenceReady};
    }
    throw error;
  }
}
const initializedAuth = persistentAuth();
export const auth = initializedAuth.auth;
export const authPersistenceReady = initializedAuth.persistenceReady;
function createFirestore(){
  if(Platform.OS!=='web'||typeof window==='undefined'||typeof indexedDB==='undefined')return getFirestore(firebaseApp);
  try{
    return initializeFirestore(firebaseApp,{
      localCache:persistentLocalCache({tabManager:persistentMultipleTabManager()}),
    });
  }catch(error){
    const code=(error as {code?:string}).code;
    if(code==='failed-precondition'||code==='firestore/failed-precondition'||code==='unimplemented'||code==='firestore/unimplemented')return getFirestore(firebaseApp);
    throw error;
  }
}
export const db = createFirestore();
// Keep browser sessions available offline across reloads and tabs. Bump this
// when an incompatible cache schema needs a one-time reset.
const WEB_FIRESTORE_CACHE_VERSION='fresh-2026-09-20';
if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof indexedDB !== 'undefined') {
  const cacheVersionKey='hen-ca:firestore-cache-version';
  let cacheVersion:string|null=null;
  try{cacheVersion=window.localStorage.getItem(cacheVersionKey);}catch{}
  if(cacheVersion!==WEB_FIRESTORE_CACHE_VERSION){
    // Old builds can leave a partial IndexedDB snapshot. Clear it once so the
    // next load repopulates the full event list from the server.
    clearIndexedDbPersistence(db).then(()=>{try{window.localStorage.setItem(cacheVersionKey,WEB_FIRESTORE_CACHE_VERSION);}catch{}}).catch(()=>{});
  }
}
export const rtdb = getDatabase(firebaseApp);
export const functions = getFunctions(firebaseApp, 'asia-east2');
