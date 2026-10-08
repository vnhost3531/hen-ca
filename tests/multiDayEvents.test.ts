import {describe, expect, it} from 'vitest';
import {Timestamp} from 'firebase/firestore';
import {eventDayRange, eventDeadline, eventOccursOnDay, isMultiDayEvent, multiDayInput} from '../src/lib/multiDayEvents';
import {vietnamDayNumber} from '../src/lib/vietnamTime';
import {validateEvent} from '../src/lib/validation';
import {formatEventWhen} from '../functions/src/eventDates';

const input = {...multiDayInput(new Date(2026, 9, 31, 12), new Date(2026, 10, 2, 12)), title: 'Thu album', description: ''};
const event = {...input, startsAt: Timestamp.fromDate(input.startsAt), endsAt: Timestamp.fromDate(input.endsAt)};

describe('Lịch nhiều ngày không có giờ', () => {
  it('bao gồm ngày cuối và giữ đúng giờ Việt Nam qua tháng mới', () => {
    expect(input.startsAt.toISOString()).toBe('2026-10-30T17:00:00.000Z');
    expect(input.endsAt.toISOString()).toBe('2026-11-02T17:00:00.000Z');
    expect(eventDayRange(event).count).toBe(3);
    expect(validateEvent(input)).toEqual([]);
  });

  it('hiện trên ngày giữa và ngày cuối, dù không bắt đầu ở ngày đó', () => {
    expect(eventOccursOnDay(event, vietnamDayNumber(new Date('2026-11-01T12:00:00+07:00')))).toBe(true);
    expect(eventOccursOnDay(event, vietnamDayNumber(new Date('2026-11-02T23:59:59+07:00')))).toBe(true);
    expect(eventOccursOnDay(event, vietnamDayNumber(new Date('2026-11-03T00:00:00+07:00')))).toBe(false);
  });

  it('chỉ đến hạn sau khi ngày cuối đã kết thúc', () => {
    expect(eventDeadline(event)).toBe(new Date('2026-11-03T00:00:00+07:00').getTime());
    expect(eventDeadline(event)).toBeGreaterThan(new Date('2026-11-02T23:59:59+07:00').getTime());
  });

  it('từ chối thiếu ngày cuối, khoảng đảo ngược và khoảng chỉ một ngày', () => {
    expect(validateEvent({...input, endsAt: undefined}).length).toBeGreaterThan(0);
    expect(validateEvent({...input, endsAt: new Date(input.startsAt.getTime() - 86400000)}).length).toBeGreaterThan(0);
    expect(validateEvent({...input, endsAt: new Date(input.startsAt.getTime() + 86400000)}).length).toBeGreaterThan(0);
  });

  it('giữ lịch có giờ cũ ở đúng một ngày với mốc đến hạn cũ', () => {
    const timed = {startsAt: Timestamp.fromDate(new Date('2026-11-01T09:00:00+07:00'))};
    expect(isMultiDayEvent(timed)).toBe(false);
    expect(eventDayRange(timed).count).toBe(1);
    expect(eventDeadline(timed)).toBe(timed.startsAt.toMillis());
  });

  it('thông báo lịch nhiều ngày chỉ ghi khoảng ngày, lịch cũ vẫn có giờ', () => {
    expect(formatEventWhen(event)).toBe('31/10/2026 → 02/11/2026');
    expect(formatEventWhen({startsAt: Timestamp.fromDate(new Date('2026-11-01T09:00:00+07:00'))})).toBe('09:00 - 01/11/2026');
  });
});
