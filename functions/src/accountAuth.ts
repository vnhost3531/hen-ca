import {getAuth} from 'firebase-admin/auth';
import {HttpsError, onCall} from 'firebase-functions/v2/https';
import {HttpsError as AuthBlockingError, beforeUserCreated, beforeUserSignedIn} from 'firebase-functions/v2/identity';

const REGION = 'asia-east2';

const ACCOUNT_UIDS: Record<string, string> = {
  duy: 'hen-ca-account-duy',
  duyanh: 'hen-ca-account-duyanh',
  son: 'hen-ca-account-son',
};

const REGISTRATION_DISABLED_MESSAGE = 'Account registration is disabled.';

function isPasswordAuth(event: {credential?: {providerId: string; signInMethod: string}; eventType?: string}) {
  return event.credential?.providerId === 'password'
    || event.credential?.signInMethod === 'password'
    || event.eventType?.endsWith(':password');
}

function hasAnonymousProvider(event: {data?: {providerData: Array<{providerId: string}>}}) {
  return event.data?.providerData.some(provider => provider.providerId === 'anonymous') ?? false;
}

export const blockPasswordRegistration = beforeUserCreated({region: REGION}, event => {
  if (isPasswordAuth(event)) throw new AuthBlockingError('permission-denied', REGISTRATION_DISABLED_MESSAGE);
});

export const blockPasswordAccountLink = beforeUserSignedIn({region: REGION}, event => {
  if (isPasswordAuth(event) && (event.additionalUserInfo?.isNewUser || hasAnonymousProvider(event))) {
    throw new AuthBlockingError('permission-denied', REGISTRATION_DISABLED_MESSAGE);
  }
});

export const issueAccountToken = onCall({region: REGION}, async request => {
  const account = request.data?.account;
  if (typeof account !== 'string' || !Object.hasOwn(ACCOUNT_UIDS, account)) {
    throw new HttpsError('invalid-argument', 'Tài khoản không hợp lệ.');
  }

  const token = await getAuth().createCustomToken(ACCOUNT_UIDS[account], {account});
  return {token};
});
