const selectedDates = new Map<string, number>();

export function savedProjectFilterDate(projectId: string) {
  return selectedDates.get(projectId);
}

export function saveProjectFilterDate(projectId: string, value: Date) {
  selectedDates.set(projectId, value.getTime());
}
