import { type TouchEvent, useRef } from "react";

/** Vízszintes, egyujjas lapozás; a függőleges görgetés és a nagyítás a böngészőé marad. */
export function useCalendarSwipe(onStep: (direction: 1 | -1) => void, enabled = true) {
  const gesture = useRef<{ x: number; y: number; at: number } | null>(null);
  const suppressClickUntil = useRef(0);
  const clear = () => {
    gesture.current = null;
  };
  return {
    onTouchStart: (event: TouchEvent<HTMLElement>) => {
      const target = event.target;
      if (!enabled || event.touches.length !== 1 || document.querySelector("dialog[open]")) {
        clear();
        return;
      }
      if (
        target instanceof Element &&
        target.closest("input,select,textarea,a,[contenteditable],.cal-toolbar,.cal-legend")
      ) {
        clear();
        return;
      }
      const touch = event.touches[0];
      if (!touch || touch.clientX < 24 || touch.clientX > window.innerWidth - 24) {
        clear();
        return;
      }
      gesture.current = { x: touch.clientX, y: touch.clientY, at: Date.now() };
    },
    onTouchMove: (event: TouchEvent<HTMLElement>) => {
      if (event.touches.length !== 1) {
        clear();
        return;
      }
      const start = gesture.current,
        touch = event.touches[0];
      if (
        start &&
        touch &&
        Math.abs(touch.clientY - start.y) > 24 &&
        Math.abs(touch.clientY - start.y) > Math.abs(touch.clientX - start.x)
      )
        clear();
    },
    onTouchEnd: (event: TouchEvent<HTMLElement>) => {
      const start = gesture.current;
      clear();
      const touch = event.changedTouches[0];
      if (!start || !touch || event.touches.length || Date.now() - start.at > 1000) return;
      const dx = touch.clientX - start.x,
        dy = touch.clientY - start.y;
      if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
      suppressClickUntil.current = Date.now() + 500;
      onStep(dx < 0 ? 1 : -1);
    },
    onTouchCancel: clear,
    onClickCapture: (event: { preventDefault: () => void; stopPropagation: () => void }) => {
      if (Date.now() < suppressClickUntil.current) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
  };
}
