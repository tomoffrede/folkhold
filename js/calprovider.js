// The connected calendar, whichever kind it is: Google (direct) or kSuite / CalDAV (through the relay).
// The rest of the app only talks to this file.

import * as settings from './settings.js';
import * as gcal from './gcal.js';
import * as caldav from './caldav.js';

export const connection = () => settings.get('calendarConnection') || null;
export const isConnected = () => Boolean(connection());

// Called on the tap that ticks "add to calendar", so a Google sign-in is ready before saving.
export function warmUp() {
  const c = connection();
  if (c && c.type === 'google') gcal.warmUp();
}

// Adds the event; returns what is needed to take it out again.
export async function addEvent(args) {
  const c = connection();
  if (c.type === 'caldav') return { type: 'caldav', ...(await caldav.addEvent(args)) };
  return { type: 'google', ...(await gcal.addEvent(args)) };
}

export function removeEntry(entry) {
  return entry.type === 'caldav' ? caldav.removeEntry(entry) : gcal.removeEntry(entry);
}
