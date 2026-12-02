// Google Calendar, straight from the browser (no Folkhold server in between).
// Folkhold asks for one narrow permission (calendar.app.created): it makes its own calendar called "Folkhold"
// and can only see and change that calendar. Google's sign-in script is loaded only when this is connected or being connected.
// The sign-in token lasts about an hour and is only kept in memory.

import * as settings from './settings.js';
import { googleEventBody } from './calendar.js';

const CLIENT_ID = '1034482325220-5d2vg45895ar1erhlad456hsvs24fsir.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/calendar.app.created';
const API = 'https://www.googleapis.com/calendar/v3';
const CALENDAR_NAME = 'Folkhold';

let token = null; // { value, expires }
let scriptPromise = null;

export function isConnected() {
  const connection = settings.get('calendarConnection');
  return Boolean(connection && connection.type === 'google');
}

// Loads Google's sign-in script. Done ahead of time, because the sign-in window may only be opened straight from a tap.
export function preload() {
  if (window.google && window.google.accounts) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.onload = resolve;
      script.onerror = () => {
        scriptPromise = null;
        reject(new Error('script'));
      };
      document.head.append(script);
    });
  }
  return scriptPromise;
}

function requestToken(prompt) {
  const ask = () =>
    new Promise((resolve, reject) => {
      const fail = (code) => reject(Object.assign(new Error(code), { code }));
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPE,
        prompt,
        callback: (response) => {
          if (response.error) return fail(response.error);
          token = { value: response.access_token, expires: Date.now() + (Number(response.expires_in) || 3600) * 1000 };
          resolve(token.value);
        },
        error_callback: (problem) => fail((problem && problem.type) || 'popup'),
      });
      client.requestAccessToken(); // must run straight from a tap, so no waiting before it when the script is loaded
    });
  return window.google && window.google.accounts ? ask() : preload().then(ask);
}

async function getToken() {
  if (token && token.expires - Date.now() > 60000) return token.value;
  return requestToken('');
}

// Called when the person ticks "add to calendar" (a tap), so the sign-in is ready before saving.
export function warmUp() {
  if (isConnected()) getToken().catch(() => {});
}

async function call(method, url, body) {
  const value = await getToken();
  const response = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${value}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 401) token = null;
  if (!response.ok) throw Object.assign(new Error(`google ${response.status}`), { status: response.status });
  return response.status === 204 ? null : response.json();
}

async function makeCalendar() {
  const calendar = await call('POST', `${API}/calendars`, { summary: CALENDAR_NAME, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  const connection = settings.get('calendarConnection');
  await settings.set('calendarConnection', { ...connection, calendarId: calendar.id });
  return calendar.id;
}

// Signs in, makes the "Folkhold" calendar and remembers the connection.
export async function connect() {
  await requestToken('consent');
  const calendar = await call('POST', `${API}/calendars`, { summary: CALENDAR_NAME, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  await settings.set('calendarConnection', { type: 'google', calendarId: calendar.id });
}

export function disconnect() {
  if (token && window.google && window.google.accounts) window.google.accounts.oauth2.revoke(token.value, () => {});
  token = null;
}

// Google event ids: only the letters a–v and digits. This is the hex form of the text, so the same event always gets the same id.
function eventId(id) {
  return Array.from(new TextEncoder().encode(String(id))).map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Adds (or, if it is there already, updates) the event. Returns what is needed to remove it again.
export async function addEvent({ id, info, times, summary, description }) {
  const body = { ...googleEventBody({ info, times, summary, description }), id: eventId(id || crypto.randomUUID()) };
  let calendarId = settings.get('calendarConnection').calendarId;
  const send = async () => {
    try {
      return await call('POST', `${API}/calendars/${encodeURIComponent(calendarId)}/events`, body);
    } catch (error) {
      if (error.status === 409) return call('PUT', `${API}/calendars/${encodeURIComponent(calendarId)}/events/${body.id}`, body);
      throw error;
    }
  };
  try {
    await send();
  } catch (error) {
    if (error.status !== 404 && error.status !== 410) throw error; // the "Folkhold" calendar was deleted in Google: make it again
    calendarId = await makeCalendar();
    await send();
  }
  return { calendarId, id: body.id };
}

export async function removeEntry({ calendarId, id }) {
  try {
    await call('DELETE', `${API}/calendars/${encodeURIComponent(calendarId)}/events/${id}`);
  } catch (error) {
    if (error.status !== 404 && error.status !== 410) throw error;
  }
}
