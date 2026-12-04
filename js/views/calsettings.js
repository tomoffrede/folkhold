// Settings → "Adding to calendar": the automatic tick for "You & …" events and how contact names look in calendar entries.

import { strings, t } from '../strings.js';
import * as settings from '../settings.js';
import { isConnected } from '../calprovider.js';
import { PLACES, STYLES, FORMS, JOINS, nameFor, joinNames, decorate, autoTick } from '../calnames.js';

const $ = (id) => document.getElementById(id);
const RUPAUL = { firstName: 'RuPaul', lastName: 'Charles' };
const BEN = { firstName: 'Ben', lastName: 'Fox' };
const CARA = { firstName: 'Cara', lastName: 'Diaz' };

const SELECTS = [
  { id: 'calset-place', key: 'calendarWithPlace', values: PLACES, label: (v) => strings[`calset.place.${v}`] },
  { id: 'calset-style', key: 'calendarWithStyle', values: STYLES, label: (v) => decorate(strings['calset.sample'], ['RuPaul Charles'], v) },
  { id: 'calset-form', key: 'calendarNameForm', values: FORMS, label: (v) => `${strings[`calset.form.${v}`]}: ${nameFor(RUPAUL, v)}` },
  { id: 'calset-join', key: 'calendarNameJoin', values: JOINS, label: (v) => joinNames(['RuPaul', 'Ben', 'Cara'], v) },
];

function preview() {
  const place = settings.get('calendarWithPlace');
  const form = settings.get('calendarNameForm');
  const names = [RUPAUL, BEN, CARA].map((person) => nameFor(person, form));
  const sample = strings['calset.sample'];
  if (place === 'none') return sample;
  if (place === 'description') return `${sample} · ${t('cal.with', { names: joinNames(names) })}`;
  return decorate(sample, names) + (place === 'auto' ? ` (${strings['calset.autoNote']})` : '');
}

function render() {
  $('calset-tick').checked = autoTick(isConnected());
  for (const { id, key, values, label } of SELECTS) {
    const select = $(id);
    select.replaceChildren(...values.map((value) => new Option(label(value), value)));
    select.value = settings.get(key);
  }
  $('calset-preview').textContent = preview();
}

export function initCalendarSettings() {
  $('calset-tick').addEventListener('change', (event) => settings.set('calendarTickTogether', event.target.checked));
  for (const { id, key } of SELECTS) {
    $(id).addEventListener('change', async (event) => {
      await settings.set(key, event.target.value);
      render();
    });
  }
  render();
  document.addEventListener('folkhold:data', render);
}
