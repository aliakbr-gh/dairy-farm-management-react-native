import { GoogleSignin, isErrorWithCode, statusCodes } from '@react-native-google-signin/google-signin';
import { AppError } from '../utils/errors';
import type { TokenSource } from './drive';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
/** What Google returns when the app's package name and signing key are not registered. */
const DEVELOPER_ERROR = '10';

GoogleSignin.configure({ scopes: [DRIVE_SCOPE] });

/** Opens Google's own account chooser. Returns the email, or null if the user cancels. */
export async function connectGoogle(): Promise<string | null> {
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const result = await GoogleSignin.signIn();
    if (result.type === 'cancelled') {
      return null;
    }
    if (!result.data.scopes.includes(DRIVE_SCOPE)) {
      await GoogleSignin.signOut();
      throw new AppError('driveNoAccess');
    }
    return result.data.user.email;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    const code = isErrorWithCode(error) ? String(error.code) : '';
    if (code === statusCodes.IN_PROGRESS) {
      return null;
    }
    throw new AppError(code === DEVELOPER_ERROR ? 'driveNotSetUp' : 'signInFailed');
  }
}

/** The account from last time, without showing anything. */
export async function currentGoogleEmail(): Promise<string | null> {
  if (!GoogleSignin.hasPreviousSignIn()) {
    return null;
  }
  try {
    const result = await GoogleSignin.signInSilently();
    return result.type === 'success' ? result.data.user.email : null;
  } catch {
    // Offline: the account is still connected.
    return GoogleSignin.getCurrentUser()?.user.email ?? null;
  }
}

export async function disconnectGoogle(): Promise<void> {
  await GoogleSignin.signOut();
}

export const googleTokens: TokenSource = {
  getToken: async () => {
    try {
      return (await GoogleSignin.getTokens()).accessToken;
    } catch {
      throw new AppError('driveSignInAgain');
    }
  },
  invalidate: async token => {
    await GoogleSignin.clearCachedAccessToken(token);
  },
};
