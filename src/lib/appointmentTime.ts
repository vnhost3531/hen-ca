const EARLIEST_APPOINTMENT_MINUTE = 8 * 60 + 30;
const LATEST_APPOINTMENT_MINUTE = 19 * 60 + 30;

export function normalizeAppointmentHour(hour: number) {
  return hour >= 1 && hour <= 7 ? hour + 12 : hour;
}

export function isAppointmentTimeAllowed(hour: number, minute: number) {
  const time = hour * 60 + minute;
  return time >= EARLIEST_APPOINTMENT_MINUTE && time <= LATEST_APPOINTMENT_MINUTE;
}
