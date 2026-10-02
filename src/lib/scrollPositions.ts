const positions = new Map<string, number>();

export function savedScrollPosition(key: string) {
  return positions.get(key) ?? 0;
}

export function saveScrollPosition(key: string, offset: number) {
  positions.set(key, Math.max(0, offset));
}
