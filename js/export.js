// Download of all your data as one readable file (JSON). Nothing is sent anywhere: the file is made in your browser.

import * as store from './store.js';
import { getUsername } from './auth.js';

// The calendar password stays out of the export file (the file may end up anywhere).
function withoutSecrets(settings) {
  if (!settings.calendarConnection) return settings;
  const { password, ...connection } = settings.calendarConnection;
  return { ...settings, calendarConnection: connection };
}

export function buildExport() {
  return {
    app: 'Folkhold',
    note: 'Your data, decrypted in your browser. Contacts link to tags, notes and events by id (contactIds, tagIds).',
    exportedAt: new Date().toISOString(),
    username: getUsername(),
    contacts: store.list('contact'),
    notes: store.list('note'),
    events: store.list('event'),
    tags: store.list('tag'),
    settings: withoutSecrets(store.list('settings')[0] || {}),
  };
}

export function downloadExport() {
  const now = new Date();
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`; // today where you are
  const blob = new Blob([JSON.stringify(buildExport(), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `folkhold-data-${day}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
