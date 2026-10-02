export function isChatPanelRoute(pathname: string) {
  return pathname === '/chat/group'
    || pathname.includes('/direct/')
    || (pathname.endsWith('/chat') && pathname !== '/chat')
    || (pathname.startsWith('/projects/') && pathname.includes('/events/') && !pathname.endsWith('/events/new'));
}
