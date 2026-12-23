export type Route =
  | { name: 'home' }
  | { name: 'import'; sessionId: string }
  | { name: 'import-mixed'; sessionId: string }
  | { name: 'scanner'; sessionId: string }
  | { name: 'cashier'; sessionId: string }
  | { name: 'batch'; sessionId: string }
  | { name: 'dashboard'; sessionId: string }
  | { name: 'export'; sessionId: string }
  | { name: 'search' }
  | { name: 'resent' }
  | { name: 'settings' };

export function parseHashRoute(hash: string): Route {
  const cleaned = hash.replace(/^#/, '').split('?')[0] || '/';
  if (cleaned === '/' || cleaned === '') return { name: 'home' };
  if (cleaned === '/search') return { name: 'search' };
  if (cleaned === '/resent') return { name: 'resent' };
  if (cleaned === '/settings') return { name: 'settings' };

  const m = cleaned.match(
    /^\/sessions\/([a-zA-Z0-9_-]+)\/(import-mixed|import|scanner|cashier|batch|dashboard|export)$/
  );
  if (m) {
    const sessionId = m[1];
    const action = m[2] as
      | 'import'
      | 'import-mixed'
      | 'scanner'
      | 'cashier'
      | 'batch'
      | 'dashboard'
      | 'export';
    return { name: action, sessionId } as Route;
  }

  return { name: 'home' };
}

export function routeToPath(route: Route): string {
  switch (route.name) {
    case 'home':
      return '/';
    case 'search':
      return '/search';
    case 'resent':
      return '/resent';
    case 'settings':
      return '/settings';
    case 'import':
      return `/sessions/${route.sessionId}/import`;
    case 'import-mixed':
      return `/sessions/${route.sessionId}/import-mixed`;
    case 'scanner':
      return `/sessions/${route.sessionId}/scanner`;
    case 'cashier':
      return `/sessions/${route.sessionId}/cashier`;
    case 'batch':
      return `/sessions/${route.sessionId}/batch`;
    case 'dashboard':
      return `/sessions/${route.sessionId}/dashboard`;
    case 'export':
      return `/sessions/${route.sessionId}/export`;
  }
}

export function navigate(route: Route): void {
  const path = routeToPath(route);
  if (window.location.hash !== `#${path}`) {
    window.location.hash = `#${path}`;
  }
}
