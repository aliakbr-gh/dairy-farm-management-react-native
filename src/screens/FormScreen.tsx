import { usePreventRemove } from '@react-navigation/native';
import React, { useEffect, useState } from 'react';
import { useApp } from '../app/AppContext';
import { useNav, useParams } from '../app/routes';
import { Button } from '../ui/Button';
import { useAction, useFeedback } from '../ui/Feedback';
import { ChipsField, DateField, SelectField, TextField } from '../ui/Fields';
import { Empty, Note, Screen } from '../ui/Layout';
import { today } from '../utils/dates';
import { FORMS, type FieldSpec, type Values } from './forms';

type Loaded = Awaited<ReturnType<(typeof FORMS)[keyof typeof FORMS]>>;

/** Asks before leaving with unsaved changes. Call `leave` after saving to go back without asking. */
export function useLeaveGuard(dirty: boolean) {
  const { t } = useApp();
  const { confirm } = useFeedback();
  const navigation = useNav();
  const [leaving, setLeaving] = useState(false);
  usePreventRemove(dirty && !leaving, async ({ data }) => {
    const yes = await confirm({
      message: t('common.discardChanges'),
      action: t('common.discard'),
      danger: true,
    });
    if (yes) {
      navigation.dispatch(data.action);
    }
  });
  useEffect(() => {
    if (leaving) {
      navigation.goBack();
    }
  }, [leaving, navigation]);
  return () => setLeaving(true);
}

export function FormScreen() {
  const { db, t, settings } = useApp();
  const params = useParams<'Form'>();
  const { confirm } = useFeedback();
  const { run, busy } = useAction();
  const [form, setForm] = useState<Loaded>();
  const [values, setValues] = useState<Values>({});
  const [dirty, setDirty] = useState(false);
  const [failed, setFailed] = useState(false);
  const leave = useLeaveGuard(dirty);

  useEffect(() => {
    // Loaded once: a refresh while someone is typing would lose their input.
    FORMS[params.form]({ db, t, settings, params, today: today() }).then(
      loaded => {
        setForm(loaded);
        setValues(loaded.values);
      },
      () => setFailed(true),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!form) {
    return (
      <Screen title={failed ? '' : t('common.loading')}>
        {failed && <Empty text={t('common.loadFailed')} />}
      </Screen>
    );
  }

  const save = async () => {
    if (await run(() => form.save(values), t('common.saved'))) {
      leave();
    }
  };
  const remove = async () => {
    const message = form.removeMessage ?? t('common.deleteThis');
    if (
      (await confirm({ message, action: t('common.delete'), danger: true })) &&
      (await run(form.remove!, t('common.deleted')))
    ) {
      leave();
    }
  };

  return (
    <Screen
      title={form.title}
      footer={
        <>
          {form.remove && (
            <Button kind="dangerSoft" label={t('common.delete')} onPress={remove} disabled={busy} />
          )}
          <Button flex label={t('common.save')} onPress={save} busy={busy} />
        </>
      }>
      {form.note && <Note text={form.note} />}
      {form.fields
        .filter(field => !field.when || field.when(values))
        .map(field => (
          <FormField
            key={field.name}
            field={field}
            value={values[field.name] ?? null}
            onChange={value => {
              setValues(old => ({ ...old, [field.name]: value }));
              setDirty(true);
            }}
          />
        ))}
    </Screen>
  );
}

interface FormFieldProps {
  field: FieldSpec;
  value: string | number | null;
  onChange: (value: string | number | null) => void;
}

export function FormField({ field, value, onChange }: FormFieldProps) {
  const { t } = useApp();
  const common = {
    label: t(`fields.${field.label ?? field.name}`),
    hint: field.hint && t(`hints.${field.hint}`),
    required: field.required,
    onChange,
  };
  switch (field.type) {
    case 'chips':
      return <ChipsField {...common} options={field.options ?? []} value={value} />;
    case 'select':
      return <SelectField {...common} options={field.options ?? []} value={value} />;
    case 'date':
      return <DateField {...common} value={value as string | null} />;
    default:
      return (
        <TextField
          {...common}
          value={value == null ? '' : String(value)}
          numeric={field.type === 'number' || field.type === 'signed'}
          signed={field.type === 'signed'}
          multiline={field.type === 'note'}
          phone={field.type === 'phone'}
        />
      );
  }
}
