// kSuite / CalDAV calendars, through the relay (relay/index.ts): the browser cannot talk to calendar servers directly.
// Each call sends the request and the calendar login to the relay, which forwards it and keeps nothing.

import { supabase } from './db.js';
import * as settings from './settings.js';
import { buildIcs, entryId } from './calendar.js';
import { RELAY_URL } from './relayconfig.js';

export const relayReady = () => !RELAY_URL.includes('[');

function fail(code) {
  return Object.assign(new Error(code), { code });
}

async function relay(action, payload) {
  if (!relayReady()) throw fail('relay_missing');
  const { data } = await supabase.auth.getSession();
  const token = data && data.session ? data.session.access_token : '';
  let response;
  try {
    response = await fetch(`${RELAY_URL}/functions/v1/relay`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-folkhold-token': token },
      body: JSON.stringify({ action, ...payload }),
    });
  } catch {
    throw fail('unreachable');
  }
  let body = null;
  try {
    body = await response.json();
  } catch {
    /* not JSON */
  }
  if (!body) throw fail('failed');
  if (body.error) throw fail(body.error);
  return body;
}

const login = (connection) => ({ server: connection.server, username: connection.username, password: connection.password });

// The calendars of this login: [{ path, name }]
export async function discover(credentials) {
  return (await relay('discover', credentials)).calendars;
}

// Writes a tiny entry and removes it again, to be sure the login may add events.
export async function test(credentials, calendar) {
  await relay('test', { ...credentials, calendar });
}

export async function addEvent({ id, info, times, summary, description }) {
  const connection = settings.get('calendarConnection');
  const uid = entryId(id || crypto.randomUUID());
  const ics = buildIcs({ id: id || uid, info, times, summary, description });
  await relay('put', { ...login(connection), calendar: connection.calendar, uid, ics });
  return { calendar: connection.calendar, uid };
}

export async function removeEntry({ calendar, uid }) {
  await relay('delete', { ...login(settings.get('calendarConnection')), calendar, uid });
}
