import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { MandapHandle, Quality } from './MandapScene';

/** Decide up-front whether this device should even try the 3D scene. */
export function sceneSupport(): { ok: boolean; quality: Quality } {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return { ok: false, quality: 'low' };
  if (import.meta.env.MODE === 'test') return { ok: false, quality: 'low' };
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return { ok: false, quality: 'low' };
  try {
    const probe = document.createElement('canvas');
    if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) return { ok: false, quality: 'low' };
  } catch { return { ok: false, quality: 'low' }; }
  const nav = navigator as Navigator & { deviceMemory?: number };
  const memory = nav.deviceMemory ?? 4;
  const cores = nav.hardwareConcurrency ?? 4;
  if (memory < 2 || cores < 3) return { ok: false, quality: 'low' };
  const small = window.innerWidth < 760;
  // Phones start at medium (antialiased); the in-scene watchdog steps down if frames drop.
  return { ok: true, quality: memory >= 6 && cores >= 6 && !small ? 'high' : memory < 4 ? 'low' : 'medium' };
}

type Props = { progress: MutableRefObject<number>; celebrate: number };

export function MandapStage({ progress, celebrate }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<MandapHandle | null>(null);
  const [mode, setMode] = useState<'static' | 'loading' | 'live'>('static');

  useEffect(() => {
    const support = sceneSupport();
    if (!support.ok || !host.current) return;
    let cancelled = false;
    setMode('loading');
    import('./MandapScene')
      .then(({ createMandapScene }) => {
        if (cancelled || !host.current) return;
        handle.current = createMandapScene(host.current, {
          quality: support.quality,
          getProgress: () => progress.current,
          // Watchdog: a phone that can't keep up gets the still backdrop instead.
          onTooSlow: () => { handle.current?.dispose(); handle.current = null; setMode('static'); },
          onFirstFrame: () => setMode('live'),
        });
      })
      .catch(() => setMode('static'));
    return () => { cancelled = true; handle.current?.dispose(); handle.current = null; };
  }, [progress]);

  useEffect(() => { if (celebrate) handle.current?.celebrate(); }, [celebrate]);

  return (
    <div className={`mandap-stage is-${mode}`} aria-hidden="true">
      <div className="mandap-static">
        <span className="ms-glow" />
        <span className="ms-canopy" />
        <span className="ms-pillar left" />
        <span className="ms-pillar right" />
        <span className="ms-lights" />
        <span className="ms-floor" />
      </div>
      <div ref={host} className="mandap-canvas" />
      <div className="mandap-vignette" />
    </div>
  );
}
