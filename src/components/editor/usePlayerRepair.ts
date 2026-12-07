/**
 * Phones have only a few hardware video readers/writers. When an export
 * starts, Android may take one away from a video that is open on the Edit
 * page. That player then fails ("codec is in Released state"), often only
 * when it is touched again, and stays dead: ▶ does nothing and the picture
 * is gone. This loads the same file into the player again.
 *
 * Never while an export (or join / move) runs: the reload could take the
 * writer away from it. It waits until that is done.
 *
 * While the effects preview is being made the video is loaded at once, but
 * the chip may have no room left: Android then reads it with slow software
 * (the video stalls, the voice gets out of step). So it is loaded once more
 * when nothing is rendering and the video is paused.
 */
import { useEventListener } from "expo";
import type { VideoPlayer } from "expo-video";
import { useEffect, useRef, useState } from "react";

import {
  isAnyRenderRunning,
  isExportRunning,
} from "@/services/render/activeRenders";

const WAIT_MS = 500;
const nowMs = () => Date.now();
/** A really broken file: stop after this many reloads in a row. */
const MAX_RELOADS = 3;
const RELOAD_WINDOW_MS = 30_000;

interface Options {
  /** The file is about to be loaded again (the player goes back to 0). */
  onReload?: () => void;
  /** Loaded again: put the player back where it was. */
  onReady?: () => void;
}

export function usePlayerRepair(
  player: VideoPlayer,
  uri: string,
  options: Options,
) {
  // The player failed and waits for the export to finish.
  const [waiting, setWaiting] = useState(false);
  const latest = useRef({ uri, options });
  useEffect(() => {
    latest.current = { uri, options };
  });
  // Only a video that has played before is repaired (one that never opened
  // is damaged or not supported).
  const openedRef = useRef(false);
  const reloadingRef = useRef(false);
  const reloadsRef = useRef<number[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = () => {
    reloadingRef.current = true;
    latest.current.options.onReload?.();
    player.replaceAsync(latest.current.uri).catch((error) => {
      console.warn("Could not load the video again:", error);
    });
  };
  /** Back to the video chip, once it is free and nobody is watching. */
  const loadOnChip = () => {
    timerRef.current = null;
    // Failed again: its own error event repairs it.
    if (player.status === "error") return;
    if (
      isAnyRenderRunning() ||
      player.playing ||
      player.status !== "readyToPlay"
    ) {
      timerRef.current = setTimeout(loadOnChip, WAIT_MS);
      return;
    }
    load();
  };

  const repair = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    // Fine again in the meantime (e.g. another file was loaded).
    if (player.status !== "error") {
      setWaiting(false);
      return;
    }
    if (isExportRunning()) {
      setWaiting(true);
      // Comes back paused (not suddenly playing after a long export).
      player.pause();
      timerRef.current = setTimeout(repair, WAIT_MS);
      return;
    }
    setWaiting(false);
    const now = nowMs();
    reloadsRef.current = reloadsRef.current.filter(
      (at) => now - at < RELOAD_WINDOW_MS,
    );
    if (reloadsRef.current.length >= MAX_RELOADS) return;
    reloadsRef.current.push(now);
    if (isAnyRenderRunning()) {
      timerRef.current = setTimeout(loadOnChip, WAIT_MS);
    }
    load();
  };

  useEventListener(player, "statusChange", ({ status, error }) => {
    if (status === "readyToPlay") {
      openedRef.current = true;
      if (reloadingRef.current) {
        reloadingRef.current = false;
        latest.current.options.onReady?.();
      }
      return;
    }
    if (status !== "error" || !openedRef.current) return;
    console.warn("The video player stopped, loading it again:", error?.message);
    // Just after this event (the player is still handling its error).
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(repair, 0);
  });
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [player],
  );

  return { waiting, repair };
}
