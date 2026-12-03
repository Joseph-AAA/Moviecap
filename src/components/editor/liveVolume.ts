/**
 * Volumes heard live while a slider is dragged, sent straight to the players
 * (no page redraw on every move; the page saves the value on release).
 */
export type LiveVolumeKind = "original" | "voice";
type Listener = (kind: LiveVolumeKind, value: number) => void;

const listeners = new Set<Listener>();

export const liveVolume = {
  set(kind: LiveVolumeKind, value: number) {
    listeners.forEach((listener) => listener(kind, value));
  },
  subscribe(listener: Listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
