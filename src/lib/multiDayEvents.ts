import type {ProjectEvent} from './types';
import {formatVietnamDate, startOfVietnamDay, vietnamDayNumber, vietnamPickerDateToInstant} from './vietnamTime';

const DAY_MS = 86_400_000;
type EventDates = Pick<ProjectEvent, 'startsAt' | 'endsAt' | 'allDay'>;

export function isMultiDayEvent(event: EventDates) {
  return event.allDay === true && !!event.endsAt && event.endsAt.toMillis() > event.startsAt.toMillis();
}

export function eventDayRange(event: EventDates) {
  const first = vietnamDayNumber(event.startsAt.toDate());
  const last = isMultiDayEvent(event) ? vietnamDayNumber(new Date(event.endsAt!.toMillis() - 1)) : first;
  return {first, last, count: last - first + 1};
}

export function eventOccursOnDay(event: EventDates, day: number) {
  const {first, last} = eventDayRange(event);
  return day >= first && day <= last;
}

export function eventDeadline(event: EventDates) {
  return isMultiDayEvent(event) ? event.endsAt!.toMillis() : event.startsAt.toMillis();
}

export function eventDateLabel(event: EventDates) {
  return isMultiDayEvent(event)
    ? `${formatVietnamDate(event.startsAt.toDate())} → ${formatVietnamDate(new Date(event.endsAt!.toMillis() - 1))}`
    : formatVietnamDate(event.startsAt.toDate());
}

// The selected last day is inclusive; storage uses the following midnight.
export function multiDayInput(first: Date, last: Date) {
  const startsAt = startOfVietnamDay(vietnamPickerDateToInstant(first));
  const endsAt = new Date(startOfVietnamDay(vietnamPickerDateToInstant(last)).getTime() + DAY_MS);
  return {startsAt, endsAt, allDay: true as const};
}
