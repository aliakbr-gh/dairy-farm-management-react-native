import { Platform } from 'react-native';

export const colors = {
  background: '#F4F6F3',
  surface: '#FFFFFF',
  text: '#18251D',
  muted: '#5C6B62',
  border: '#DCE3DD',
  primary: '#17694A',
  primarySoft: '#E1F0E8',
  danger: '#B3261E',
  dangerSoft: '#FBE9E7',
  warning: '#8A5300',
  warningSoft: '#FFF1D9',
  info: '#1F5F8B',
  infoSoft: '#E3EFF7',
  onPrimary: '#FFFFFF',
  scrim: 'rgba(15, 25, 19, 0.45)',
} as const;

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24 } as const;
export const radius = { s: 8, m: 12, l: 16 } as const;
/** Smallest comfortable touch target. */
export const TOUCH = 48;

/** Registered in MainApplication.kt. The iOS project does not include the font yet. */
const URDU_FONT = Platform.OS === 'ios' ? undefined : 'JameelNooriNastaleeq';
/** Nastaleeq letters are small for their size, so Urdu is set larger than English. */
export const urduFont = (fontSize: number) => ({
  fontFamily: URDU_FONT,
  fontSize: Math.round(fontSize * 1.15),
});
