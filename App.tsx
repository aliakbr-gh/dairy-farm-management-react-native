import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppProvider } from './src/app/AppContext';
import { Navigation } from './src/app/Navigation';
import { DriveClient } from './src/backup/drive';
import { currentGoogleEmail, googleTokens } from './src/backup/googleAuth';
import { autoBackup } from './src/backup/service';
import { Database } from './src/db/database';
import { openDriver } from './src/db/driver';
import { migrate } from './src/db/migrations';
import { en } from './src/i18n/en';
import { ur } from './src/i18n/ur';
import { FeedbackProvider } from './src/ui/Feedback';
import { colors, urduFont } from './src/ui/theme';
import { AppError } from './src/utils/errors';

async function openDatabase(): Promise<Database> {
  const db = new Database(await openDriver());
  try {
    await migrate(db);
  } catch (error) {
    await db.close().catch(() => undefined);
    throw error;
  }
  return db;
}

export default function App() {
  const [db, setDb] = useState<Database>();
  const [error, setError] = useState<unknown>();

  const start = useCallback(() => {
    setError(undefined);
    openDatabase().then(opened => {
      setDb(opened);
      // Best effort: the backup screen shows when the last one succeeded.
      autoBackup(
        opened,
        new DriveClient(googleTokens),
        async () => (await currentGoogleEmail()) !== null,
        new Date(),
      ).catch(() => undefined);
    }, setError);
  }, []);
  useEffect(start, [start]);

  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      {db ? (
        <AppProvider db={db}>
          <FeedbackProvider>
            <Navigation />
          </FeedbackProvider>
        </AppProvider>
      ) : (
        !!error && <StartError error={error} retry={start} />
      )}
    </SafeAreaProvider>
  );
}

/** Shown in both languages, because the chosen one is stored in the database that did not open. */
function StartError({ error, retry }: { error: unknown; retry: () => void }) {
  const tooNew = error instanceof AppError && error.code === 'databaseTooNew';
  return (
    <View style={styles.error}>
      {[en, ur].map(texts => (
        <Text key={texts.appName} style={[styles.message, texts === ur && styles.urdu]}>
          {tooNew ? texts.errors.databaseTooNew : texts.common.startFailed}
        </Text>
      ))}
      <Pressable accessibilityRole="button" onPress={retry} style={styles.retry}>
        <Text style={styles.retryText}>
          {en.common.tryAgain} / {ur.common.tryAgain}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  error: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
    gap: 16,
    backgroundColor: colors.background,
  },
  message: { fontSize: 18, textAlign: 'center', color: colors.text },
  urdu: { ...urduFont(18), lineHeight: 38 },
  retry: { minHeight: 48, justifyContent: 'center', borderRadius: 12, backgroundColor: colors.primary },
  retryText: { textAlign: 'center', color: colors.onPrimary, fontSize: 16 },
});
