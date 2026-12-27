import React, { useState, type ReactNode } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useApp } from '../app/AppContext';
import { addMonths, daysInMonth, monthOf, today, weekday } from '../utils/dates';
import { Button, IconButton } from './Button';
import { Calendar, Check, ChevronLeft, ChevronRight, X } from './icons';
import { Empty } from './Layout';
import { Sheet } from './Sheet';
import { Txt } from './Text';
import { colors, radius, space, TOUCH, urduFont } from './theme';

function Labelled({
  label,
  required,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <View style={styles.field}>
      <Txt v="small" color={colors.muted}>
        {label}
        {required ? ' *' : ''}
      </Txt>
      {children}
      {!!hint && (
        <Txt v="small" color={colors.muted}>
          {hint}
        </Txt>
      )}
    </View>
  );
}

interface InputProps {
  value: string;
  onChange: (value: string) => void;
  label: string;
  numeric?: boolean;
  signed?: boolean;
  multiline?: boolean;
  phone?: boolean;
  placeholder?: string;
}

/** A bare input. `label` is read by screen readers; visible labels come from TextField. */
export function Input({
  value,
  onChange,
  label,
  numeric,
  signed,
  multiline,
  phone,
  placeholder,
}: InputProps) {
  const { rtl } = useApp();
  // The decimal pad has no minus key, so signed amounts get the full keyboard.
  const keyboard = signed ? 'numbers-and-punctuation' : numeric ? 'decimal-pad' : 'default';
  return (
    <TextInput
      accessibilityLabel={label}
      value={value}
      onChangeText={onChange}
      keyboardType={phone ? 'phone-pad' : keyboard}
      multiline={multiline}
      placeholder={placeholder}
      placeholderTextColor={colors.muted}
      selectTextOnFocus={numeric}
      style={[styles.input, { textAlign: rtl ? 'right' : 'left' }, rtl && styles.urdu, multiline && styles.multiline]}
    />
  );
}

export function TextField({
  required,
  hint,
  ...input
}: InputProps & { required?: boolean; hint?: string }) {
  return (
    <Labelled label={input.label} required={required} hint={hint}>
      <Input {...input} />
    </Labelled>
  );
}

export interface Option<T extends string | number = string | number> {
  value: T;
  label: string;
}

interface ChipsProps<T extends string | number> {
  options: Option<T>[];
  value: T | null;
  onChange: (value: T) => void;
}

/** For a few short choices, all visible at once. */
export function Chips<T extends string | number>({ options, value, onChange }: ChipsProps<T>) {
  return (
    <View style={styles.chips}>
      {options.map(option => {
        const on = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={option.label}
            onPress={() => onChange(option.value)}
            style={[styles.chip, on && styles.chipOn]}>
            <Txt v="small" color={on ? colors.onPrimary : colors.text}>
              {option.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

export function ChipsField<T extends string | number>({
  label,
  required,
  hint,
  ...chips
}: ChipsProps<T> & { label: string; required?: boolean; hint?: string }) {
  return (
    <Labelled label={label} required={required} hint={hint}>
      <Chips {...chips} />
    </Labelled>
  );
}

interface SelectProps {
  label: string;
  options: Option[];
  value: string | number | null;
  onChange: (value: string | number | null) => void;
  required?: boolean;
  hint?: string;
}

/** For long lists such as animals or stock items. Lists over eight get a search box. */
export function SelectField({ label, options, value, onChange, required, hint }: SelectProps) {
  const { t } = useApp();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const selected = options.find(o => o.value === value);
  const shown = options.filter(o => o.label.toLowerCase().includes(search.trim().toLowerCase()));
  const choose = (next: string | number | null) => {
    onChange(next);
    setOpen(false);
    setSearch('');
  };
  return (
    <Labelled label={label} required={required} hint={hint}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selected?.label ?? t('common.notSet')}`}
        onPress={() => setOpen(true)}
        style={styles.picker}>
        <Txt color={selected ? colors.text : colors.muted} style={styles.fill}>
          {selected?.label ?? t('common.select')}
        </Txt>
      </Pressable>
      {open && (
        <Sheet title={label} onClose={() => setOpen(false)}>
          {options.length > 8 && (
            <Input
              label={t('common.search')}
              placeholder={t('common.search')}
              value={search}
              onChange={setSearch}
            />
          )}
          <FlatList
            data={required || value == null ? shown : [{ value: '', label: t('common.none') }, ...shown]}
            keyExtractor={o => String(o.value)}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={<Empty text={t('common.nothingFound')} />}
            renderItem={({ item }) => (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: item.value === value }}
                onPress={() => choose(item.value === '' ? null : item.value)}
                style={styles.option}>
                <Txt style={styles.fill}>{item.label}</Txt>
                {item.value === value && <Check size={20} color={colors.primary} />}
              </Pressable>
            )}
          />
        </Sheet>
      )}
    </Labelled>
  );
}

interface DateProps {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
  required?: boolean;
  hint?: string;
}

export function DateField({ label, value, onChange, required, hint }: DateProps) {
  const { t, f } = useApp();
  const [open, setOpen] = useState(false);
  return (
    <Labelled label={label} required={required} hint={hint}>
      <View style={styles.dateRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${value ? f.date(value) : t('common.notSet')}`}
          onPress={() => setOpen(true)}
          style={[styles.picker, styles.fill]}>
          <Txt color={value ? colors.text : colors.muted} style={styles.fill}>
            {value ? f.date(value) : t('common.select')}
          </Txt>
          <Calendar size={20} color={colors.muted} />
        </Pressable>
        {!!value && !required && (
          <IconButton icon={X} label={t('common.clear')} onPress={() => onChange(null)} />
        )}
      </View>
      {open && (
        <Sheet title={label} onClose={() => setOpen(false)}>
          <MonthGrid
            value={value ?? today()}
            onPick={date => {
              onChange(date);
              setOpen(false);
            }}
          />
        </Sheet>
      )}
    </Labelled>
  );
}

function MonthGrid({ value, onPick }: { value: string; onPick: (date: string) => void }) {
  const { t, f } = useApp();
  const [month, setMonth] = useState(monthOf(value));
  const [years, setYears] = useState(false);
  const blanks = weekday(`${month}-01`);
  const now = today();
  if (years) {
    const current = Number(month.slice(0, 4));
    const list = Array.from({ length: 28 }, (_, i) => Number(now.slice(0, 4)) + 2 - i);
    return (
      <View style={styles.grid}>
        {list.map(year => (
          <Pressable
            key={year}
            accessibilityRole="button"
            onPress={() => {
              setMonth(`${year}${month.slice(4)}`);
              setYears(false);
            }}
            style={[styles.year, year === current && styles.chipOn]}>
            <Txt color={year === current ? colors.onPrimary : colors.text}>{year}</Txt>
          </Pressable>
        ))}
      </View>
    );
  }
  return (
    <View>
      <MonthBar month={month} onChange={setMonth} onTitlePress={() => setYears(true)} />
      <View style={styles.grid}>
        {Array.from({ length: 7 }, (_, i) => (
          <Txt key={`w${i}`} v="small" center color={colors.muted} style={styles.weekday}
            numberOfLines={1} adjustsFontSizeToFit>
            {t(`weekdays.${i}`)}
          </Txt>
        ))}
        {Array.from({ length: blanks }, (_, i) => (
          <View key={`b${i}`} style={styles.day} />
        ))}
        {Array.from({ length: daysInMonth(month) }, (_, i) => {
          const date = `${month}-${String(i + 1).padStart(2, '0')}`;
          const on = date === value;
          return (
            <Pressable
              key={date}
              accessibilityRole="button"
              accessibilityLabel={f.date(date)}
              accessibilityState={{ selected: on }}
              onPress={() => onPick(date)}
              style={[styles.day, date === now && styles.dayToday, on && styles.chipOn]}>
              <Txt color={on ? colors.onPrimary : colors.text}>{i + 1}</Txt>
            </Pressable>
          );
        })}
      </View>
      <Button kind="secondary" label={t('common.today')} onPress={() => onPick(now)} />
    </View>
  );
}

export function MonthBar({
  month,
  onChange,
  onTitlePress,
}: {
  month: string;
  onChange: (month: string) => void;
  onTitlePress?: () => void;
}) {
  const { t, f, rtl } = useApp();
  return (
    <View style={styles.monthBar}>
      <IconButton
        icon={rtl ? ChevronRight : ChevronLeft}
        label={t('common.previousMonth')}
        onPress={() => onChange(addMonths(month, -1))}
      />
      <Pressable
        accessibilityRole={onTitlePress ? 'button' : undefined}
        disabled={!onTitlePress}
        onPress={onTitlePress}
        style={styles.monthTitle}>
        <Txt v="heading" center>
          {f.month(month)}
        </Txt>
      </Pressable>
      <IconButton
        icon={rtl ? ChevronLeft : ChevronRight}
        label={t('common.nextMonth')}
        onPress={() => onChange(addMonths(month, 1))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  field: { gap: space.xs },
  input: {
    minHeight: TOUCH,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.m,
    backgroundColor: colors.surface,
    paddingHorizontal: space.m,
    paddingVertical: space.s,
    fontSize: 16,
    color: colors.text,
  },
  urdu: { ...urduFont(16), paddingVertical: space.xs },
  multiline: { minHeight: 88, textAlignVertical: 'top' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  chip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: space.l,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  picker: {
    minHeight: TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.m,
    backgroundColor: colors.surface,
    paddingHorizontal: space.m,
  },
  option: {
    minHeight: TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  dateRow: { flexDirection: 'row', alignItems: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.m },
  weekday: { width: `${100 / 7}%`, paddingVertical: space.s },
  day: {
    width: `${100 / 7}%`,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.s,
  },
  dayToday: { backgroundColor: colors.primarySoft },
  year: {
    width: '25%',
    height: TOUCH,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.s,
  },
  monthBar: { flexDirection: 'row', alignItems: 'center' },
  monthTitle: { flex: 1, minHeight: 44, justifyContent: 'center' },
});
