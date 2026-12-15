'use client';

import Image from 'next/image';
import { type AnimationEvent, useCallback, useEffect, useRef, useState } from 'react';
import styles from './logo-splash.module.css';

const SESSION_KEY = 'localkart-splash-seen';
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
// 1.2s logo + 0.3s fade, plus a short grace period if CSS events are missed.
const FALLBACK_MS = 1700;

export function LogoSplash() {
  const [visible, setVisible] = useState(false);
  const checkedSession = useRef(false);
  const fallback = useRef<number | null>(null);

  const hide = useCallback(() => {
    if (fallback.current !== null) {
      window.clearTimeout(fallback.current);
      fallback.current = null;
    }
    setVisible(false);
  }, []);

  useEffect(() => {
    // The effect is replayed in development Strict Mode; only claim the session once.
    if (checkedSession.current) return;
    checkedSession.current = true;

    if (navigator.webdriver === true || window.matchMedia?.(REDUCED_MOTION)?.matches) return;

    try {
      const storage = window.sessionStorage;
      if (storage.getItem(SESSION_KEY) !== null) return;
      storage.setItem(SESSION_KEY, '1');
    } catch {
      // Storage can be unavailable (for example, in a restricted browser context).
      return;
    }

    setVisible(true);
  }, []);

  useEffect(() => {
    if (!visible) return;

    const motion = window.matchMedia?.(REDUCED_MOTION);
    if (motion?.matches) {
      hide();
      return;
    }

    const onMotionChange = (event: MediaQueryListEvent) => {
      if (event.matches) hide();
    };

    // Also remove the overlay if CSS animations are unavailable or their event is missed.
    fallback.current = window.setTimeout(hide, FALLBACK_MS);
    motion?.addEventListener?.('change', onMotionChange);

    return () => {
      if (fallback.current !== null) {
        window.clearTimeout(fallback.current);
        fallback.current = null;
      }
      motion?.removeEventListener?.('change', onMotionChange);
    };
  }, [visible, hide]);

  const onOverlayAnimationEnd = (event: AnimationEvent<HTMLDivElement>) => {
    // The logo finishes earlier; only the overlay's own fade-out dismisses it.
    if (event.target === event.currentTarget) hide();
  };

  if (!visible) return null;

  return (
    <div
      className={styles.splash}
      data-testid="logo-splash"
      aria-hidden="true"
      onAnimationEnd={onOverlayAnimationEnd}
    >
      <Image
        className={styles.logo}
        src="/icon-512.png"
        alt=""
        width={512}
        height={512}
        unoptimized
        priority
      />
    </div>
  );
}
