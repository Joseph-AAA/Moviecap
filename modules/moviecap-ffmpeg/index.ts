import { NativeModule, requireOptionalNativeModule } from "expo";
import { PermissionsAndroid, Platform } from "react-native";

export interface ProbeResult {
  /** Display width (rotation already applied). */
  width: number;
  /** Display height (rotation already applied). */
  height: number;
  rotation: number;
  frameRate: number;
  duration: number;
  videoBitrate: number;
  hasAudio: boolean;
}

export interface ProgressEvent {
  jobId: string;
  sessionId: number;
  /** Output time rendered so far, in milliseconds. */
  timeMs: number;
}

type MoviecapFfmpegEvents = {
  onProgress: (event: ProgressEvent) => void;
};

declare class MoviecapFfmpegModule extends NativeModule<MoviecapFfmpegEvents> {
  probe(path: string): Promise<ProbeResult>;
  execute(
    jobId: string,
    args: string[],
  ): Promise<{ sessionId: number; logTail: string }>;
  cancel(sessionId: number | null): void;
  /** Missing in app builds made before background export existed. */
  startKeepAlive?(title: string): boolean;
  stopKeepAlive?(): boolean;
}

/**
 * Null when the native module is not in the installed app (an older dev
 * build, Expo Go, web). Callers must check `isRenderingAvailable()` and show
 * a friendly message instead of crashing.
 */
const MoviecapFfmpeg =
  requireOptionalNativeModule<MoviecapFfmpegModule>("MoviecapFfmpeg");

export function isRenderingAvailable(): boolean {
  return MoviecapFfmpeg !== null;
}

export default MoviecapFfmpeg;

/**
 * Android 13+ shows the "exporting" notification only with the user's
 * permission: ask once (the export works either way).
 */
async function askNotificationPermission(): Promise<void> {
  if (Platform.OS !== "android" || Number(Platform.Version) < 33) return;
  try {
    const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
    if (await PermissionsAndroid.check(permission)) return;
    await PermissionsAndroid.request(permission);
  } catch {
    // never block an export
  }
}

/**
 * Keep an export running when the app is left or the screen turns off
 * (notification while it runs). Does nothing in older app builds.
 */
let keepAliveWanted = false;

export function keepExportAlive(on: boolean, title = "MovieCap is exporting…") {
  if (!MoviecapFfmpeg?.startKeepAlive) return;
  keepAliveWanted = on;
  if (!on) {
    try {
      MoviecapFfmpeg.stopKeepAlive?.();
    } catch {
      // ignore
    }
    return;
  }
  void askNotificationPermission().finally(() => {
    // The export may already have finished while the question was open.
    if (!keepAliveWanted) return;
    try {
      MoviecapFfmpeg?.startKeepAlive?.(title);
    } catch {
      // never block an export
    }
  });
}
