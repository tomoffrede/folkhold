// Events. An event looks like: { title?, details?, date, repeat?, kind? ('together'; no kind means "their life"), contactIds, createdAt, updatedAt? }.
// See dates.js for "date". Linked to several contacts like notes (see linked.js).

import * as store from './store.js';
import * as linked from './linked.js';
import { sortEvents, yearlyDate } from './dates.js';
import { entryFor, removeEntry } from './calprovider.js';
import * as settings from './settings.js';

const MANAGED = ['title', 'details', 'date', 'repeat', 'kind'];

export function listFor(contactId) {
  return sortEvents(linked.listOf('event', contactId));
}

// The contact's events plus their birthday (from the details) as a yearly event, so it shows up with the others.
export function listWithBirthday(contactId) {
  const list = linked.listOf('event', contactId);
  const b = (store.get('contact', contactId) || {}).birthday;
  if (b && b.month && b.day) list.push({ id: 'birthday', virtual: 'birthday', date: yearlyDate(b.month, b.day), birthYear: b.year || 0, contactIds: [contactId] });
  return sortEvents(list);
}

export function get(id) {
  return store.get('event', id);
}

export function create({ title, details, date, repeat, kind, contactIds }) {
  return linked.create('event', { title, details, date, repeat, kind: kind === 'together' ? 'together' : '' }, contactIds);
}

export function saveEdit(event, { title, details, date, repeat, kind }, originId, appliedIds) {
  return linked.saveEdit('event', event, MANAGED, { title, details, date, repeat, kind: kind === 'together' ? 'together' : '' }, originId, appliedIds);
}

export function addContacts(id, contactIds) {
  return linked.addContacts('event', id, contactIds);
}

// An event that was added to the connected calendar carries "calendar: { type, times }". When the event goes, its entry goes too.
export function problemWithCalendar() {
  document.dispatchEvent(new CustomEvent('folkhold:calendar-problem'));
}

async function dropEntry(event) {
  const mark = event && event.calendar;
  if (settings.get('calendarFollow') === false) return; // switched off in Settings: the calendar keeps its entry
  const entry = mark && entryFor(event.id, mark.type);
  if (!entry) return;
  try {
    await removeEntry(entry);
  } catch {
    problemWithCalendar();
  }
}

// Remembers (or, with null, forgets) that the event is in the connected calendar, with its times.
export async function markCalendar(id, value) {
  const event = store.get('event', id);
  if (!event) return;
  const { id: _id, calendar: _old, ...fields } = event;
  await store.update('event', id, value ? { ...fields, calendar: { type: value.type, ...(value.times ? { times: value.times } : {}) } } : fields);
}

export async function removeFromContacts(event, contactIds) {
  await linked.removeFromContacts('event', event, contactIds);
  if (!store.get('event', event.id)) await dropEntry(event);
}

export async function removeEverywhere(event) {
  await store.remove('event', event.id);
  await dropEntry(event);
}

export async function detachContact(contactId) {
  for (const event of linked.listOf('event', contactId)) await removeFromContacts(event, [contactId]);
}
