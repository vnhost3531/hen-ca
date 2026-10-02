import {signInWithCustomToken, signInWithEmailAndPassword, signOut, updateProfile} from 'firebase/auth';
import {doc,serverTimestamp,setDoc} from 'firebase/firestore';
import {httpsCallable} from 'firebase/functions';
import {auth,authPersistenceReady,db,functions} from '../lib/firebase';
import {rememberAccount} from '@/lib/savedAccounts';
import {unregisterPushTokens} from '@/lib/notifications';

const ACCOUNT_DOMAIN = 'hen-ca.local';

export function normalizeDisplayName(value:string){const name=value.trim().replace(/\s+/g,' ');if(!name||name.length>50)throw new Error('Tên cần từ 1 đến 50 ký tự.');return name;}
export function normalizeAccount(value:string){const account=value.trim().toLowerCase();if(!/^[a-z0-9._-]{3,30}$/.test(account))throw new Error('Tài khoản gồm 3–30 ký tự: chữ, số, dấu chấm, gạch dưới hoặc gạch ngang.');return account;}
// Firebase Email/Password needs an email internally. The app never requests or displays one.
export function accountAuthEmail(value:string){return `${normalizeAccount(value)}@${ACCOUNT_DOMAIN}`;}
function signInAuthEmail(value:string){const legacyEmail=value.trim().toLowerCase();return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(legacyEmail)?legacyEmail:accountAuthEmail(value);}
export function validatePassword(value:string){if(value.length<6)throw new Error('Mật khẩu cần ít nhất 6 ký tự.');return value;}
async function saveProfile(uid:string,displayName:string,account?:string){await setDoc(doc(db,'users',uid),{displayName,...(account?{account}:{}),updatedAt:serverTimestamp()},{merge:true});}
export async function signInAccount(account:string,password:string){await authPersistenceReady;const user=(await signInWithEmailAndPassword(auth,signInAuthEmail(account),validatePassword(password))).user;void rememberAccount(account).catch(()=>{});return user;}
export async function signInWithoutPassword(account:string,name:string){const normalizedAccount=normalizeAccount(account);const displayName=normalizeDisplayName(name);await authPersistenceReady;const issueToken=httpsCallable<{account:string},{token:string}>(functions,'issueAccountToken');const {data}=await issueToken({account:normalizedAccount});const user=(await signInWithCustomToken(auth,data.token)).user;await updateProfile(user,{displayName});await saveProfile(user.uid,displayName,normalizedAccount);void rememberAccount(normalizedAccount).catch(()=>{});return user;}
export async function saveDisplayName(value:string){const displayName=normalizeDisplayName(value);await authPersistenceReady;const user=auth.currentUser;if(!user||user.isAnonymous)throw new Error('Hãy đăng nhập bằng tài khoản để đổi tên.');await saveProfile(user.uid,displayName);await updateProfile(user,{displayName});return user;}
export async function signOutAccount(){const uid=auth.currentUser?.uid;if(uid)await unregisterPushTokens(uid).catch(()=>{});await signOut(auth);}
export function profileError(error:unknown){const code=(error as{code?:string})?.code;if(code==='auth/email-already-in-use')return 'Tài khoản này đã được sử dụng.';if(code==='auth/invalid-credential'||code==='auth/wrong-password'||code==='auth/user-not-found')return 'Tài khoản hoặc mật khẩu không đúng.';if(code==='auth/weak-password')return 'Mật khẩu cần ít nhất 6 ký tự.';if(code==='auth/operation-not-allowed')return 'Cần bật Email/Password trong Firebase Authentication.';if(code==='auth/network-request-failed'||code==='unavailable')return 'Chưa kết nối được máy chủ. Kiểm tra mạng và thử lại.';return error instanceof Error?error.message:'Có lỗi xảy ra. Hãy thử lại.';}
