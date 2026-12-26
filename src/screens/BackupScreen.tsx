import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApp, useQuery } from '../app/AppContext';
import { DriveClient, type DriveFile } from '../backup/drive';
import { pickTextFile, readSafetyCopy, saveTextFile, writeSafetyCopy } from '../backup/files';
import {
  connectGoogle,
  currentGoogleEmail,
  disconnectGoogle,
  googleTokens,
} from '../backup/googleAuth';
import { backupToDrive, restoreWithSafetyCopy } from '../backup/service';
import { backupFileName, createSnapshot, readSnapshot } from '../backup/snapshot';
import { saveSettings } from '../features/settings';
import { Button, IconButton } from '../ui/Button';
import { useAction, useFeedback } from '../ui/Feedback';
import { Cloud, Download, Trash, Upload } from '../ui/icons';
import { Card, Row, Screen, Section } from '../ui/Layout';
import { Txt } from '../ui/Text';
import { colors, space } from '../ui/theme';
import { toISO } from '../utils/dates';
import { CheckRow } from './HerdScreens';

export function BackupScreen() {
  const { db, t, f, settings } = useApp();
  const { confirm, toast } = useFeedback();
  const { run, busy } = useAction();
  const drive = useMemo(() => new DriveClient(googleTokens), []);
  const [email, setEmail] = useState<string | null>(null);
  const [files, setFiles] = useState<DriveFile[]>();
  const { data: canUndo } = useQuery(async () => (await readSafetyCopy()) !== null);

  const when = (stamp: string) => {
    const date = new Date(stamp);
    const time = `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
    return `${f.date(toISO(date))}, ${time}`;
  };
  const lastText = (stamp: string) =>
    stamp ? t('backup.last', { date: when(stamp) }) : t('backup.never');

  const refresh = useCallback(async () => setFiles(await drive.list()), [drive]);
  useEffect(() => {
    currentGoogleEmail().then(
      async found => {
        setEmail(found);
        if (found) {
          await refresh();
        }
      },
      () => undefined,
    ).catch(error => toast(f.error(error), true));
    // Once per visit; later refreshes follow the user's own actions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Checks the file, says what is in it, and only then replaces the data. */
  const restore = async (text: string) => {
    const { info } = readSnapshot(text);
    const yes = await confirm({
      message: t('backup.confirmRestore', {
        date: when(info.createdAt),
        animals: info.animals,
        milk: info.milkRecords,
        ledger: info.ledgerEntries,
      }),
      action: t('backup.restore'),
      danger: true,
    });
    if (yes) {
      await restoreWithSafetyCopy(db, text, { write: writeSafetyCopy }, new Date());
      toast(t('backup.restored'));
    }
  };

  const saveFile = () =>
    run(async () => {
      const now = new Date();
      if (await saveTextFile(backupFileName(now), await createSnapshot(db, now))) {
        await saveSettings(db, { lastFileBackup: now.toISOString() });
        toast(t('backup.created'));
      }
    });
  const restoreFile = () =>
    run(async () => {
      const text = await pickTextFile();
      if (text != null) {
        await restore(text);
      }
    });
  const undo = () =>
    run(async () => {
      const text = await readSafetyCopy();
      if (text) {
        await restore(text);
      }
    });
  const connect = () =>
    run(async () => {
      const connected = await connectGoogle();
      if (connected) {
        setEmail(connected);
        await refresh();
      }
    });
  const disconnect = () =>
    run(async () => {
      await disconnectGoogle();
      setEmail(null);
      setFiles(undefined);
    });
  const upload = () =>
    run(async () => {
      await backupToDrive(db, drive, new Date());
      await refresh();
    }, t('backup.created'));
  const removeFile = async (file: DriveFile) => {
    const message = t('backup.confirmDeleteFile');
    if (await confirm({ message, action: t('common.delete'), danger: true })) {
      await run(async () => {
        await drive.remove(file.id);
        await refresh();
      }, t('common.deleted'));
    }
  };

  return (
    <Screen title={t('screens.backup')}>
      <Section title={t('backup.file')}>
        <Card>
          <Txt v="small" color={colors.muted}>{t('backup.fileHelp')}</Txt>
          <Txt v="small">{lastText(settings.lastFileBackup)}</Txt>
          <Button icon={Download} label={t('backup.save')} onPress={saveFile} disabled={busy} />
          <Button icon={Upload} kind="secondary" label={t('backup.restoreFile')} onPress={restoreFile}
            disabled={busy} />
        </Card>
      </Section>
      <Section title={t('backup.drive')}>
        <Card>
          <Txt v="small" color={colors.muted}>{t('backup.driveHelp')}</Txt>
          {email ? (
            <>
              <Txt v="small">{t('backup.connected', { email })}</Txt>
              <Txt v="small">{lastText(settings.lastDriveBackup)}</Txt>
              <Button icon={Cloud} label={t('backup.backupNow')} onPress={upload} busy={busy} />
              <CheckRow
                checked={settings.driveAutoBackup === 'on'}
                title={t('backup.auto')}
                subtitle={t('backup.autoHelp')}
                onPress={() =>
                  run(() =>
                    saveSettings(db, {
                      driveAutoBackup: settings.driveAutoBackup === 'on' ? 'off' : 'on',
                    }),
                  )
                }
              />
              <Button kind="secondary" label={t('backup.disconnect')} onPress={disconnect} disabled={busy} />
            </>
          ) : (
            <Button icon={Cloud} label={t('backup.connect')} onPress={connect} busy={busy} />
          )}
        </Card>
      </Section>
      {email && files && (
        <Section title={t('backup.files')}>
          {files.length === 0 && <Txt color={colors.muted}>{t('backup.noFiles')}</Txt>}
          {files.map(file => (
            <View key={file.id} style={styles.file}>
              <Row
                title={when(file.createdTime)}
                subtitle={`${f.number(file.size / 1024, 0)} KB`}
                action={
                  <>
                    <Button kind="secondary" label={t('backup.restore')} disabled={busy}
                      onPress={() => run(async () => restore(await drive.download(file.id)))} />
                    <IconButton icon={Trash} label={t('common.delete')} color={colors.danger}
                      onPress={() => removeFile(file)} />
                  </>
                }
              />
            </View>
          ))}
        </Section>
      )}
      {canUndo && (
        <Card>
          <Txt v="small" color={colors.muted}>{t('backup.undoHelp')}</Txt>
          <Button kind="secondary" label={t('backup.undoRestore')} onPress={undo} disabled={busy} />
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({ file: { gap: space.s } });
