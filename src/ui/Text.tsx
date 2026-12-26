import React from 'react';
import { Text as RNText, type TextProps, type TextStyle } from 'react-native';
import { useApp } from '../app/AppContext';
import { colors } from './theme';

const VARIANTS = {
  title: { fontSize: 20, fontWeight: '700' },
  heading: { fontSize: 16, fontWeight: '700' },
  body: { fontSize: 16 },
  strong: { fontSize: 16, fontWeight: '600' },
  small: { fontSize: 14 },
  figure: { fontSize: 24, fontWeight: '700' },
} as const;

interface Props extends TextProps {
  v?: keyof typeof VARIANTS;
  color?: string;
  center?: boolean;
}

export function Txt({ v = 'body', color = colors.text, center, style, ...rest }: Props) {
  const { rtl } = useApp();
  const base = VARIANTS[v];
  const textStyle: TextStyle = {
    ...base,
    color,
    // Urdu letters reach further above and below the line.
    lineHeight: Math.round(base.fontSize * (rtl ? 1.7 : 1.35)),
    textAlign: center ? 'center' : 'auto',
    writingDirection: rtl ? 'rtl' : 'ltr',
  };
  return <RNText {...rest} style={[textStyle, style]} />;
}
