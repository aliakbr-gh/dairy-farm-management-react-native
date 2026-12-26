import { useNavigation } from '@react-navigation/native';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useApp, useQuery } from '../app/AppContext';
import { useNav, useParams, type ModuleName, type Routes } from '../app/routes';
import { dashboard, listAlerts, type Alert, type AlertKind } from '../features/alerts';
import { dailyMilk } from '../features/milk';
import { saveSettings } from '../features/settings';
import { Button } from '../ui/Button';
import { BarChart } from '../ui/Chart';
import { useAction } from '../ui/Feedback';
import { ChipsField } from '../ui/Fields';
import {
  ArrowLeftRight,
  Beef,
  Calculator,
  Calendar,
  ClipboardList,
  Database,
  Droplets,
  FileText,
  Heart,
  Milk,
  Package,
  Plus,
  Receipt,
  Syringe,
  TrendingUp,
  Upload,
  UserRound,
  Users,
  Wallet,
  Warehouse,
  Wheat,
  Wrench,
  type LucideIcon,
} from '../ui/icons';
import { Badge, Empty, List, Note, Row, Screen, Section, Stats } from '../ui/Layout';
import { Txt } from '../ui/Text';
import { colors, radius, space } from '../ui/theme';
import { addDays, today, weekday } from '../utils/dates';

type PlainRoute = {
  [K in keyof Routes]: undefined extends Routes[K] ? K : never;
}[keyof Routes];

interface ModuleDef {
  icon: LucideIcon;
  color: string;
  links: { to: PlainRoute; label: string; icon: LucideIcon }[];
}

export const MODULES: Record<ModuleName, ModuleDef> = {
  breeding: {
    icon: Heart,
    color: '#B4443C',
    links: [
      { to: 'BreedingCalendar', label: 'calendar', icon: Calendar },
      { to: 'Health', label: 'health', icon: Syringe },
      { to: 'Sheds', label: 'sheds', icon: Warehouse },
      { to: 'Transfer', label: 'transfer', icon: ArrowLeftRight },
      { to: 'ImportAnimals', label: 'importAnimals', icon: Upload },
    ],
  },
  milk: {
    icon: Milk,
    color: '#1F5F8B',
    links: [
      { to: 'MilkEntry', label: 'milkEntry', icon: Droplets },
      { to: 'MilkReport', label: 'milkReport', icon: TrendingUp },
      { to: 'MilkSales', label: 'milkSales', icon: Wallet },
    ],
  },
  feeding: {
    icon: Wheat,
    color: '#8A5300',
    links: [
      { to: 'Feedings', label: 'feedings', icon: Wheat },
      { to: 'Rations', label: 'rations', icon: ClipboardList },
    ],
  },
  stock: {
    icon: Package,
    color: '#5B4B9A',
    links: [
      { to: 'StockItems', label: 'stockItems', icon: Package },
      { to: 'Assets', label: 'assets', icon: Wrench },
    ],
  },
  accounts: {
    icon: Calculator,
    color: '#17694A',
    links: [
      { to: 'Ledger', label: 'ledger', icon: Wallet },
      { to: 'ProfitLoss', label: 'pnl', icon: TrendingUp },
      { to: 'Invoices', label: 'invoices', icon: Receipt },
      { to: 'MilkSales', label: 'milkSales', icon: Milk },
      { to: 'Contacts', label: 'contacts', icon: UserRound },
    ],
  },
  employees: {
    icon: Users,
    color: '#0F6B78',
    links: [
      { to: 'Employees', label: 'employeeList', icon: Users },
      { to: 'Attendance', label: 'attendance', icon: Calendar },
      { to: 'Payroll', label: 'payroll', icon: FileText },
      { to: 'Tasks', label: 'tasks', icon: ClipboardList },
    ],
  },
};
const MODULE_NAMES = Object.keys(MODULES) as ModuleName[];

export function HomeScreen() {
  const { t, f, settings } = useApp();
  const nav = useNav();
  const tabs = useNavigation<{ navigate: (tab: string) => void }>();
  const now = today();
  const { data } = useQuery(db => dashboard(db, now), [now]);
  const { data: week } = useQuery(db => dailyMilk(db, addDays(now, -6), now), [now]);
  const { data: alerts } = useQuery(db => listAlerts(db, now), [now]);
  return (
    <Screen root title={settings.farmName || t('appName')}>
      {data?.animals === 0 && (
        <View style={styles.start}>
          <Txt color={colors.muted}>{t('home.start')}</Txt>
          <Button
            icon={Plus}
            label={t('forms.animalNew')}
            onPress={() => nav.navigate('Form', { form: 'animal' })}
          />
        </View>
      )}
      <Section title={t('home.welcome')}>
        <Stats
          items={[
            { label: t('home.milkToday'), value: `${f.number(data?.milkToday ?? 0)} L`, tone: 'info' },
            { label: t('home.animals'), value: f.number(data?.animals ?? 0) },
            { label: t('home.inMilk'), value: f.number(data?.lactating ?? 0) },
            { label: t('home.pregnant'), value: f.number(data?.pregnant ?? 0) },
          ]}
        />
        <Txt v="small" color={colors.muted}>
          {t('home.yesterday', { liters: f.number(data?.milkYesterday ?? 0) })}
        </Txt>
      </Section>
      <Section
        title={t('home.needsAttention')}
        action={
          !!alerts?.length && (
            <Pressable
              accessibilityRole="button"
              onPress={() => tabs.navigate('Alerts')}
              style={styles.link}>
              <Txt v="small" color={colors.primary}>
                {t('home.seeAll')} ({alerts.length})
              </Txt>
            </Pressable>
          )
        }>
        {alerts?.length === 0 && <Txt color={colors.muted}>{t('home.allClear')}</Txt>}
        {alerts?.slice(0, 3).map(a => <AlertRow key={a.key} alert={a} />)}
      </Section>
      <Section title={t('home.modules')}>
        <View style={styles.grid}>
          {MODULE_NAMES.map(name => {
            const { icon: Icon, color } = MODULES[name];
            return (
              <Pressable
                key={name}
                accessibilityRole="button"
                onPress={() => nav.navigate('Module', { module: name })}
                style={({ pressed }) => [styles.module, pressed && styles.pressed]}>
                <Icon size={28} color={color} />
                <Txt v="small" center>
                  {t(`modules.${name}`)}
                </Txt>
              </Pressable>
            );
          })}
        </View>
      </Section>
      {week?.some(d => d.liters > 0) && (
        <Section title={t('home.milkWeek')}>
          <BarChart
            series={[{ label: t('modules.milk'), color: colors.info }]}
            bars={week.map(d => ({
              key: d.date,
              label: t(`weekdays.${weekday(d.date)}`),
              values: [d.liters],
            }))}
          />
        </Section>
      )}
      <Section title={t('home.thisMonth')}>
        <Stats
          items={[
            { label: t('options.kind.income'), value: f.money(data?.income ?? 0), tone: 'good' },
            { label: t('options.kind.expense'), value: f.money(data?.expense ?? 0), tone: 'bad' },
          ]}
        />
      </Section>
    </Screen>
  );
}

export function ModuleScreen() {
  const { t } = useApp();
  const nav = useNav();
  const { module } = useParams<'Module'>();
  const { links, color } = MODULES[module];
  return (
    <Screen title={t(`modules.${module}`)}>
      <View style={styles.links}>
        {module === 'breeding' && (
          <Row
            icon={Beef}
            iconColor={color}
            title={t('tabs.herd')}
            onPress={() => nav.navigate('Tabs', { screen: 'Herd' } as never)}
          />
        )}
        {links.map(link => (
          <Row
            key={link.to}
            icon={link.icon}
            iconColor={color}
            title={t(`screens.${link.label}`)}
            onPress={() => nav.navigate(link.to as 'Sheds')}
          />
        ))}
      </View>
    </Screen>
  );
}

const ALERT_ICONS: Record<AlertKind, LucideIcon> = {
  heat: Heart,
  pregnancy_check: Heart,
  dry_off: Milk,
  calving: Beef,
  protocol: Syringe,
  health: Syringe,
  low_stock: Package,
  expiry: Package,
  service: Wrench,
  warranty: Wrench,
  invoice: Receipt,
  task: ClipboardList,
};

function AlertRow({ alert }: { alert: Alert }) {
  const { t, f } = useApp();
  const nav = useNav();
  const now = today();
  const { kind, targetId: id } = alert;
  const open = () => {
    if (kind === 'low_stock' || kind === 'expiry') {
      nav.navigate('StockItem', { id });
    } else if (kind === 'service' || kind === 'warranty') {
      nav.navigate('Asset', { id });
    } else if (kind === 'invoice') {
      nav.navigate('Invoice', { id });
    } else if (kind === 'task') {
      nav.navigate('Tasks');
    } else {
      nav.navigate('Animal', { id });
    }
  };
  const late = !!alert.date && alert.date < now;
  const detail =
    kind === 'protocol' ? t(`options.step.${alert.detail}`) : kind === 'low_stock' ? null : alert.detail;
  return (
    <Row
      icon={ALERT_ICONS[kind]}
      iconColor={late ? colors.danger : colors.primary}
      title={alert.subject}
      subtitle={[t(`alerts.${kind}`), detail].filter(Boolean).join(' · ')}
      badge={
        <Badge
          label={alert.date ? f.due(alert.date, now) : t('stock.low')}
          tone={late ? 'bad' : alert.date === now || !alert.date ? 'warn' : 'info'}
        />
      }
      onPress={open}
    />
  );
}

export function AlertsScreen() {
  const { t } = useApp();
  const now = today();
  const { data, failed } = useQuery(db => listAlerts(db, now), [now]);
  return (
    <Screen root fixed title={t('tabs.alerts')}>
      {failed ? (
        <Empty text={t('common.loadFailed')} />
      ) : (
        <List
          data={data}
          keyOf={a => a.key}
          empty={t('alerts.none')}
          render={a => <AlertRow alert={a} />}
        />
      )}
    </Screen>
  );
}

export function SettingsScreen() {
  const { db, t, settings } = useApp();
  const nav = useNav();
  const { run } = useAction();
  return (
    <Screen root title={t('tabs.settings')}>
      <ChipsField
        label={t('language.title')}
        options={[
          { value: 'en', label: t('language.en') },
          { value: 'ur', label: t('language.ur') },
        ]}
        value={settings.language}
        onChange={language => run(() => saveSettings(db, { language: language as 'en' | 'ur' }))}
      />
      <Section title={t('settings.farm')}>
        <Row
          icon={Warehouse}
          title={settings.farmName || t('settings.farm')}
          onPress={() => nav.navigate('Form', { form: 'farm' })}
        />
      </Section>
      <Section title={t('settings.data')}>
        <Row icon={Database} title={t('screens.backup')} onPress={() => nav.navigate('Backup')} />
        <Note text={t('settings.about')} />
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  start: { gap: space.m },
  link: { minHeight: 40, justifyContent: 'center' },
  links: { gap: space.s },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  module: {
    flexGrow: 1,
    flexBasis: '30%',
    minHeight: 96,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.s,
    padding: space.s,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.m,
  },
  pressed: { opacity: 0.6 },
});
