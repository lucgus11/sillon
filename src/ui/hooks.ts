import { useEffect, useRef, useState } from 'react';

/** Rafraîchit à chaque image. */
export function useFrame<T>(read: () => T): T {
  const ref = useRef(read);
  ref.current = read;
  const [value, setValue] = useState(read);
  useEffect(() => {
    let id = requestAnimationFrame(function loop() {
      setValue(ref.current());
      id = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(id);
  }, []);
  return value;
}

/** Suit un pointeur (souris, doigt, stylet) jusqu'au relâchement. */
export function drag(e: React.PointerEvent, onMove: (dx: number, dy: number, ev: PointerEvent) => void, onEnd?: (moved: boolean) => void) {
  const { clientX, clientY, pointerId } = e;
  let moved = false;
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    const dx = ev.clientX - clientX, dy = ev.clientY - clientY;
    if (!moved && Math.hypot(dx, dy) < 4) return;
    moved = true;
    onMove(dx, dy, ev);
  };
  const up = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', up);
    onEnd?.(moved);
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
}

export const snapTo = (v: number, grid: number) => (grid ? Math.round(v / grid) * grid : v);
