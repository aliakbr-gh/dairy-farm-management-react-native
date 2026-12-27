module.exports = {
  // Rules and SQL run in plain Node; only the UI tests pay for the React Native environment.
  projects: [
    {
      displayName: 'logic',
      testEnvironment: 'node',
      testMatch: ['<rootDir>/tests/**/*.test.ts'],
    },
    {
      displayName: 'ui',
      preset: '@react-native/jest-preset',
      haste: { defaultPlatform: 'android', platforms: ['android', 'ios', 'native'] },
      moduleNameMapper: {
        '^lucide-react-native/icons/(.*)$': '<rootDir>/node_modules/lucide-react-native/dist/cjs/icons/$1.js',
      },
      setupFilesAfterEnv: ['<rootDir>/tests/setup-ui.ts'],
      testMatch: ['<rootDir>/tests/**/*.test.tsx'],
      transformIgnorePatterns: [
        'node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-navigation|lucide-react-native|@op-engineering|@dr.pogodin)/)',
      ],
    },
  ],
};
