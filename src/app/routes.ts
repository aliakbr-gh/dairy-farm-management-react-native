import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { FormName } from '../screens/forms';

export type ModuleName = 'breeding' | 'milk' | 'feeding' | 'stock' | 'accounts' | 'employees';

export type FormParams = {
  form: FormName;
  /** Present when editing. */
  id?: number;
  animalId?: number;
  itemId?: number;
  assetId?: number;
  invoiceId?: number;
  employeeId?: number;
  month?: string;
};

export type Routes = {
  Tabs: undefined;
  Module: { module: ModuleName };
  Form: FormParams;
  Animal: { id: number };
  BreedingCalendar: undefined;
  Health: undefined;
  Sheds: undefined;
  Transfer: undefined;
  ImportAnimals: undefined;
  MilkEntry: undefined;
  MilkReport: undefined;
  MilkSales: undefined;
  Rations: undefined;
  RationEdit: { id?: number };
  Feedings: undefined;
  StockItems: undefined;
  StockItem: { id: number };
  Assets: undefined;
  Asset: { id: number };
  Ledger: undefined;
  ProfitLoss: undefined;
  Contacts: undefined;
  Invoices: undefined;
  InvoiceEdit: undefined;
  Invoice: { id: number };
  Employees: undefined;
  Attendance: undefined;
  Payroll: undefined;
  Payslip: { id: number };
  Tasks: undefined;
  Backup: undefined;
};

export const useNav = () => useNavigation<NativeStackNavigationProp<Routes>>();
export const useParams = <K extends keyof Routes>() =>
  useRoute<RouteProp<Routes, K>>().params as NonNullable<Routes[K]>;
