// "Add to calendar" for an event: a button on the event page, and a tick box on a new event.
// The choices are in a small pop-up: the calendar app on the phone, Google Calendar, or a downloaded file.

import { strings } from '../strings.js';
import { calendarInfo, calendarTexts, buildIcs, googleUrl, sendFile } from '../calendar.js';
import { resolveTimes, formatTime } from '../times.js';
import { openModal } from './modal.js';
import { showToast } from './toast.js';
import { isConnected, connection, addEvent, removeEntry, warmUp } from '../calprovider.js';
import { t } from '../strings.js';
import * as settings from '../settings.js';
import { decorate, joinNames, autoTick } from '../calnames.js';

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// The optional time of day (start and end fields with a help button). Returns { element, read }; read() gives the resolved times.
export function buildTimeBox() {
  const head = make('div', 'time-head');
  head.append(make('span', 'time-title', strings['cal.timeLabel']));
  const infoButton = make('button', 'time-info', 'i');
  infoButton.type = 'button';
  infoButton.setAttribute('aria-label', strings['cal.timeInfoLabel']);
  infoButton.setAttribute('aria-expanded', 'false');
  const help = make('div', 'time-help');
  help.hidden = true;
  for (const line of strings['cal.timeHelp'].split('\n')) help.append(make('p', '', line));
  infoButton.addEventListener('click', () => {
    help.hidden = !help.hidden;
    infoButton.setAttribute('aria-expanded', String(!help.hidden));
  });
  head.append(infoButton);
  const row = make('div', 'time-row');
  const makeInput = (placeholder, label) => {
    const field = make('label', 'time-field');
    field.append(make('span', 'time-label', label));
    const input = make('input');
    input.type = 'text';
    input.inputMode = 'text';
    input.autocomplete = 'off';
    input.autocapitalize = 'off';
    input.spellcheck = false;
    input.placeholder = placeholder;
    field.append(input);
    row.append(field);
    return input;
  };
  const startInput = makeInput(strings['cal.startPlaceholder'], strings['cal.start']);
  const endInput = makeInput(strings['cal.endPlaceholder'], strings['cal.end']);
  const reading = make('p', 'time-reading');
  reading.setAttribute('aria-live', 'polite');
  const show = (final) => {
    const r = resolveTimes(startInput.value, endInput.value);
    startInput.classList.toggle('is-invalid', r.error === 'start' && final);
    endInput.classList.toggle('is-invalid', r.error === 'end' && final);
    reading.classList.toggle('is-error', Boolean(r.error));
    if (r.none) reading.textContent = strings['cal.timeAllDay'];
    else if (r.error === 'start') reading.textContent = final ? strings['cal.timeErrStart'] : '';
    else if (r.error === 'end') reading.textContent = final ? strings['cal.timeErrEnd'] : '';
    else if (r.error === 'needStart') reading.textContent = strings['cal.timeNeedStart'];
    else {
      const range = `${formatTime(r.start)}–${formatTime(r.end)}${r.endNextDay ? ` ${strings['cal.nextDay']}` : ''}`;
      reading.textContent = r.defaultedEnd ? t('cal.timeReadingDefault', { range }) : range;
    }
    return r;
  };
  for (const input of [startInput, endInput]) {
    input.addEventListener('input', () => show(false));
    input.addEventListener('blur', () => show(true));
  }
  show(false);
  const element = make('div', 'time-box');
  element.append(head, help, row, reading);
  return { element, read: () => show(true) };
}

// values: { title, details, date, repeat }. Returns when the pop-up is closed.
// The calendar day(s) and the entry's title/description for an event.
function prepare({ values, fallback, names }) {
  // contact names go to a kSuite / CalDAV calendar (through the relay) only if switched on in Settings
  const hidden = isConnected() && connection().type === 'caldav' && !connection().includeNames;
  const place = settings.get('calendarWithPlace');
  const shown = hidden || place === 'none' ? [] : names;
  const withLine = shown.length && place !== 'title' ? t('cal.with', { names: joinNames(shown) }) : ''; // "With: Anna, Ben"
  const info = calendarInfo(values.date, values.repeat);
  return { info, texts: info ? calendarTexts({ title: values.title, details: values.details, fallback, withLine, decorate: shown.length && (values.title || values.details) ? (summary) => decorate(summary, shown) : null, // with no title the fallback ("Event with Anna") already names them
       place }) : null };
}

// Brings the calendar entry of an event that was added before up to date (after the event was edited). Same entry, so it is replaced.
export async function updateEntry({ id, values, fallback, names = [], times = null }) {
  if (!isConnected()) return null;
  const { info, texts } = prepare({ values, fallback, names });
  if (!info) return null;
  return addEvent({ id, info, times: info.start === info.end ? times : null, ...texts });
}

// onEntry(entry, times) is called when the event was added to the connected calendar (and onEntry(null) when that was undone).
export function openCalendarChooser({ id, values, fallback, names = [], direct = true, times = null, onEntry = null }) {
  const connected = isConnected();
  const { info, texts } = prepare({ values, fallback, names });
  if (!info) return Promise.resolve();
  // With a connected calendar the event is added at once (no pop-up). If that fails, the pop-up opens as usual.
  const addNow = async (times) => {
    const entry = await addEvent({ id, info, times, ...texts });
    if (onEntry) await onEntry(entry, times);
    showToast(strings['cal.added'], 8000, {
      label: strings['cal.undo'],
      run: () => {
        removeEntry(entry).catch(() => {});
        if (onEntry) onEntry(null);
      },
    });
  };
  if (direct && connected) {
    return addNow(times).catch(() => {
      showToast(strings['cal.addFailed']);
      return openCalendarChooser({ id, values, fallback, names, direct: false, onEntry });
    });
  }
  return new Promise((resolve) => {
    // iPhone Safari cancels a file download that has only just started if the page changes at the same moment
    // (which happens when this pop-up was opened by saving a new event), so the caller waits a moment after a download.
    let slow = false;
    const done = () => (slow ? setTimeout(resolve, 1500) : resolve());
    const panel = make('div', 'modal-panel calendar-choices');
    // Optional time of day (only for a single day)
    let timeBox = null;
    let readTimes = () => ({ none: true });
    if (info.start === info.end) {
      const built = buildTimeBox();
      timeBox = built.element;
      readTimes = built.read;
      panel.append(timeBox);
    }
    const choices = [
      ...(connected ? [['cal.direct', 'btn btn-primary', (times) => addNow(times)]] : []),
      ['cal.app', connected ? 'btn btn-secondary' : 'btn btn-primary', (times) => {
        slow = true; // see below
        sendFile(buildIcs({ id, info, times, ...texts }), texts.summary);
      }],
      ['cal.google', 'btn btn-secondary', (times) => window.open(googleUrl({ info, times, ...texts }), '_blank', 'noopener')],
    ];
    let dialog;
    const problem = make('p', 'form-error');
    problem.setAttribute('role', 'alert');
    problem.hidden = true;
    for (const [key, className, action] of choices) {
      const button = make('button', `${className} btn-small`, strings[key]);
      button.type = 'button';
      button.addEventListener('click', async () => {
        const times = readTimes();
        if (times.error) return; // the message under the time fields says what to fix
        try {
          await action(times);
        } catch {
          problem.textContent = strings['cal.addFailed'];
          problem.hidden = false;
          return;
        }
        dialog.close();
      });
      panel.append(button);
    }
    panel.append(problem);
    const cancel = make('button', 'link', strings['cal.cancel']);
    cancel.type = 'button';
    cancel.addEventListener('click', () => dialog.close());
    panel.append(cancel);
    dialog = openModal(panel, done);
  });
}

// The button on an existing event. getValues() gives the current { title, details, date, repeat }.
export function calendarButton({ getId, getValues, getFallback, getNames = () => [], onEntry = null }) {
  const wrap = make('div', 'calendar-add');
  const button = make('button', 'btn btn-secondary btn-small', strings['cal.add']);
  button.type = 'button';
  const hint = make('p', 'hint', strings['cal.needDay']);
  button.addEventListener('click', () => openCalendarChooser({ id: getId(), values: getValues(), fallback: getFallback(), names: getNames(), direct: false, onEntry }));
  wrap.append(button, hint);
  const refresh = () => {
    const ok = Boolean(calendarInfo(getValues().date, getValues().repeat));
    button.disabled = !ok;
    hint.hidden = ok;
  };
  refresh();
  return { element: wrap, refresh };
}

// The tick box on a new event. With a connected calendar the optional time fields appear under it once it is ticked
// (the event is then added without a pop-up).
export function calendarTick({ getValues }) {
  const label = make('label', 'check calendar-tick');
  const box = make('input');
  box.type = 'checkbox';
  let wanted = false; // what the person (or the default for "You & …" events) wants; the box also needs a usable date
  let touched = false; // the person ticked or unticked it themselves
  let lastKind = null;
  box.addEventListener('change', () => {
    touched = true;
    wanted = box.checked;
    if (box.checked) warmUp();
    refresh();
  });
  label.append(box, make('span', '', strings['cal.tick']));
  const hint = make('p', 'hint', strings['cal.needDay']);
  const wrap = make('div', 'calendar-add');
  const time = buildTimeBox();
  time.element.hidden = true;
  wrap.append(label, hint, time.element);
  function refresh() {
    const values = getValues();
    // Choosing "You & …" ticks the box by itself (if that is switched on in Settings); choosing "their life" unticks it again.
    if (values.kind !== lastKind) {
      lastKind = values.kind;
      if (!touched) {
        wanted = values.kind === 'together' && autoTick(isConnected());
        if (wanted) warmUp();
      }
    }
    const info = calendarInfo(values.date, values.repeat);
    box.disabled = !info;
    box.checked = wanted && Boolean(info);
    hint.hidden = Boolean(info);
    time.element.hidden = !(box.checked && isConnected() && info && info.start === info.end);
  }
  refresh();
  const resolved = () => (time.element.hidden ? null : time.read());
  const problemKeys = { start: 'cal.timeErrStart', end: 'cal.timeErrEnd', needStart: 'cal.timeNeedStart' };
  return {
    element: wrap,
    refresh,
    checked: () => box.checked,
    times: resolved,
    problem: () => {
      const r = resolved();
      return r && r.error ? strings[problemKeys[r.error]] : '';
    },
  };
}
