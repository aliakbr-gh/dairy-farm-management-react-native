# Dairy Farm Management

An offline-first dairy farm management app for Android, in English and Urdu. All records live in SQLite
on the phone, with backup to a file or to your own Google Drive. No account is needed.

| | | | |
| --- | --- | --- | --- |
| ![Home](docs/screenshots/en-home.png) | ![Animal](docs/screenshots/en-animal.png) | ![Profit and loss](docs/screenshots/en-pnl.png) | ![Home in Urdu](docs/screenshots/ur-home.png) |

## Features

- **Breeding and health:** animals, sheds, transfers, CSV import, breeding events, expected dates,
  Ovsynch / Double Ovsynch / CIDR reminders, vaccinations, treatments, milk withdrawal warnings
- **Milk:** entry by session, fat / protein / SCC, daily trend, yield per cow and per lactation, sales
- **Feeding:** rations, feeding a shed from stock, feed cost per litre
- **Stock:** items, movements, low-stock and expiry alerts, equipment and services
- **Accounts:** income and expenses, invoices and payments, profit and loss
- **Employees:** attendance and hours, wages, payslips, tasks
- **Backup:** file or Google Drive, optional daily Drive backup, verified restore with undo

The feature study, business rules and build steps are in [docs/PLAN.md](docs/PLAN.md).

## Run it

Needs Node 22+, JDK 17 and the Android SDK.

```sh
npm install
npm start            # in one terminal
npm run android      # in another, with a phone connected by USB
```

To build an app file that runs without a computer:

```sh
cd android && ./gradlew assembleRelease
# android/app/build/outputs/apk/release/app-release.apk
```

On a small computer add `--max-workers=2`, and `-PreactNativeArchitectures=arm64-v8a` to build for modern
phones only. Leave the second one off for a build you give to others, since older phones are 32-bit.

## Test it

```sh
npm test             # rules, SQL, backup and app screens
npm run typecheck
npm run lint
npm run web:build && npm run web:check   # clicks through every screen in headless Chrome
npm run web          # the app in a browser, no emulator; data is lost on reload
```

The browser version is for checking screens only. It replaces SQLite, file dialogs and Google sign-in
with stand-ins, so test those three on a real phone. In its console, `preview.demo()` adds sample data.

## Before publishing

1. **Signing key.** Without one, release builds use the public debug key and Google Play rejects them.
   Create a key, keep it and its password safe, and put this in `~/.gradle/gradle.properties`:

   ```properties
   DAIRY_FARM_STORE_FILE=/full/path/to/dairy-farm.keystore
   DAIRY_FARM_STORE_PASSWORD=...
   DAIRY_FARM_KEY_ALIAS=...
   DAIRY_FARM_KEY_PASSWORD=...
   ```

2. **Google Drive.** Follow [docs/GOOGLE_DRIVE.md](docs/GOOGLE_DRIVE.md). File backup works without it.

## Code map

| Folder | Holds |
| --- | --- |
| `src/db` | Database access, transactions, migrations |
| `src/features` | Queries and farm rules, with no UI |
| `src/backup` | Snapshots, Drive client, file dialogs, Google sign-in |
| `src/screens`, `src/ui` | Screens, forms and shared components |
| `src/i18n` | English and Urdu text, formatting |
| `tests` | Unit and app tests |
| `web` | Browser preview and its check script |

To change the schema, add a new entry to `MIGRATIONS` in `src/db/migrations.ts`; never edit a released one.
Only add columns or tables, so that older backups still restore. List any new table in `TABLES` in
`src/backup/snapshot.ts`.
