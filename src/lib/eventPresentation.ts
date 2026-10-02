export const appointmentColors = {
  urgent: '#DC2626',
  soon: '#D97706',
  later: '#16A34A',
};

export function appointmentTimeColor(startsAt: Date, now = Date.now()) {
  const minutesUntil = (startsAt.getTime() - now) / 60000;
  if (minutesUntil < 20) return appointmentColors.urgent;
  if (minutesUntil < 60) return appointmentColors.soon;
  return appointmentColors.later;
}

export function nextAppointmentColorChangeAt(startsAt:Date,now=Date.now()){
  const time=startsAt.getTime();
  return [time-60*60_000,time-20*60_000,time].find(boundary=>boundary>now);
}
