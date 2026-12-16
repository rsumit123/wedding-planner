import { useEffect, useState } from 'react';

export type Route = { kind: 'public' } | { kind: 'invite'; token: string } | { kind: 'planner' };

export function parseRoute(pathname: string): Route {
  const path = pathname.replace(/\/+$/, '') || '/';
  const invite = /^\/i\/([A-Za-z0-9_-]{6,64})$/.exec(path);
  if (invite) return { kind: 'invite', token: invite[1] };
  if (path === '/planner') return { kind: 'planner' };
  return { kind: 'public' };
}

const listeners = new Set<() => void>();

export function navigate(path: string) {
  if (window.location.pathname !== path) window.history.pushState({}, '', path);
  window.scrollTo(0, 0);
  listeners.forEach((listener) => listener());
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.pathname));
  useEffect(() => {
    const update = () => setRoute(parseRoute(window.location.pathname));
    listeners.add(update);
    window.addEventListener('popstate', update);
    return () => { listeners.delete(update); window.removeEventListener('popstate', update); };
  }, []);
  return route;
}

export const inviteUrl = (token: string) => `https://wedding.skdev.one/i/${token}`;
