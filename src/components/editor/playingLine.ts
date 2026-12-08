import { useSyncExternalStore } from "react";

/**
 * The source time of the subtitle line playing now (-1: none), kept outside
 * the page: only the line's own row in the list is redrawn when it changes.
 * Redrawing the whole Edit page for it took a small phone a second or more,
 * and the progress bar fell behind the video each time.
 */
let now = -1;
const listeners = new Set<() => void>();

export function setPlayingLine(time: number) {
  if (time === now) return;
  now = time;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** True while the line from `start` to `end` is playing. */
export function useIsPlayingLine(start: number, end: number): boolean {
  return useSyncExternalStore(subscribe, () => now >= start && now < end);
}
