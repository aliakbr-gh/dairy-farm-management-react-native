import React from 'react';
import { createRoot } from 'react-dom/client';
import App from '../App';
import { Database } from '../src/db/database';
import { loadSettings } from '../src/features/settings';
import { today } from '../src/utils/dates';
import { fillWithDemoData } from './demoData';
import { preview } from './stubs/files';
import { installFakeDrive } from './stubs/googleAuth';

declare global {
  interface Window {
    preview: typeof preview & { demo: () => Promise<void> };
  }
}

installFakeDrive();

// The same file that the Android app carries.
const font = new URL(
  '../android/app/src/main/res/font/jameel_noori_nastaleeq.ttf',
  import.meta.url,
).href;
const face = new FontFace('JameelNooriNastaleeq', `url(${font})`);
document.fonts.add(face);

// Keeps hold of the database the app opens, so the page can be filled with demo data.
let current: Database;
const subscribe = Database.prototype.subscribe;
Database.prototype.subscribe = function (listener) {
  if (current !== this) {
    current = this;
    // The app sets direction with a native style; in a browser the page has to carry it.
    const follow = async () => {
      document.documentElement.dir = (await loadSettings(this)).language === 'ur' ? 'rtl' : 'ltr';
    };
    subscribe.call(this, follow);
  }
  return subscribe.call(this, listener);
};
window.preview = Object.assign(preview, { demo: () => fillWithDemoData(current, today()) });

face.load().then(() => createRoot(document.getElementById('root')!).render(<App />));
