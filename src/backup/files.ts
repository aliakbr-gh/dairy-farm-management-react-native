import {
  CachesDirectoryPath,
  DocumentDirectoryPath,
  exists,
  readFile,
  unlink,
  writeFile,
} from '@dr.pogodin/react-native-fs';
import {
  errorCodes,
  isErrorWithCode,
  keepLocalCopy,
  pick,
  saveDocuments,
} from '@react-native-documents/picker';
import { AppError } from '../utils/errors';

const SAFETY_COPY = `${DocumentDirectoryPath}/before-restore.json`;

/** Runs a file dialog; null when the user closes it. */
async function dialog<T>(work: () => Promise<T>): Promise<T | null> {
  try {
    return await work();
  } catch (error) {
    if (isErrorWithCode(error) && error.code === errorCodes.OPERATION_CANCELED) {
      return null;
    }
    throw error instanceof AppError ? error : new AppError('fileFailed');
  }
}

/** Lets the user choose where to save. Returns false if they cancel. */
export async function saveTextFile(name: string, content: string): Promise<boolean> {
  const path = `${CachesDirectoryPath}/${name}`;
  const saved = await dialog(async () => {
    await writeFile(path, content, 'utf8');
    const [result] = await saveDocuments({
      sourceUris: [`file://${encodeURI(path)}`],
      fileName: name,
      mimeType: 'application/json',
      copy: true,
    });
    if (result.error) {
      throw new AppError('fileFailed');
    }
    return true;
  });
  await unlink(path).catch(() => undefined);
  return saved ?? false;
}

/** Any type can be picked: Android phones disagree on what a .json or .csv file is. */
export function pickTextFile(): Promise<string | null> {
  return dialog(async () => {
    const [file] = await pick();
    const [copy] = await keepLocalCopy({
      files: [{ uri: file.uri, fileName: 'picked-file' }],
      destination: 'cachesDirectory',
    });
    if (copy.status !== 'success') {
      throw new AppError('fileFailed');
    }
    const path = decodeURI(copy.localUri.replace('file://', ''));
    const content = await readFile(path, 'utf8');
    await unlink(path).catch(() => undefined);
    return content;
  });
}

export const writeSafetyCopy = (content: string) => writeFile(SAFETY_COPY, content, 'utf8');
export const readSafetyCopy = async () =>
  (await exists(SAFETY_COPY)) ? readFile(SAFETY_COPY, 'utf8') : null;
