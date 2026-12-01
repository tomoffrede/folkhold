// Settings → "Calendar connection": connect or disconnect a kSuite / CalDAV calendar.
// The connection (server, username, app password) is saved in your encrypted settings record, like every other setting.
// (Creating events through the connection comes in a later step; this part only stores and shows the connection.)

import { strings, t } from '../strings.js';
import * as settings from '../settings.js';
import { openModal, confirmModal } from './modal.js';

const $ = (id) => document.getElementById(id);
export const SERVERS = ['sync.infomaniak.com']; // suggested servers; "Other" lets you type your own address
const OTHER = 'other';

// "https://caldav.example.com/path" or "caldav.example.com" → "caldav.example.com"; null when it is not a server address
export function cleanHost(text) {
  const host = String(text || '').trim().toLowerCase().replace(/^https?:\/\//, '').split(/[/?#]/)[0];
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host) ? host : null;
}

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function getConnection() {
  return settings.get('calendarConnection') || null;
}

function render() {
  const connection = getConnection();
  $('calconn-status').textContent = connection
    ? t('calconn.connected', { user: connection.username })
    : strings['calconn.none'];
  $('calconn-connect').hidden = Boolean(connection);
  $('calconn-disconnect').hidden = !connection;
  $('calconn-names-row').hidden = !connection;
  $('calconn-names').checked = Boolean(connection && connection.includeNames);
}

// The step-by-step instructions (used in a pop-up from Settings, and as expandable text inside the connect pop-up)
function helpContent(box) {
  box.append(make('p', '', strings['calconn.helpIntro']));
  const list = make('ol', 'calconn-steps');
  for (let i = 1; i <= 5; i += 1) list.append(make('li', '', strings[`calconn.help${i}`]));
  box.append(list);
  box.append(make('p', 'hint', strings['calconn.helpOther']));
}

function openHelp() {
  const panel = make('div', 'modal-panel calconn-panel');
  panel.append(make('h3', 'modal-title', strings['calconn.helpTitle']));
  helpContent(panel);
  const actions = make('div', 'modal-actions');
  const close = make('button', 'btn btn-secondary btn-small', strings['calconn.close']);
  close.type = 'button';
  actions.append(close);
  panel.append(actions);
  const dialog = openModal(panel);
  close.addEventListener('click', () => dialog.close());
}

function field(label, input) {
  const wrap = make('label', 'field');
  wrap.append(make('span', '', label), input);
  return wrap;
}

function openConnect() {
  const panel = make('form', 'modal-panel calconn-panel');
  panel.noValidate = true;
  const head = make('h3', 'modal-title', strings['calconn.caldavTitle']);

  const server = make('select', 'cond-select');
  SERVERS.forEach((host) => server.append(new Option(host, host)));
  server.append(new Option(strings['calconn.serverOther'], OTHER));
  const own = make('input');
  own.type = 'text';
  own.inputMode = 'url';
  own.autocomplete = 'off';
  own.autocapitalize = 'none';
  own.spellcheck = false;
  const ownField = field(strings['calconn.serverHost'], own);
  ownField.hidden = true;
  server.addEventListener('change', () => {
    ownField.hidden = server.value !== OTHER;
    if (!ownField.hidden) own.focus();
  });
  const user = make('input');
  user.type = 'text';
  user.autocomplete = 'off';
  user.autocapitalize = 'characters';
  user.spellcheck = false;
  const pass = make('input');
  pass.type = 'password';
  pass.autocomplete = 'off';

  const info = make('button', 'time-info calconn-i', 'i');
  info.type = 'button';
  info.setAttribute('aria-label', strings['calconn.infoLabel']);
  info.setAttribute('aria-expanded', 'false');
  const help = make('div', 'calconn-help');
  help.hidden = true;
  helpContent(help);
  info.addEventListener('click', () => {
    help.hidden = !help.hidden;
    info.setAttribute('aria-expanded', String(!help.hidden));
  });

  const warning = make('div', 'calconn-warning');
  warning.append(make('strong', '', strings['calconn.warnTitle']), make('p', '', strings['calconn.warn1']), make('p', '', strings['calconn.warn2']), make('p', '', strings['calconn.warn3']));
  const agreeLabel = make('label', 'calconn-agree');
  const agree = make('input');
  agree.type = 'checkbox';
  agreeLabel.append(agree, make('span', '', strings['calconn.agree']));

  const error = make('p', 'form-error');
  error.setAttribute('role', 'alert');
  error.hidden = true;
  const actions = make('div', 'modal-actions');
  const save = make('button', 'btn btn-primary btn-small', strings['calconn.save']);
  save.type = 'submit';
  const cancel = make('button', 'btn btn-secondary btn-small', strings['settings.tagCancel']);
  cancel.type = 'button';
  actions.append(save, cancel);
  panel.append(head, field(strings['calconn.server'], server), ownField, field(strings['calconn.user'], user), field(strings['calconn.pass'], pass), info, help, warning, agreeLabel, error, actions);

  const dialog = openModal(panel);
  cancel.addEventListener('click', () => dialog.close());
  panel.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fail = (key) => {
      error.textContent = strings[key];
      error.hidden = false;
    };
    const host = server.value === OTHER ? cleanHost(own.value) : server.value;
    if (!host) return fail('calconn.errServer');
    if (!user.value.trim() || !pass.value) return fail('calconn.errFields');
    if (!agree.checked) return fail('calconn.errAgree');
    save.disabled = true;
    try {
      await settings.set('calendarConnection', { type: 'caldav', server: host, username: user.value.trim(), password: pass.value, includeNames: false });
      dialog.close();
      render();
    } catch (problem) {
      save.disabled = false;
      error.textContent = problem.message;
      error.hidden = false;
    }
  });
  user.focus();
}

async function disconnect() {
  const yes = await confirmModal({ text: strings['calconn.disconnectAsk'], yes: strings['calconn.disconnect'], no: strings['settings.tagCancel'] });
  if (!yes) return;
  await settings.set('calendarConnection', null);
  render();
}

export function initCalendarConnection() {
  $('calconn-connect').addEventListener('click', openConnect);
  $('calconn-disconnect').addEventListener('click', disconnect);
  $('calconn-info').addEventListener('click', openHelp);
  $('calconn-names').addEventListener('change', async (event) => {
    const connection = getConnection();
    if (!connection) return;
    await settings.set('calendarConnection', { ...connection, includeNames: event.target.checked });
    render();
  });
  render();
  document.addEventListener('folkhold:data', render);
}
