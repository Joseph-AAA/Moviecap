import { Directory, File } from "expo-file-system";

import { getProjectEdit, getProjects } from "@/services/database";
import { pickSameVideo } from "@/services/dub/sameVideo";
import { voiceForLine } from "@/services/dub/geminiTts";
import { createProjectDirectory } from "@/services/videoStorage";
import type { DubTrack, DubVoiceLine } from "@/types/edit";
import type { VideoProject } from "@/types/project";

/**
 * The same video was translated before (another project): copy its Burmese
 * lines into this project, and its voice pieces into this project's
 * "voice-progress" so making the voice reuses them (no Gemini requests).
 * Null when there is no such project (then translate as normal).
 */
export async function reuseSameVideoDub(
  project: VideoProject,
  mode: "dialogue" | "recap",
): Promise<{ dub: DubTrack; voiceName: string | null } | null> {
  const others = (await getProjects()).filter(
    (p) =>
      p.id !== project.id &&
      p.fileSize === project.fileSize &&
      Math.abs(p.duration - project.duration) <= 1,
  );
  if (others.length === 0) return null;
  const candidates = await Promise.all(
    others.map(async (p) => ({
      id: p.id,
      duration: p.duration,
      fileSize: p.fileSize,
      config: await getProjectEdit(p.id).catch(() => null),
    })),
  );
  const match = pickSameVideo(project, candidates, mode);
  if (!match) return null;

  const old = match.config.dub;
  const oldVoice = old.voice ?? null;
  // Voice pieces: copied into this project, then listed as "already made".
  if (oldVoice?.lines) {
    try {
      const dubDir = new Directory(createProjectDirectory(project.id), "dub");
      const linesDir = new Directory(dubDir, "lines");
      linesDir.create({ intermediates: true, idempotent: true });
      const progress: Record<string, DubVoiceLine> = {};
      for (const segment of old.segments) {
        const line = oldVoice.lines[segment.id];
        if (!line) continue;
        const source = new File(line.uri);
        if (!source.exists) continue;
        const copy = new File(linesDir, `reused-${segment.id}.wav`);
        if (copy.exists) copy.delete();
        await source.copy(copy);
        progress[segment.id] = {
          ...line,
          uri: copy.uri,
          voice: line.voice ?? voiceForLine(oldVoice.name, segment),
        };
      }
      const progressFile = new File(dubDir, "voice-progress.json");
      progressFile.create({ overwrite: true });
      await progressFile.write(JSON.stringify(progress));
    } catch (error) {
      // The lines are still reused; the voice is simply made again.
      console.warn("Could not reuse the voice pieces:", error);
    }
  }
  return {
    dub: {
      ...old,
      segments: old.segments.map((s) => ({ ...s })),
      deleted: old.deleted?.map((s) => ({ ...s })),
      voice: null,
    },
    voiceName: oldVoice?.name ?? null,
  };
}
