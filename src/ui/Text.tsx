import React from 'react';
import { Text as RNText, type TextProps, type TextStyle } from 'react-native';
import { useApp } from '../app/AppContext';
import { colors, urduFont } from './theme';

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

/**
 * The Urdu font shrinks spaces beside its letters to nothing, so a number would touch the next word.
 * It has no quarter-width space (U+2005), so that one comes from the system font at full width.
 */
export const spaceNumbers = (text: string) =>
  text.replace(/(\d\u2069?) (?=[\u0600-\u06FF])|([\u0600-\u06FF:]) (?=\u2066?\d)/g, '$1$2\u2005');

export function Txt({ v = 'body', color = colors.text, center, style, children, ...rest }: Props) {
  const { rtl } = useApp();
  const base = VARIANTS[v];
  const textStyle: TextStyle = {
    ...base,
    ...(rtl && urduFont(base.fontSize)),
    color,
    // Nastaleeq words slope, so they need much more height than English.
    lineHeight: Math.round(base.fontSize * (rtl ? 2.1 : 1.35)),
    textAlign: center ? 'center' : 'auto',
    writingDirection: rtl ? 'rtl' : 'ltr',
  };
  return (
    <RNText {...rest} style={[textStyle, style]}>
      {rtl && typeof children === 'string' ? spaceNumbers(children) : children}
    </RNText>
  );
}
