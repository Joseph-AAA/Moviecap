import BlurOverlay from "@/components/editor/BlurOverlay";
import BlurPanel from "@/components/editor/BlurPanel";
import DefaultEditPanel from "@/components/editor/DefaultEditPanel";
import DubLineEditor from "@/components/editor/DubLineEditor";
import DubPanel from "@/components/editor/DubPanel";
import DubVoiceSection from "@/components/editor/DubVoiceSection";
import SubtitleImageMaker, {
  type SubtitleImageMakerHandle,
} from "@/components/editor/SubtitleImageMaker";
import SubtitleOverlay from "@/components/editor/SubtitleOverlay";
import SubtitleSplitMeasurer, {
  splitKey,
} from "@/components/editor/SubtitleSplitMeasurer";
import {
  subtitleLook,
  type SubtitleLook,
} from "@/components/editor/subtitleText";
import { groupIntoParts, timeParts } from "@/services/dub/subtitleStyle";
import {
  removeSegment,
  updateSegment,
  voiceChanges,
} from "@/services/dub/lines";
import SplitDivider, {
  DEFAULT_SPLIT,
  MAX_SPLIT,
  MIN_SPLIT,
} from "@/components/editor/SplitDivider";
import {
  DEFAULT_ORIGINAL_VOLUME,
  DEFAULT_VOICE,
  DEFAULT_VOICE_VOLUME,
  voiceForLine,
} from "@/services/dub/geminiTts";
import ExportCard from "@/components/editor/ExportCard";
import EditedPreviewBar, {
  type EditedPreviewStatus,
} from "@/components/editor/EditedPreviewBar";
import {
  isRenderingAvailable,
  RenderCancelledError,
  renderEditedPreview,
  type RenderHandle,
} from "@/services/render/renderProject";
import VideoPreview from "@/components/editor/VideoPreview";
import { MovieCapColors as C } from "@/constants/theme";
import {
  getAppSetting,
  getGeminiKey,
  getMyDefaultPreset,
  getProjectById,
  getProjectEdit,
  getProjectExportById,
  saveAppSetting,
  saveGeminiKey,
  saveMyDefaultPreset,
  saveProjectEdit,
} from "@/services/database";
import {
  applyDefaultEdit,
  applyMyDefault,
  buildTimeline,
  createEmptyEditConfig,
  hasEditEffects,
  presetFromConfig,
  resolveFreezes,
  unapplyDefaultEdit,
} from "@/services/timeline/editTimeline";
import type {
  DubSegment,
  DubVoice,
  EditConfig,
  MyDefaultPreset,
  Speaker,
} from "@/types/edit";
import type { ProjectExport, VideoProject } from "@/types/project";
import { clipDisplayName, formatClipDuration } from "@/utils/exportFormat";
import {
  TranscribeCancelledError,
  transcribeToBurmese,
  type TranscribeHandle,
  type TranscribeStage,
} from "@/services/dub/transcribe";
import {
  makeBurmeseVoice,
  tryVoice,
  withLineRecords,
  VoiceCancelledError,
  type VoiceHandle,
} from "@/services/dub/voice";
import { addBlur, deleteBlur, updateBlur } from "@/services/timeline/blur";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function EditorScreen() {
  // clipId (optional): edit a trimmed clip instead of the original video.
  const { id, clipId } = useLocalSearchParams<{
    id: string;
    clipId?: string;
  }>();
  const router = useRouter();

  const [project, setProject] = useState<VideoProject | null>(null);
  const [clip, setClip] = useState<ProjectExport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isScrollEnabled, setIsScrollEnabled] = useState(true);

  // Non-destructive edit settings (original video only, not clips).
  const [editConfig, setEditConfig] = useState<EditConfig | null>(null);
  const [videoDuration, setVideoDuration] = useState(0);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Trim selection reported by the preview; the one Export button uses it.
  const [trimRange, setTrimRange] = useState({ start: 0, end: 0 });
  const handleTrimChange = useCallback((start: number, end: number) => {
    setTrimRange({ start, end });
  }, []);

  // Playhead is kept in a ref: it changes 10x per second and only matters
  // when "Add at playhead" is pressed, so it must not re-render the screen.
  const playheadRef = useRef(0);
  const dubSegmentsRef = useRef<{ start: number; end: number }[]>([]);
  const [dubLineStart, setDubLineStart] = useState(-1);
  const handlePlayheadChange = useCallback((time: number) => {
    playheadRef.current = time;
    const line = dubSegmentsRef.current.find(
      (s) => time >= s.start && time < s.end,
    );
    setDubLineStart(line ? line.start : -1);
  }, []);

  // The user's reusable My Default; reloaded when returning from its setup.
  const [myDefault, setMyDefault] = useState<MyDefaultPreset | null>(null);
  useFocusEffect(
    useCallback(() => {
      let isActive = true;
      getMyDefaultPreset()
        .then((preset) => {
          if (isActive) setMyDefault(preset);
        })
        .catch((err) => console.error("Failed to load My Default:", err));
      return () => {
        isActive = false;
      };
    }, []),
  );

  // Stop vertical scrolling while a trim handle or the playhead is dragged.
  const handleDraggingChange = useCallback((isDragging: boolean) => {
    setIsScrollEnabled(!isDragging);
  }, []);

  useEffect(() => {
    let isActive = true;

    const loadProject = async () => {
      try {
        setIsLoading(true);
        setError(null);

        const [savedProject, savedClip, savedEdit] = await Promise.all([
          getProjectById(id),
          clipId ? getProjectExportById(clipId) : Promise.resolve(null),
          clipId ? Promise.resolve(null) : getProjectEdit(id),
        ]);

        if (!savedProject) {
          throw new Error("Project not found.");
        }

        if (clipId && !savedClip) {
          throw new Error("Clip not found.");
        }

        if (isActive) {
          setProject(savedProject);
          setClip(savedClip);
          setEditConfig(savedEdit);
        }
      } catch (err) {
        console.error("Failed to load project:", err);

        if (isActive) {
          setError(
            clipId
              ? "Could not load this clip. It may have been deleted."
              : "Could not load this project.",
          );
        }
      } finally {
        if (isActive) {
          setIsLoading(false);
        }
      }
    };

    if (id) {
      void loadProject();
    }

    return () => {
      isActive = false;
    };
  }, [id, clipId]);

  // Save first, then update the screen, so the UI never shows an unsaved edit.
  const updateEdit = async (makeNext: (base: EditConfig) => EditConfig) => {
    if (!project || isSavingEdit || !videoDuration) return;

    try {
      setIsSavingEdit(true);

      const base = editConfig
        ? { ...editConfig, sourceDuration: videoDuration }
        : createEmptyEditConfig(project.originalUri, videoDuration);
      const next = makeNext(base);

      await saveProjectEdit(project.id, next);
      setEditConfig(next);
    } catch (err) {
      console.error("Failed to save edit:", err);
      Alert.alert(
        "Could not save",
        "Your edit was not changed. Please try again.",
      );
    } finally {
      setIsSavingEdit(false);
    }
  };

  // ---- Blur Tool: changes show IMMEDIATELY and are saved in order in the
  // background, so quick drags are never dropped (updateEdit above skips
  // changes made while a save is running, which suits buttons, not drags).
  const [selectedBlurId, setSelectedBlurId] = useState<string | null>(null);
  const latestEditRef = useRef<EditConfig | null>(null);
  useEffect(() => {
    latestEditRef.current = editConfig;
  }, [editConfig]);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());

  const editNow = (makeNext: (base: EditConfig) => EditConfig) => {
    if (!project || !videoDuration) return;
    const current = latestEditRef.current;
    const base = current
      ? { ...current, sourceDuration: videoDuration }
      : createEmptyEditConfig(project.originalUri, videoDuration);
    const next = makeNext(base);
    latestEditRef.current = next;
    setEditConfig(next);

    const projectId = project.id;
    saveQueueRef.current = saveQueueRef.current
      .then(() => saveProjectEdit(projectId, next))
      .catch((err) => {
        console.error("Failed to save blur:", err);
        Alert.alert(
          "Could not save",
          "Your last blur change was not saved. Please try again.",
        );
      });
  };

  const handleAddBlur = () => {
    let newId: string | null = null;
    editNow((base) => {
      const result = addBlur(base);
      newId = result.id;
      return result.config;
    });
    if (newId) setSelectedBlurId(newId);
  };
  const handleDeleteBlur = (blurId: string) => {
    editNow((base) => deleteBlur(base, blurId));
    setSelectedBlurId((current) => (current === blurId ? null : current));
  };
  // ---- AI Dub step 1: listen & translate with the user's Gemini key.
  const [geminiKey, setGeminiKey] = useState<string | null | undefined>(
    undefined,
  );
  useEffect(() => {
    getGeminiKey()
      .then(setGeminiKey)
      .catch(() => setGeminiKey(null));
  }, []);
  const handleSaveKey = (key: string | null) => {
    setGeminiKey(key);
    saveGeminiKey(key).catch((err) => {
      console.error("Failed to save Gemini key:", err);
      Alert.alert("Could not save the key", "Please try again.");
    });
  };
  const [dubStage, setDubStage] = useState<TranscribeStage | null>(null);
  const [dubError, setDubError] = useState<string | null>(null);
  const dubHandleRef = useRef<TranscribeHandle | null>(null);
  useEffect(() => () => dubHandleRef.current?.cancel(), []);
  const dub = editConfig?.dub ?? null;
  useEffect(() => {
    dubSegmentsRef.current = dub?.segments ?? [];
  }, [dub]);

  // The voice step is defined further down; reached through this ref.
  const makeVoiceRef = useRef<
    ((voice: string, lines?: DubSegment[]) => void) | null
  >(null);
  const handleStartDub = (options: { thenVoice?: boolean } = {}) => {
    if (!project || !videoDuration || !geminiKey) return;
    setDubError(null);
    setDubStage("audio");
    const handle = transcribeToBurmese(
      project.originalUri,
      videoDuration,
      geminiKey,
      setDubStage,
    );
    dubHandleRef.current = handle;
    handle.done
      .then((track) => {
        editNow((base) => ({ ...base, dub: track }));
        // Auto-dub: go straight on to the default Burmese voice.
        if (options.thenVoice && track.segments.length > 0) {
          makeVoiceRef.current?.(DEFAULT_VOICE, track.segments);
        }
      })
      .catch((err) => {
        if (err instanceof TranscribeCancelledError) return;
        console.warn("AI Dub failed:", err);
        setDubError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (dubHandleRef.current === handle) dubHandleRef.current = null;
        setDubStage(null);
      });
  };
  // A freshly imported video is set up automatically the first time it is
  // opened here: Default Edit, then AI Dub (translate + the default voice,
  // only with a saved Gemini key). Only once, and never for older projects.
  const autoDubCheckedRef = useRef(false);
  useEffect(() => {
    if (autoDubCheckedRef.current || !project || clip || !videoDuration) return;
    if (geminiKey === undefined) return; // wait until the saved key is read
    autoDubCheckedRef.current = true;
    const key = `autoDub:${project.id}`;
    getAppSetting(key)
      .then((value) => {
        if (value !== "1") return;
        saveAppSetting(key, "done").catch(() => {});
        // 1. Default Edit (transitions + zoom-in freezes), like Apply Default.
        editNow((base) => (base.defaultEdit ? base : applyDefaultEdit(base)));
        // 2. AI Dub: translate, then the default Burmese voice (needs the key).
        if (geminiKey && !editConfig?.dub) handleStartDub({ thenVoice: true });
      })
      .catch(() => {});
    // Runs once the project, video length and key are known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, clip, videoDuration, geminiKey]);

  const handleCancelDub = () => {
    dubHandleRef.current?.cancel();
    dubHandleRef.current = null;
    setDubStage(null);
  };

  // ---- AI Dub step 3: the Burmese voice track + the two volumes.
  const [voiceProgress, setVoiceProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const voiceHandleRef = useRef<VoiceHandle | null>(null);
  useEffect(() => () => voiceHandleRef.current?.cancel(), []);

  const handleMakeVoice = (
    voiceName: string,
    lines?: DubSegment[],
    options?: { existing?: DubVoice | null },
  ) => {
    const segments = lines ?? dub?.segments;
    if (!project || !videoDuration || !geminiKey || !segments?.length) return;
    setVoiceError(null);
    setVoiceProgress({ done: 0, total: segments.length });
    const handle = makeBurmeseVoice(
      project.id,
      segments,
      voiceName,
      geminiKey,
      videoDuration,
      (done, total) => setVoiceProgress({ done, total }),
      options?.existing ?? null,
    );
    voiceHandleRef.current = handle;
    handle.done
      .then((voice) => {
        editNow((base) => {
          if (!base.dub) return base;
          const first = !base.dub.voice;
          return {
            ...base,
            dub: { ...base.dub, voice },
            // First voice: Burmese at 40%, the original sound muted (defaults).
            audio: first
              ? {
                  ...base.audio,
                  originalVolume: DEFAULT_ORIGINAL_VOLUME,
                  dubVolume: DEFAULT_VOICE_VOLUME,
                }
              : base.audio,
          };
        });
      })
      .catch((err) => {
        if (err instanceof VoiceCancelledError) return;
        console.warn("Burmese voice failed:", err);
        setVoiceError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (voiceHandleRef.current === handle) voiceHandleRef.current = null;
        setVoiceProgress(null);
      });
  };
  useEffect(() => {
    makeVoiceRef.current = handleMakeVoice;
  });
  const handleCancelVoice = () => {
    voiceHandleRef.current?.cancel();
    voiceHandleRef.current = null;
    setVoiceProgress(null);
  };
  const handleTryVoice = (voiceName: string) => {
    if (!geminiKey || !dub || dub.segments.length === 0) {
      return Promise.reject(new Error("There are no Burmese lines yet."));
    }
    // The line under the playhead, else the first one.
    const time = playheadRef.current;
    const line =
      dub.segments.find((s) => time >= s.start && time < s.end) ??
      dub.segments[0];
    return tryVoice(
      line.text,
      voiceForLine(voiceName, line),
      geminiKey,
      new AbortController().signal,
    );
  };

  // Volumes: heard live while dragging, saved on release.
  const [volumeDraft, setVolumeDraft] = useState<{
    original?: number;
    voice?: number;
  }>({});
  const originalVolume =
    volumeDraft.original ?? editConfig?.audio.originalVolume ?? 1;
  const voiceVolume = volumeDraft.voice ?? editConfig?.audio.dubVolume ?? 1;
  const handleVolume = (
    kind: "original" | "voice",
    value: number,
    final: boolean,
  ) => {
    if (!final) {
      setVolumeDraft((d) => ({ ...d, [kind]: value }));
      return;
    }
    setVolumeDraft((d) => ({ ...d, [kind]: undefined }));
    editNow((base) => ({
      ...base,
      audio:
        kind === "original"
          ? { ...base.audio, originalVolume: value }
          : { ...base.audio, dubVolume: value },
    }));
  };
  const voiceTrack = dub?.voice ?? null;

  // ---- Editing lines: only edited lines get a new voice ("Apply changes").
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const editingLine = dub?.segments.find((s) => s.id === editingLineId) ?? null;
  // Voices made before line editing: note what each line said (once).
  useEffect(() => {
    // Wait for the video length too (editing needs it).
    if (!dub?.voice || dub.voice.lines || !videoDuration) return;
    editNow((base) =>
      base.dub?.voice && !base.dub.voice.lines
        ? {
            ...base,
            dub: {
              ...base.dub,
              voice: withLineRecords(base.dub.voice, base.dub.segments),
            },
          }
        : base,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dub?.voice, videoDuration]);
  const changes =
    dub && voiceTrack?.lines
      ? voiceChanges(dub.segments, voiceTrack.lines, {
          setting: voiceTrack.name,
          madeWith: voiceTrack.name,
        })
      : null;
  const editedIds = new Set(
    changes ? [...changes.respeak, ...changes.moved] : [],
  );
  const pendingVoice = {
    total: changes
      ? changes.respeak.length + changes.moved.length + changes.removed.length
      : 0,
    respeak: changes?.respeak.length ?? 0,
  };
  const handleSaveLine = (patch: {
    text: string;
    start: number;
    end: number;
    speaker?: Speaker;
    speakerFixed?: boolean;
  }) => {
    const id = editingLineId;
    setEditingLineId(null);
    if (!id || !videoDuration) return;
    editNow((base) =>
      base.dub
        ? {
            ...base,
            dub: {
              ...base.dub,
              segments: updateSegment(
                base.dub.segments,
                id,
                patch,
                videoDuration,
              ),
            },
          }
        : base,
    );
  };
  const handleDeleteLine = () => {
    const id = editingLineId;
    setEditingLineId(null);
    if (!id) return;
    editNow((base) =>
      base.dub
        ? {
            ...base,
            dub: {
              ...base.dub,
              segments: removeSegment(base.dub.segments, id),
            },
          }
        : base,
    );
  };
  const handleApplyChanges = () => {
    if (!voiceTrack) return;
    handleMakeVoice(voiceTrack.name, undefined, { existing: voiceTrack });
  };

  // Long lines are shown in parts of at most two lines, one after another,
  // with the line's time shared by how much text each part has. The voice
  // is not affected. Wrap points come from laying the text out at the
  // export's normal size (SubtitleSplitMeasurer).
  const look = useMemo(
    () => subtitleLook(editConfig?.subtitles),
    [editConfig?.subtitles],
  );
  const handleLookChange = (next: SubtitleLook) =>
    editNow((base) => ({
      ...base,
      subtitles: {
        ...base.subtitles,
        size: next.size,
        color: next.color,
        box: next.box,
      },
    }));
  const [wraps, setWraps] = useState<Record<string, string[]>>({});
  const handleMeasured = useCallback((key: string, lines: string[]) => {
    setWraps((w) => (w[key] ? w : { ...w, [key]: lines }));
  }, []);
  const subtitleCues = useMemo(
    () =>
      (dub?.segments ?? []).flatMap((s) => {
        const lines = wraps[splitKey(s, look)];
        const parts = lines ? groupIntoParts(lines) : [s.text];
        return timeParts(parts.length ? parts : [s.text], s.start, s.end);
      }),
    [dub?.segments, wraps, look],
  );

  // Burmese subtitles burned into the export: drawn as images on Export.
  const subtitleMakerRef = useRef<SubtitleImageMakerHandle>(null);
  const burnIn = editConfig?.subtitles.burnIn !== false;
  const prepareSubtitles =
    !clip && burnIn && dub && dub.segments.length > 0
      ? async () => {
          const maker = subtitleMakerRef.current;
          if (!maker)
            throw new Error("The subtitle drawing board is not ready.");
          return maker.make(subtitleCues, look);
        }
      : undefined;
  const setBurnIn = (value: boolean) =>
    editNow((base) => ({
      ...base,
      subtitles: { ...base.subtitles, burnIn: value },
    }));

  // Burmese subtitles on the preview (CC), drawn above the blur boxes.
  const showSubtitles = editConfig?.subtitles.showInPreview ?? true;
  const toggleSubtitles = () =>
    editNow((base) => ({
      ...base,
      subtitles: {
        ...base.subtitles,
        showInPreview: !base.subtitles.showInPreview,
      },
    }));
  const [seekRequest, setSeekRequest] = useState<{
    time: number;
    key: number;
  } | null>(null);

  const changeBlurIntensity = (blurId: string, intensity: number) =>
    editNow((base) => updateBlur(base, blurId, { intensity }));
  const blurs = editConfig?.custom.blurs ?? [];

  const window = useWindowDimensions();
  const isLandscape = window.width > window.height;
  // Landscape: each column scrolls inside the visible page height.
  const [pageHeight, setPageHeight] = useState(0);
  const [pageWidth, setPageWidth] = useState(0);
  // Video side's share of the width in landscape (drag the divider; remembered).
  const [split, setSplit] = useState(DEFAULT_SPLIT);
  useEffect(() => {
    getAppSetting("landscapeSplit")
      .then((value) => {
        const saved = Number(value);
        if (value && Number.isFinite(saved)) {
          setSplit(Math.max(MIN_SPLIT, Math.min(MAX_SPLIT, saved)));
        }
      })
      .catch(() => {});
  }, []);
  // Exact widths that can't grow or shrink (ScrollViews flex by default,
  // which let the tools' content squeeze the video side).
  const DIVIDER_WIDTH = 18;
  const videoWidth = Math.round(pageWidth * split);
  const toolsWidth = Math.max(0, pageWidth - videoWidth - DIVIDER_WIDTH);
  const handleSplit = (value: number, final: boolean) => {
    setSplit(value);
    if (final) saveAppSetting("landscapeSplit", String(value)).catch(() => {});
  };
  // Zoomed-in video: the page holds still only while a finger drags the
  // picture (VideoPreview reports it like other drags); touches anywhere
  // else still scroll the page, so the tools under the video stay reachable.
  const canScroll = isScrollEnabled;

  const handleApplyDefault = (regenerate: boolean) =>
    void updateEdit((base) => applyDefaultEdit(base, { regenerate }));

  const handleUnapplyDefault = () =>
    void updateEdit((base) => unapplyDefaultEdit(base));

  const handleApplyMine = () => {
    if (!myDefault) return;
    void updateEdit((base) => applyMyDefault(base, myDefault));
  };

  const handleSaveAsMine = async () => {
    if (!editConfig) return;
    try {
      const preset = presetFromConfig({
        ...editConfig,
        sourceDuration: videoDuration || editConfig.sourceDuration,
      });
      await saveMyDefaultPreset(preset);
      setMyDefault(preset);
      Alert.alert(
        "My Default saved",
        `${preset.transitions.length} transitions and ${preset.freezes.length} freeze frames. Use “Apply My Default” on any video.`,
      );
    } catch (err) {
      console.error("Failed to save My Default:", err);
      Alert.alert("Could not save", "Please try again.");
    }
  };

  // What the live preview should show (approximate; export is exact).
  // ---- Edited preview: the whole edit rendered small, shown in the player --
  // Re-rendered (after a short pause) whenever the edit changes; cached per
  // edit, so reopening an unchanged edit is instant.
  const [editedPreview, setEditedPreview] = useState<{
    status: EditedPreviewStatus;
    progress: number;
    uri: string | null;
  }>({ status: "rendering", progress: 0, uri: null });
  const [showEdited, setShowEdited] = useState(true);
  const [previewRun, setPreviewRun] = useState(0);
  const previewHandleRef = useRef<RenderHandle | null>(null);
  // Blur is NOT rendered into the preview: it's drawn live on top, so
  // moving, resizing or changing a blur never re-runs "Applying effects".
  // (Export still renders everything together.)
  const motionConfig = useMemo(
    () =>
      editConfig
        ? {
            ...editConfig,
            custom: { ...editConfig.custom, blurs: [] },
            // The voice is played live too; it never needs a preview render.
            dub: null,
          }
        : null,
    [editConfig],
  );
  const motionKey = motionConfig
    ? JSON.stringify([
        motionConfig.defaultEdit,
        motionConfig.custom,
        motionConfig.sourceDuration,
      ])
    : "";
  const motionConfigRef = useRef(motionConfig);
  useEffect(() => {
    motionConfigRef.current = motionConfig;
  }, [motionConfig]);
  const wantsEditedPreview =
    !clip &&
    project !== null &&
    motionConfig !== null &&
    hasEditEffects(motionConfig) &&
    isRenderingAvailable();

  useEffect(() => {
    const previewConfig = motionConfigRef.current;
    if (!wantsEditedPreview || !project || !previewConfig) return;

    let active = true;
    let handle: RenderHandle | null = null;
    const timer = setTimeout(() => {
      setEditedPreview({ status: "rendering", progress: 0, uri: null });
      handle = renderEditedPreview(project.id, previewConfig, (progress) => {
        if (active) setEditedPreview((p) => ({ ...p, progress }));
      });
      previewHandleRef.current = handle;
      handle.done
        .then((uri) => {
          if (active) setEditedPreview({ status: "ready", progress: 1, uri });
        })
        .catch((err) => {
          if (!active || err instanceof RenderCancelledError) return;
          console.warn("Edited preview failed:", err);
          setEditedPreview({ status: "error", progress: 0, uri: null });
        });
    }, 700);

    return () => {
      active = false;
      clearTimeout(timer);
      handle?.cancel();
    };
    // Re-render only when transitions/freezes change (motionKey), not blur.
  }, [wantsEditedPreview, project, motionKey, previewRun]);

  const showingEdited =
    wantsEditedPreview &&
    showEdited &&
    editedPreview.status === "ready" &&
    editedPreview.uri !== null;

  const effectsPreview = useMemo(() => {
    if (clip || !editConfig) return null;

    const timeline = buildTimeline(editConfig);
    return {
      freezes: resolveFreezes(editConfig),
      transitions: timeline.cuts.flatMap((cut) =>
        cut.transition
          ? [{ sourceTime: cut.sourceTime, duration: cut.transition.duration }]
          : [],
      ),
    };
  }, [clip, editConfig]);

  return (
    <SafeAreaView style={styles.container}>
      <View style={[styles.header, isLandscape && styles.headerLandscape]}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>

        <Text style={styles.headerTitle} numberOfLines={1}>
          {clip
            ? clipDisplayName(clip, "Edit Clip")
            : (project?.name ?? "Video Editor")}
        </Text>

        <View style={styles.headerSpacer} />
      </View>

      {isLoading ? (
        <ActivityIndicator
          size="large"
          color={C.primary}
          style={styles.loader}
        />
      ) : error ? (
        <View style={styles.messageContainer}>
          <Text style={styles.message}>{error}</Text>
        </View>
      ) : project ? (
        // One structure for both orientations, so turning the phone never
        // reloads the video or loses the trim: portrait = the outer page
        // scrolls; landscape = video (left) and tools (right) scroll apart.
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={isLandscape ? styles.fill : undefined}
          scrollEnabled={!isLandscape && canScroll}
          onLayout={(e) => {
            setPageHeight(e.nativeEvent.layout.height);
          }}
        >
          <View
            style={
              isLandscape && pageHeight > 0
                ? [styles.columnsRow, { height: pageHeight }]
                : undefined
            }
            // Measured here (after turning), not from the outer page.
            onLayout={(e) => setPageWidth(e.nativeEvent.layout.width)}
          >
            <ScrollView
              // Exact width (flex alone let the tools' content push it around).
              style={
                isLandscape
                  ? [styles.fixedColumn, { width: videoWidth }]
                  : undefined
              }
              contentContainerStyle={styles.content}
              scrollEnabled={isLandscape && canScroll}
              nestedScrollEnabled
            >
              {/* key resets the player when switching between original and clip */}
              <VideoPreview
                key={clip?.uri ?? project.originalUri}
                uri={
                  showingEdited
                    ? editedPreview.uri!
                    : (clip?.uri ?? project.originalUri)
                }
                onTrimChange={handleTrimChange}
                onDraggingChange={handleDraggingChange}
                onDurationLoaded={setVideoDuration}
                onPlayheadChange={handlePlayheadChange}
                seekRequest={seekRequest}
                dubAudio={
                  voiceTrack && !clip
                    ? {
                        trackUri: voiceTrack.trackUri,
                        originalVolume,
                        voiceVolume,
                        slowParts: voiceTrack.slowParts,
                      }
                    : null
                }
                videoHeight={
                  isLandscape ? Math.round(window.height * 0.42) : undefined
                }
                // The edited preview already contains the real effects.
                effectsPreview={showingEdited ? null : effectsPreview}
                videoOverlay={
                  clip
                    ? undefined
                    : ({ currentTime, rect, isPlaying, blurTarget }) => (
                        <>
                          <BlurOverlay
                            blurs={blurs}
                            currentTime={currentTime}
                            rect={rect}
                            isPlaying={isPlaying}
                            blurTarget={blurTarget}
                            selectedId={selectedBlurId}
                            onSelect={setSelectedBlurId}
                            onCommit={(blurId, box) =>
                              editNow((base) => updateBlur(base, blurId, box))
                            }
                            onDelete={handleDeleteBlur}
                            onDraggingChange={handleDraggingChange}
                          />
                          {dub && dub.segments.length > 0 && (
                            <SubtitleOverlay
                              cues={subtitleCues}
                              look={look}
                              currentTime={currentTime}
                              rect={rect}
                              visible={showSubtitles}
                              onToggle={toggleSubtitles}
                              bottomY={editConfig?.subtitles.bottomY}
                              onMove={(bottomY) =>
                                editNow((base) => ({
                                  ...base,
                                  subtitles: { ...base.subtitles, bottomY },
                                }))
                              }
                              onDraggingChange={handleDraggingChange}
                            />
                          )}
                        </>
                      )
                }
                aboveTimeline={
                  clip
                    ? undefined
                    : ({ currentTime, duration }) => (
                        <BlurPanel
                          part="timeline"
                          blurs={blurs}
                          duration={duration}
                          currentTime={currentTime}
                          selectedId={selectedBlurId}
                          onAdd={handleAddBlur}
                          onSelect={setSelectedBlurId}
                          onChangeTimes={(blurId, start, end) =>
                            editNow((base) =>
                              updateBlur(base, blurId, { start, end }),
                            )
                          }
                          onChangeIntensity={changeBlurIntensity}
                          onDraggingChange={handleDraggingChange}
                        />
                      )
                }
              />

              {wantsEditedPreview && (
                <EditedPreviewBar
                  status={editedPreview.status}
                  progress={editedPreview.progress}
                  showEdited={showEdited}
                  onShowEditedChange={setShowEdited}
                />
              )}
            </ScrollView>

            <SplitDivider
              visible={isLandscape && pageWidth > 0}
              split={split}
              pageWidth={pageWidth}
              onChange={handleSplit}
              onDraggingChange={handleDraggingChange}
            />

            <ScrollView
              style={
                isLandscape
                  ? [styles.fixedColumn, { width: toolsWidth }]
                  : undefined
              }
              contentContainerStyle={[
                styles.content,
                !isLandscape && styles.toolsPortrait,
              ]}
              scrollEnabled={isLandscape}
              nestedScrollEnabled
            >
              {/* The ONE Export: trim selection, with effects when applied. */}
              {videoDuration > 0 && trimRange.end > trimRange.start && (
                <ExportCard
                  projectId={project.id}
                  sourceUri={clip?.uri ?? project.originalUri}
                  config={clip ? null : editConfig}
                  range={trimRange}
                  videoDuration={videoDuration}
                  // Pause the background preview while exporting (CPU and the
                  // export's cleanup), then resume it.
                  onExportStart={() => previewHandleRef.current?.cancel()}
                  onExportEnd={() => setPreviewRun((n) => n + 1)}
                  prepareSubtitles={prepareSubtitles}
                />
              )}

              {!clip && (
                <DefaultEditPanel
                  config={editConfig}
                  isReady={videoDuration > 0}
                  isBusy={isSavingEdit}
                  onApply={handleApplyDefault}
                  onUnapply={handleUnapplyDefault}
                  hasMyDefault={myDefault !== null}
                  onApplyMine={handleApplyMine}
                  onSetUpMine={() =>
                    router.push({
                      pathname: "/my-default",
                      // The real length, for "exact times" and the result list.
                      params: { videoDuration: String(videoDuration) },
                    })
                  }
                  onSaveAsMine={() => void handleSaveAsMine()}
                  canSaveAsMine={
                    editConfig !== null && hasEditEffects(editConfig)
                  }
                />
              )}

              {!clip && (
                <BlurPanel
                  part="tools"
                  blurs={blurs}
                  duration={videoDuration}
                  currentTime={0}
                  selectedId={selectedBlurId}
                  disabled={!videoDuration}
                  onAdd={handleAddBlur}
                  onSelect={setSelectedBlurId}
                  onChangeTimes={() => {}}
                  onChangeIntensity={changeBlurIntensity}
                />
              )}

              {!clip && (
                <DubPanel
                  dub={dub}
                  apiKey={geminiKey}
                  stage={dubStage}
                  error={dubError}
                  disabled={!videoDuration}
                  currentTime={dubLineStart}
                  onStart={handleStartDub}
                  onCancel={handleCancelDub}
                  onSaveKey={handleSaveKey}
                  onSeek={(time) => setSeekRequest({ time, key: Date.now() })}
                  onEditLine={setEditingLineId}
                  editedIds={editedIds}
                  burnIn={burnIn}
                  onBurnInChange={setBurnIn}
                  look={look}
                  onLookChange={handleLookChange}
                >
                  <DubVoiceSection
                    voice={voiceTrack}
                    progress={voiceProgress}
                    error={voiceError}
                    disabled={!videoDuration || !geminiKey || dubStage !== null}
                    originalVolume={originalVolume}
                    voiceVolume={voiceVolume}
                    onMake={(name) =>
                      handleMakeVoice(name, undefined, { existing: voiceTrack })
                    }
                    pending={pendingVoice}
                    onApplyChanges={handleApplyChanges}
                    onCancel={handleCancelVoice}
                    onTry={handleTryVoice}
                    onVolume={handleVolume}
                    onDraggingChange={handleDraggingChange}
                  />
                </DubPanel>
              )}
              {!clip && (
                <DubLineEditor
                  line={editingLine}
                  currentVoice={
                    editingLine && voiceTrack
                      ? (voiceTrack.lines?.[editingLine.id]?.voice ??
                        voiceForLine(voiceTrack.name, editingLine))
                      : null
                  }
                  onClose={() => setEditingLineId(null)}
                  onSave={handleSaveLine}
                  onDelete={handleDeleteLine}
                />
              )}

              <View style={styles.info}>
                <Text style={styles.projectName}>{project.name}</Text>
                <Text style={styles.subtitle}>
                  {clip
                    ? `Editing a ${formatClipDuration(clip.duration)} trimmed clip. ` +
                      "New exports are saved to this project; the clip itself is unchanged."
                    : "Your video is ready for editing."}
                </Text>
              </View>
            </ScrollView>
          </View>
        </ScrollView>
      ) : null}
      {!clip && <SubtitleImageMaker ref={subtitleMakerRef} />}
      {!clip && dub && (
        <SubtitleSplitMeasurer
          segments={dub.segments}
          look={look}
          measured={wraps}
          onMeasured={handleMeasured}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.background,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  backButton: {
    width: 40,
    height: 40,
    justifyContent: "center",
  },
  backText: {
    color: C.text,
    fontSize: 34,
  },
  headerTitle: {
    flex: 1,
    color: C.text,
    fontSize: 17,
    fontWeight: "700",
  },
  headerSpacer: {
    width: 40,
  },
  loader: {
    flex: 1,
  },
  messageContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  message: {
    color: C.text,
    fontSize: 15,
  },
  scroll: {
    flex: 1,
  },
  fill: {
    flexGrow: 1,
  },
  headerLandscape: {
    paddingVertical: 2,
  },
  columnsRow: {
    flexDirection: "row",
  },
  fixedColumn: {
    flexGrow: 0,
    flexShrink: 0,
  },
  // Portrait: the two columns read as one page.
  toolsPortrait: {
    paddingTop: 0,
  },
  content: {
    padding: 16,
    gap: 16,
  },
  info: {
    gap: 6,
  },
  projectName: {
    color: C.text,
    fontSize: 18,
    fontWeight: "700",
  },
  subtitle: {
    color: C.secondaryText,
    fontSize: 13,
  },
});
