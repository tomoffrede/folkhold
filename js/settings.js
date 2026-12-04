// Your settings: one small encrypted record, saved like any other item.
// get('contactSort') reads a setting (with its default); set('contactSort', 'last') saves one.

import * as store from './store.js';
import { setOrderProvider } from './datewords.js';

const DEFAULTS = {
  contactSort: 'first', // 'first' = by first name, 'last' = by last name, 'met' = by when you last met
  contactMetOrder: 'recent', // with 'met': 'recent' = most recently met first, 'oldest' = longest ago first
  showLastMet: true, // show "Last met: ..." on a contact's page
  hiddenFields: [], // detail buttons not offered: 'emails', 'phones', 'addresses', 'handles', 'birthday', 'met'
  dateOrder: 'dmy', // 'dmy' = day first (5/3 is 5 March), 'mdy' = month first, US style (5/3 is 3 May)
  showPriority: true, // show the priority choice when writing a note
  tourVisits: 0, // how many visits showed the "take the tour" card on Home
  tourDone: false, // the tour was opened or its card dismissed
  calendarTickTogether: null, // null = tick "Add to calendar" by itself for "You & …" events when a calendar is connected; true/false = your choice
  calendarWithPlace: 'auto', // contact names in calendar entries: 'auto' (title, else description), 'title', 'description', 'none'
  calendarWithStyle: 'paren-with', // 'paren-with' (Dinner (with Anna)), 'paren', 'dash-with', 'dash', 'prefix'
  calendarNameForm: 'full', // 'full', 'first', 'short' (Anna L.), 'nick'
  calendarNameJoin: 'comma', // 'comma', 'and', 'amp'
  calendarFollow: true, // editing or deleting an event also changes or removes its calendar entry
  calendarConnection: null, // { type: 'caldav', server, username, password, includeNames } once a calendar is connected
};

let queue = Promise.resolve(); // saves run one after the other, so the record is never created twice

// There is normally one settings record. If two devices each made one, they are read together (the newer wins).
function records() {
  return store.list('settings').sort((a, b) => store.version(a.id).localeCompare(store.version(b.id)));
}

function current() {
  const list = records();
  if (!list.length) return null;
  const merged = Object.assign({}, ...list.map(({ id, ...fields }) => fields));
  return { ...merged, id: list[0].id };
}

const local = {}; // a choice that is being saved already counts

export function get(key) {
  if (key in local) return local[key];
  const item = current();
  return item && item[key] !== undefined ? item[key] : DEFAULTS[key];
}

async function write(key, value) {
  const item = current();
  if (!item) {
    await store.add('settings', { [key]: value });
    return;
  }
  const { id, ...fields } = item;
  await store.update('settings', id, { ...fields, [key]: value });
  // Any extra record (made on another device) is now merged into this one, so it is removed.
  for (const other of records().filter((record) => record.id !== id)) await store.remove('settings', other.id).catch(() => {});
}

export function set(key, value) {
  local[key] = value;
  const run = queue.then(async () => {
    try {
      await write(key, value);
    } catch (error) {
      if (!error.conflict) throw error;
      await write(key, value); // the newest settings are loaded now: once more
    }
  });
  queue = run.catch(() => {}); // a failed save must not block the next one
  const done = () => {
    if (local[key] === value) delete local[key];
  };
  run.then(done, done);
  return run;
}

setOrderProvider(() => get('dateOrder')); // the date reader (dates.js) asks here how to read numbers like 5/3/2024
