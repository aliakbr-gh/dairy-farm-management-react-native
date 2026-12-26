# Setting up Google Drive backup

Google only lets registered apps sign people in, so this has to be done once from your own Google
account. It is free. There is no key or secret to put in the code.

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create a project.
2. In **APIs & Services → Library**, find **Google Drive API** and enable it.
3. In **Google Auth Platform**, fill in the app name and your email, and choose the **External** audience.
4. Under **Data access**, add the scope `https://www.googleapis.com/auth/drive.file`. With it, the app can
   see only the files it created. Google classes it as non-sensitive.
5. Under **Audience**, add your own Google address as a test user. While the app is in testing, only listed
   accounts (up to 100) can connect. Publish the app there when others should use it.
6. Under **Clients**, create a client of type **Android**:
   - Package name: `com.aliakbr.dairyfarm`
   - SHA-1: the fingerprint of the key that signs the build (below)

## Which SHA-1

Each signing key needs its own Android client. Read the fingerprint with:

```sh
# Test builds, and release builds without your own key
keytool -list -v -keystore android/app/debug.keystore -alias androiddebugkey -storepass android

# Release builds signed with your key
keytool -list -v -keystore /full/path/to/dairy-farm.keystore
```

Google Play signs the app again with its own key. After the first upload, copy the SHA-1 from the app
signing page in Play Console and create one more Android client with it. Otherwise Drive works in your own
builds but not in the version people download.

## If it does not work

| Message in the app | Cause |
| --- | --- |
| Google sign-in is not set up for this build | The package name or SHA-1 has no matching Android client |
| Google Drive access was not allowed | The Drive box was not ticked at sign-in, or the Drive API is not enabled |
| Google sign-in did not finish | The account is not a test user, or there was a network problem |
