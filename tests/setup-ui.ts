// Native pieces have no meaning in Jest: the database is a real SQLite engine in memory, and file
// dialogs and Google are stand-ins that each test controls.
jest.mock('../src/db/driver', () => ({ openDriver: jest.fn(async () => jest.requireActual('./helpers/testDb').memoryDriver()) }));
jest.mock('../src/backup/files', () => ({
  saveTextFile: jest.fn(async () => true),
  pickTextFile: jest.fn(async () => null),
  writeSafetyCopy: jest.fn(async () => undefined),
  readSafetyCopy: jest.fn(async () => null),
}));
jest.mock('../src/backup/googleAuth', () => ({
  connectGoogle: jest.fn(async () => null),
  currentGoogleEmail: jest.fn(async () => null),
  disconnectGoogle: jest.fn(async () => undefined),
  googleTokens: { getToken: async () => 'token', invalidate: async () => undefined },
}));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
}));

export {};
