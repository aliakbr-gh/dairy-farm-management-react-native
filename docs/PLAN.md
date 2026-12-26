# Dairy Farm Management: study and build plan

## 1. Reference app

[Cowgenic Dairy Farm Management](https://play.google.com/store/apps/details?id=com.cowgenic.dairyfarm.management.system),
studied from its Play Store description and nine screenshots on 27 Dec 2026. The app itself was not
installed, so screens that the listing does not show are our own design.

What the listing shows:

- **Tabs:** Dashboard, Cows, Alerts (with a badge), Profile.
- **Modules:** Breeding & Health, Milking Production, Feeding, Stock, Accounts, Employee Payroll, Admin.
- **Breeding & Health:** herd overview, breeding calendar, register cattle, directory with search and
  filters, section (shed) transfer, bulk import, overdue checks, hormone protocols (Double Ovsynch, CIDR).
- **Milk:** per-cow yields, trends, lactation performance, fat / protein / SCC.
- **Feeding:** shed recipes, apply a recipe to a shed, shed feed report, feed cost against milk.
- **Stock:** dashboard, items, transactions, reports, ledger, low-stock alerts, equipment and warranties.
- **Accounts:** income, expenses, milk and cattle sales, invoices, outstanding payments, P&L.
- **Payroll:** employees, attendance and hours, wages and deductions, payslips, tasks.

## 2. What we build

Everything above, plus: full English and Urdu (right-to-left) UI, on-device SQLite with no account
needed, backup and restore to a file, and backup and restore to the user's own Google Drive.

Left out, because each needs hardware or a server: collar devices, the "Ask AI" chat, multi-user login
and roles. We use our own name, design and code; no Cowgenic branding or artwork.

## 3. Technology

| Concern | Choice |
| --- | --- |
| App | React Native 0.89 (new architecture), TypeScript, React Navigation |
| Database | SQLite through `@op-engineering/op-sqlite`, versioned migrations |
| Languages | `i18next`; direction follows the language and switches live |
| Files | `@dr.pogodin/react-native-fs`, `@react-native-documents/picker` |
| Google Drive | Google Sign-In (`drive.file` scope only) and the Drive REST API |
| Tests | Jest against a real SQLite engine (`node:sqlite`), so the SQL itself is tested |
| Visual check | The same screens in a browser through `react-native-web`; no emulator |

Layers: `src/db` (driver, migrations) → `src/features/*` (queries and rules, no UI) → `src/screens`.

## 4. Business rules

- **Money is cash based.** Sales, purchases, wages, vet and repair costs post to one ledger. Each posted
  entry is linked to its source, so editing or deleting the source updates the ledger.
- **Invoices** count as income only when a payment is received.
- **Feed use is not an expense again**; the purchase already was. It is used for cost per litre.
- **Stock on hand** is always the sum of its movements, never a stored number.
- **Gestation:** cow 283 days, buffalo 310, goat 150. Pregnancy check 45 days after insemination,
  dry-off 60 days before calving, next heat 21 days after the last.
- **Protocols** (Ovsynch, Double Ovsynch, CIDR) are reminders only; a vet decides on treatment.
- **Restore** validates the file first, saves a safety copy, then replaces everything in one
  transaction. A bad file changes nothing.

## 5. Steps (each one is tested, committed and pushed)

1. Project setup and this plan
2. Database core, migrations, dates and validation
3. English and Urdu, theme, shared components, navigation
4. Herd: animals, sheds, transfers, CSV import
5. Breeding, protocols and health
6. Milk
7. Stock, equipment and feeding
8. Accounts: ledger, milk sales, invoices, P&L
9. Employees: attendance, payroll, payslips, tasks
10. Alerts and dashboard
11. Backup and restore: file and Google Drive
12. Browser preview check in both languages, Android build, setup guide

## 6. Status

All twelve steps are built. Rules, SQL, backup and app screens are covered by Jest, and every screen is
opened in both languages by `npm run web:check`.

Still to be tried on a real phone: SQLite on the device, the file dialogs, and Google Drive, which first
needs the setup in [GOOGLE_DRIVE.md](GOOGLE_DRIVE.md). The iOS project exists but has not been built, since
that needs a Mac.

Ideas for later: phone notifications for alerts, animal photos, PDF invoices and payslips.
