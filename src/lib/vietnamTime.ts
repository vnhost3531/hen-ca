export const VIETNAM_TIME_ZONE = 'Asia/Ho_Chi_Minh';

const VIETNAM_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;

type VietnamParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function vietnamParts(value: Date): VietnamParts {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: VIETNAM_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find(item => item.type === type)?.value ?? 0);

  return {
    year: part('year'),
    month: part('month'),
    day: part('day'),
    hour: part('hour'),
    minute: part('minute'),
    second: part('second'),
  };
}

// Native pickers always display a Date in the device timezone. This creates a
// picker-only Date whose local fields mirror the current Vietnam wall clock.
export function instantToVietnamPickerDate(value: Date) {
  const p = vietnamParts(value);
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, value.getMilliseconds());
}

export function vietnamPickerDateAfterMonths(monthOffset: number, value = new Date()) {
  const p = vietnamParts(value);
  const targetMonth = p.month - 1 + monthOffset;
  const year = p.year + Math.floor(targetMonth / 12);
  const month = ((targetMonth % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(year, month, Math.min(p.day, lastDay), p.hour, p.minute, p.second, value.getMilliseconds());
}

// Picker fields are Vietnam wall-clock fields, not an instant in the device timezone.
export function vietnamPickerDateToInstant(value: Date) {
  return new Date(Date.UTC(
    value.getFullYear(),
    value.getMonth(),
    value.getDate(),
    value.getHours(),
    value.getMinutes(),
    value.getSeconds(),
    value.getMilliseconds()
  ) - VIETNAM_UTC_OFFSET_MS);
}

export function formatVietnamDate(value: Date) {
  return value.toLocaleDateString('vi-VN', {
    timeZone: VIETNAM_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function formatVietnamDayMonth(value: Date) {
  const parts = vietnamParts(value);
  return `${String(parts.day).padStart(2, '0')}/${String(parts.month).padStart(2, '0')}`;
}

export function formatVietnamWeekday(value: Date) {
  return value.toLocaleDateString('vi-VN', {
    timeZone: VIETNAM_TIME_ZONE,
    weekday: 'long',
  });
}

export function formatVietnamTime(value: Date) {
  return value.toLocaleTimeString('vi-VN', {
    timeZone: VIETNAM_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatVietnamDateTime(value: Date) {
  return value.toLocaleString('vi-VN', {
    timeZone: VIETNAM_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function vietnamDayNumber(value: Date) {
  const p = vietnamParts(value);
  return Date.UTC(p.year, p.month - 1, p.day) / 86400000;
}

export function startOfVietnamDay(value = new Date()) {
  const p = vietnamParts(value);
  return new Date(Date.UTC(p.year, p.month - 1, p.day) - VIETNAM_UTC_OFFSET_MS);
}
