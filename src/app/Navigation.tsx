import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import React from 'react';
import { listAlerts } from '../features/alerts';
import * as Accounts from '../screens/AccountScreens';
import { BackupScreen } from '../screens/BackupScreen';
import { FormScreen } from '../screens/FormScreen';
import * as Herd from '../screens/HerdScreens';
import * as Home from '../screens/HomeScreens';
import * as Milk from '../screens/MilkScreens';
import * as Staff from '../screens/StaffScreens';
import * as Stock from '../screens/StockScreens';
import { Beef, Bell, House, Settings, type LucideIcon } from '../ui/icons';
import { colors, urduFont } from '../ui/theme';
import { today } from '../utils/dates';
import { useApp, useQuery } from './AppContext';
import type { Routes } from './routes';

const Stack = createNativeStackNavigator<Routes>();
const Tab = createBottomTabNavigator();

const theme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, primary: colors.primary, background: colors.background },
};

const icon =
  (Icon: LucideIcon) =>
  ({ color, size }: { color: string; size: number }) =>
    <Icon color={color} size={size} />;
const ICONS = { home: icon(House), herd: icon(Beef), alerts: icon(Bell), settings: icon(Settings) };

function Tabs() {
  const { t, rtl } = useApp();
  const now = today();
  const { data: count } = useQuery(async db => (await listAlerts(db, now)).length, [now]);
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: rtl ? { ...urduFont(12), lineHeight: 22 } : { fontSize: 12 },
      }}>
      <Tab.Screen name="Home" component={Home.HomeScreen}
        options={{ title: t('tabs.home'), tabBarIcon: ICONS.home }} />
      <Tab.Screen name="Herd" component={Herd.HerdScreen}
        options={{ title: t('tabs.herd'), tabBarIcon: ICONS.herd }} />
      <Tab.Screen name="Alerts" component={Home.AlertsScreen}
        options={{
          title: t('tabs.alerts'),
          tabBarIcon: ICONS.alerts,
          tabBarBadge: count ? (count > 99 ? '99+' : count) : undefined,
        }} />
      <Tab.Screen name="Settings" component={Home.SettingsScreen}
        options={{ title: t('tabs.settings'), tabBarIcon: ICONS.settings }} />
    </Tab.Navigator>
  );
}

export function Navigation() {
  const { rtl } = useApp();
  return (
    <NavigationContainer theme={theme} direction={rtl ? 'rtl' : 'ltr'}>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Tabs" component={Tabs} />
        <Stack.Screen name="Module" component={Home.ModuleScreen} />
        <Stack.Screen name="Form" component={FormScreen} />
        <Stack.Screen name="Animal" component={Herd.AnimalScreen} />
        <Stack.Screen name="BreedingCalendar" component={Herd.BreedingCalendarScreen} />
        <Stack.Screen name="Health" component={Herd.HealthScreen} />
        <Stack.Screen name="Sheds" component={Herd.ShedsScreen} />
        <Stack.Screen name="Transfer" component={Herd.TransferScreen} />
        <Stack.Screen name="ImportAnimals" component={Herd.ImportAnimalsScreen} />
        <Stack.Screen name="MilkEntry" component={Milk.MilkEntryScreen} />
        <Stack.Screen name="MilkReport" component={Milk.MilkReportScreen} />
        <Stack.Screen name="MilkSales" component={Milk.MilkSalesScreen} />
        <Stack.Screen name="Rations" component={Stock.RationsScreen} />
        <Stack.Screen name="RationEdit" component={Stock.RationEditScreen} />
        <Stack.Screen name="Feedings" component={Stock.FeedingsScreen} />
        <Stack.Screen name="StockItems" component={Stock.StockItemsScreen} />
        <Stack.Screen name="StockItem" component={Stock.StockItemScreen} />
        <Stack.Screen name="Assets" component={Stock.AssetsScreen} />
        <Stack.Screen name="Asset" component={Stock.AssetScreen} />
        <Stack.Screen name="Ledger" component={Accounts.LedgerScreen} />
        <Stack.Screen name="ProfitLoss" component={Accounts.ProfitLossScreen} />
        <Stack.Screen name="Contacts" component={Accounts.ContactsScreen} />
        <Stack.Screen name="Invoices" component={Accounts.InvoicesScreen} />
        <Stack.Screen name="InvoiceEdit" component={Accounts.InvoiceEditScreen} />
        <Stack.Screen name="Invoice" component={Accounts.InvoiceScreen} />
        <Stack.Screen name="Employees" component={Staff.EmployeesScreen} />
        <Stack.Screen name="Attendance" component={Staff.AttendanceScreen} />
        <Stack.Screen name="Payroll" component={Staff.PayrollScreen} />
        <Stack.Screen name="Payslip" component={Staff.PayslipScreen} />
        <Stack.Screen name="Tasks" component={Staff.TasksScreen} />
        <Stack.Screen name="Backup" component={BackupScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
