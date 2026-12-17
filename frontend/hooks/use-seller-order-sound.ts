'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export function useSellerOrderSound(orderIds: string[]) {
  const [enabled, setEnabled] = useState(false);
  const context = useRef<AudioContext | null>(null);
  const seen = useRef(new Set<string>());
  const key = orderIds.join('|');

  const beep = useCallback(async () => {
    const Audio = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Audio) throw new Error('Audio is not supported');
    if (!context.current || context.current.state === 'closed') context.current = new Audio();
    await context.current.resume();
    if (context.current.state !== 'running') throw new Error('Audio is blocked');
    const oscillator = context.current.createOscillator();
    const gain = context.current.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, context.current.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.18, context.current.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.current.currentTime + 0.22);
    oscillator.connect(gain);
    gain.connect(context.current.destination);
    oscillator.start();
    oscillator.stop(context.current.currentTime + 0.23);
  }, []);

  useEffect(() => {
    const ids = new Set(key ? key.split('|') : []);
    const fresh = [...ids].some((id) => !seen.current.has(id));
    if (enabled && fresh) void beep().catch(() => setEnabled(false));
    seen.current = ids;
  }, [key, enabled, beep]);

  useEffect(() => () => { void context.current?.close(); }, []);

  const toggle = async () => {
    if (enabled) {
      setEnabled(false);
      return;
    }
    await beep();
    setEnabled(true);
  };

  return { enabled, toggle };
}
