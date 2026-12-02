// Folkhold calendar relay: a small Supabase Edge Function.
// The browser cannot talk to calendar (CalDAV) servers directly, so this function passes one request through.
// It keeps NOTHING: no database, no files, no log lines with content. Each call is forgotten when it ends.
//
// Settings (Supabase → Edge Functions → Secrets):
//   MAIN_URL        the address of the MAIN Folkhold Supabase project (https://xxxx.supabase.co)
//   MAIN_KEY        the publishable key of the MAIN project (the same one the app uses; it is public by design)
//   ALLOWED_ORIGIN  the address of the app, e.g. https://tomoffrede.github.io
//
// Safety rules:
//  1. Only people signed in to Folkhold (checked with the main project) can use it.
//  2. Only https servers on a normal public address. Never private/internal addresses (so it cannot be misused to probe networks).
//  3. Redirects are followed only within the same site.
//  4. Requests are small (30 KB) and time out after 15 seconds.

const MAX_BODY = 30000;
const encoder = new TextEncoder();

function cors(env) {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || 'null',
    'Access-Control-Allow-Headers': 'content-type, x-folkhold-token',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function reply(env, status, body) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(env), 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

class Problem extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

// ---- Which servers are allowed ----

export function cleanHost(value) {
  const host = String(value || '').trim().toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host)) return null; // a plain name like caldav.example.com
  if (/^[0-9.]+$/.test(host)) return null; // no raw IP addresses
  if (/\.(local|localhost|internal|lan|home|corp|intranet)$/.test(host)) return null;
  return host;
}

function isPrivateAddress(ip) {
  const address = ip.toLowerCase();
  if (address.includes(':')) {
    return address === '::1' || address === '::' || /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(address) || address.startsWith('::ffff:');
  }
  const [a, b] = address.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

async function isPublic(host, env) {
  if (env.TEST_MODE) return true;
  if (typeof Deno === 'undefined' || !Deno.resolveDns) return true;
  for (const type of ['A', 'AAAA']) {
    try {
      const found = await Deno.resolveDns(host, type);
      if (found.some(isPrivateAddress)) return false;
    } catch {
      /* no record of this kind: fine */
    }
  }
  return true;
}

const site = (host) => host.split('.').slice(-2).join('.'); // infomaniak.com

// ---- Talking to the calendar server ----

async function dav(env, host, auth, method, path, headers, body) {
  const scheme = env.TEST_MODE ? 'http' : 'https';
  let url = new URL(path, `${scheme}://${host}`);
  for (let hop = 0; hop < 4; hop += 1) {
    const sameSite = url.host === host || url.host.endsWith(`.${site(host)}`);
    if (!sameSite || (!env.TEST_MODE && url.protocol !== 'https:')) throw new Problem('host');
    if (url.host !== host && !(await isPublic(url.host, env))) throw new Problem('host');
    let response;
    try {
      response = await fetch(url, { method, redirect: 'manual', headers: { Authorization: auth, ...headers }, body, signal: AbortSignal.timeout(15000) });
    } catch {
      throw new Problem('unreachable');
    }
    if ([301, 302, 307, 308].includes(response.status)) {
      const next = response.headers.get('location');
      if (!next) throw new Problem('failed');
      url = new URL(next, url);
      continue;
    }
    return response;
  }
  throw new Problem('failed');
}

// ---- Reading the server's XML answers (names in front of tags, like "d:href", are ignored) ----

const strip = (xml) => xml.replace(/<(\/?)[A-Za-z0-9_-]+:/g, '<$1').replace(/\s+xmlns(:[A-Za-z0-9_-]+)?="[^"]*"/g, '');
const all = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1]);
const first = (xml, tag) => (xml ? all(xml, tag)[0] ?? null : null);
const plain = (s) => (s == null ? null : s.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim());

function propfind(props) {
  return `<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop>${props}</d:prop></d:propfind>`;
}

async function ask(env, host, auth, path, depth, props) {
  const response = await dav(env, host, auth, 'PROPFIND', path, { Depth: depth, 'Content-Type': 'application/xml; charset=utf-8' }, propfind(props));
  if (response.status === 401 || response.status === 403) throw new Problem('login');
  return response;
}

const pathOf = (href, host, env) => {
  const url = new URL(href, `${env.TEST_MODE ? 'http' : 'https'}://${host}`);
  return url.pathname;
};

// Finds the person's calendars: [{ path, name }]
async function discover(env, host, auth) {
  let principal = null;
  for (const start of ['/', '/.well-known/caldav']) {
    const response = await ask(env, host, auth, start, '0', '<d:current-user-principal/>');
    if (response.status !== 207) continue;
    const href = plain(first(first(strip(await response.text()), 'current-user-principal'), 'href'));
    if (href) {
      principal = pathOf(href, host, env);
      break;
    }
  }
  if (!principal) throw new Problem('no_calendar');

  const homeResponse = await ask(env, host, auth, principal, '0', '<c:calendar-home-set/>');
  const homeHref = plain(first(first(strip(await homeResponse.text()), 'calendar-home-set'), 'href'));
  if (!homeHref) throw new Problem('no_calendar');
  const home = pathOf(homeHref, host, env);

  const listResponse = await ask(env, host, auth, home, '1', '<d:displayname/><d:resourcetype/><c:supported-calendar-component-set/>');
  const xml = strip(await listResponse.text());
  const calendars = [];
  for (const block of all(xml, 'response')) {
    const href = plain(first(block, 'href'));
    const type = first(block, 'resourcetype') || '';
    if (!href || !/<calendar[\s/>]/.test(type)) continue;
    const parts = first(block, 'supported-calendar-component-set');
    if (parts && !/name="VEVENT"/i.test(parts)) continue; // task lists etc.
    const path = pathOf(href, host, env);
    const name = plain(first(block, 'displayname')) || decodeURIComponent(path.split('/').filter(Boolean).pop() || 'Calendar');
    calendars.push({ path, name });
  }
  if (!calendars.length) throw new Problem('no_calendar');
  return calendars;
}

function entryPath(calendar, uid) {
  const base = String(calendar || '');
  if (!base.startsWith('/') || base.includes('..') || base.includes('//')) throw new Problem('bad_request');
  const file = String(uid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
  if (!file) throw new Problem('bad_request');
  return `${base.replace(/\/?$/, '/')}${file}.ics`;
}

async function put(env, host, auth, calendar, uid, ics) {
  if (typeof ics !== 'string' || !ics.startsWith('BEGIN:VCALENDAR') || ics.length > 20000) throw new Problem('bad_request');
  const response = await dav(env, host, auth, 'PUT', entryPath(calendar, uid), { 'Content-Type': 'text/calendar; charset=utf-8' }, ics);
  if (response.status === 401 || response.status === 403) throw new Problem('login');
  if (![200, 201, 204].includes(response.status)) throw new Problem('failed');
}

async function remove(env, host, auth, calendar, uid) {
  const response = await dav(env, host, auth, 'DELETE', entryPath(calendar, uid), {}, undefined);
  if (response.status === 401 || response.status === 403) throw new Problem('login');
  if (![200, 204, 404, 410].includes(response.status)) throw new Problem('failed');
}

// ---- Who may use this ----

async function signedIn(env, token) {
  if (env.TEST_MODE && token === 'test-token') return true;
  if (!token || !env.MAIN_URL || !env.MAIN_KEY) return false;
  try {
    const response = await fetch(`${env.MAIN_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: env.MAIN_KEY }, signal: AbortSignal.timeout(8000) });
    return response.ok;
  } catch {
    return false;
  }
}

function basic(username, password) {
  const bytes = encoder.encode(`${username}:${password}`);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `Basic ${btoa(binary)}`;
}

export async function handle(request, env) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env) });
  if (request.method !== 'POST') return reply(env, 405, { error: 'bad_request' });
  if (env.ALLOWED_ORIGIN && request.headers.get('origin') !== env.ALLOWED_ORIGIN) return reply(env, 403, { error: 'bad_request' });
  if (!(await signedIn(env, request.headers.get('x-folkhold-token')))) return reply(env, 401, { error: 'auth' });

  let input;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return reply(env, 413, { error: 'bad_request' });
    input = JSON.parse(raw);
  } catch {
    return reply(env, 400, { error: 'bad_request' });
  }

  try {
    const host = cleanHost(input.server) || (env.TEST_MODE && input.server);
    if (!host || !(await isPublic(host, env))) throw new Problem('host');
    if (typeof input.username !== 'string' || typeof input.password !== 'string' || !input.username || !input.password) throw new Problem('bad_request');
    const auth = basic(input.username, input.password);

    if (input.action === 'discover') return reply(env, 200, { calendars: await discover(env, host, auth) });
    if (input.action === 'put') {
      await put(env, host, auth, input.calendar, input.uid, input.ics);
      return reply(env, 200, { ok: true });
    }
    if (input.action === 'delete') {
      await remove(env, host, auth, input.calendar, input.uid);
      return reply(env, 200, { ok: true });
    }
    if (input.action === 'test') {
      // writes a tiny test entry and removes it again, so a missing write permission shows up now
      const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Folkhold//Test//EN\r\nBEGIN:VEVENT\r\nUID:folkhold-test@folkhold\r\nDTSTAMP:20200101T000000Z\r\nDTSTART;VALUE=DATE:20200101\r\nSUMMARY:Folkhold test\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
      await put(env, host, auth, input.calendar, 'folkhold-test', ics);
      await remove(env, host, auth, input.calendar, 'folkhold-test');
      return reply(env, 200, { ok: true });
    }
    throw new Problem('bad_request');
  } catch (error) {
    // Only a short code goes back; nothing about the request is logged.
    return reply(env, 200, { error: error instanceof Problem ? error.code : 'failed' });
  }
}

if (typeof Deno !== 'undefined' && Deno.serve) {
  Deno.serve((request) =>
    handle(request, {
      MAIN_URL: Deno.env.get('MAIN_URL'),
      MAIN_KEY: Deno.env.get('MAIN_KEY'),
      ALLOWED_ORIGIN: Deno.env.get('ALLOWED_ORIGIN'),
    }),
  );
}
