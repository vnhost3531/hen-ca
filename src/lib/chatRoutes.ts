export function isChatPanelRoute(pathname: string) {
  return pathname.startsWith('/projects/') && pathname.includes('/events/') && !pathname.endsWith('/events/new');
}
