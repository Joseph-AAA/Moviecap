/**
 * Files used by renders that are running right now (exports and the Edit
 * page's effects preview). Anything that deletes files asks here first, so
 * a change made DURING an export (deleting a logo, cleaning storage,
 * starting another render…) can never pull a file away from under it.
 * Pure (no React Native imports) so it runs in `npm test`.
 */

interface ActiveJob {
  /** Everything the job reads or writes, as text (paths without file://). */
  uses: string;
  /** The job's project (its folder must not be deleted). */
  projectId: string | null;
}

const jobs = new Map<string, ActiveJob>();
/** Deletes put off until no running job uses the file. */
let waiting: { path: string; run: () => void }[] = [];

/** "file:///data/x%20y.png" and "/data/x y.png" compare the same. */
function plain(uri: string): string {
  let path = uri.replace(/^file:\/\//, "");
  try {
    path = decodeURI(path);
  } catch {
    // keep as is
  }
  return path.replace(/\/+$/, "");
}

/**
 * A render starts: `uses` is anything holding its file paths (the edit, the
 * prepared pictures, its work folder and output…); it is searched as text.
 */
export function beginRenderJob(
  jobId: string,
  projectId: string | null,
  uses: unknown,
): void {
  const text = JSON.stringify(uses) ?? "";
  // Paths may be written as file:// URIs or plain paths, encoded or not.
  jobs.set(jobId, { uses: `${text}\n${plain(text)}`, projectId });
}

/** The render finished, failed or was cancelled: run the put-off deletes. */
export function endRenderJob(jobId: string): void {
  if (!jobs.delete(jobId)) return;
  const due = waiting.filter((w) => !isFileInUse(w.path));
  waiting = waiting.filter((w) => isFileInUse(w.path));
  for (const w of due) {
    try {
      w.run();
    } catch {
      // only tidying
    }
  }
}

/** A running render reads or writes this file (or folder). */
export function isFileInUse(uri: string): boolean {
  const path = plain(uri);
  if (!path) return false;
  for (const job of jobs.values()) {
    if (job.uses.includes(path)) return true;
  }
  return false;
}

/** The render job with this id is still running. */
export function isRenderJobRunning(jobId: string): boolean {
  return jobs.has(jobId);
}

/** Anything is being rendered now: an export or the effects preview. */
export function isAnyRenderRunning(): boolean {
  return jobs.size > 0 || isExportRunning();
}

/** A render of this project is running (don't delete the project now). */
export function isProjectRendering(projectId: string): boolean {
  for (const job of jobs.values()) {
    if (job.projectId === projectId) return true;
  }
  return false;
}

/** Delete now, or as soon as no running render uses the file. */
export function deleteWhenFree(uri: string, remove: () => void): void {
  if (isFileInUse(uri)) {
    waiting.push({ path: plain(uri), run: remove });
    return;
  }
  remove();
}

/** Exports running now (with or without effects, or sound only). */
let exportsRunning = 0;

/** An export starts; call the returned function once when it ends. */
export function exportStarted(): () => void {
  exportsRunning += 1;
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    exportsRunning = Math.max(0, exportsRunning - 1);
  };
}

/** One export at a time (phones are slow; it keeps running in the background). */
export function isExportRunning(): boolean {
  return exportsRunning > 0;
}
