// How contact names appear in calendar entries (the choices are in Settings → Adding to calendar).

import { t } from './strings.js';
import * as settings from './settings.js';

export const PLACES = ['auto', 'title', 'description', 'none'];
export const STYLES = ['paren-with', 'paren', 'dash-with', 'dash', 'prefix'];
export const FORMS = ['full', 'first', 'short', 'nick'];
export const JOINS = ['comma', 'and', 'amp'];

// One contact's name: full "Anna Lee", first "Anna" (or the nickname), short "Anna L.", nick "Annie" (or the first name).
export function nameFor(contact, form = settings.get('calendarNameForm')) {
  const { firstName = '', lastName = '', nickname = '' } = contact;
  const whole = [firstName, lastName].filter(Boolean).join(' ') || nickname;
  if (form === 'first') return firstName || nickname || lastName;
  if (form === 'short') return firstName && lastName ? `${firstName} ${[...lastName][0]}.` : whole;
  if (form === 'nick') return nickname || firstName || lastName;
  return whole;
}

// "Anna", "Anna, Ben", "Anna, Ben and Cara", "Anna, Ben & Cara"
export function joinNames(names, join = settings.get('calendarNameJoin')) {
  if (names.length < 2 || join === 'comma') return names.join(', ');
  const last = join === 'amp' ? '&' : t('cal.and');
  return `${names.slice(0, -1).join(', ')} ${last} ${names[names.length - 1]}`;
}

// Puts the names into a title in the chosen style: "Dinner (with Anna)", "Dinner (Anna)", "Dinner – with Anna", "Dinner – Anna", "Anna: Dinner"
export function decorate(summary, names, style = settings.get('calendarWithStyle'), join = settings.get('calendarNameJoin')) {
  const joined = joinNames(names, join);
  const withText = t('cal.withTitle', { names: joined });
  if (style === 'paren') return `${summary} (${joined})`;
  if (style === 'dash-with') return `${summary} – ${withText}`;
  if (style === 'dash') return `${summary} – ${joined}`;
  if (style === 'prefix') return `${joined}: ${summary}`;
  return `${summary} (${withText})`;
}

// Settings that are switched on or off for everyone: is "Add to calendar" ticked by itself for "You & …" events?
// Until you decide, it follows whether a calendar is connected.
export function autoTick(connected) {
  const saved = settings.get('calendarTickTogether');
  return saved === null || saved === undefined ? Boolean(connected) : Boolean(saved);
}
