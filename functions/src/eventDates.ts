type TimestampLike = {toDate?: () => Date};

export function formatEventWhen(value: Record<string, unknown>) {
  const start = (value.startsAt as TimestampLike | undefined)?.toDate?.();
  if (!(start instanceof Date) || !Number.isFinite(start.getTime())) return '';
  const dateFormat = new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric'});
  const end = (value.endsAt as TimestampLike | undefined)?.toDate?.();
  if (value.allDay === true && end instanceof Date && end > start) {
    return `${dateFormat.format(start)} → ${dateFormat.format(new Date(end.getTime() - 1))}`;
  }
  const time = new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hour12: false}).format(start);
  return `${time} - ${dateFormat.format(start)}`;
}
