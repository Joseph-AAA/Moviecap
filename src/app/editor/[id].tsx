import BlurOverlay from "@/components/editor/BlurOverlay";
import BlurPanel from "@/components/editor/BlurPanel";
import LayerImageMaker, {
  type LayerImageMakerHandle,
} from "@/components/editor/LayerImageMaker";
import { liveVolume } from "@/components/editor/liveVolume";
import LockableScrollView, {
  type ScrollLock,
} from "@/components/editor/LockableScrollView";
import LayersTimeline, {
  type TimelineBar,
} from "@/components/editor/LayersTimeline";
import AudioLayersPlayback from "@/components/editor/AudioLayersPlayback";
import AudioPanel from "@/components/editor/AudioPanel";
import { File } from "expo-file-system";
import AddSubtitleModal from "@/components/editor/AddSubtitleModal";
import {
  deleteWhenFree,
  isExportRunning,
} from "@/services/render/activeRenders";
import CommentaryModal from "@/components/editor/CommentaryModal";
import ProgressModal from "@/components/editor/ProgressModal";
import {
  JoinCancelledError,
  joinClipToMain,
  reorderMain,
} from "@/services/joinVideo";
import { joinClipAtEnd } from "@/services/timeline/joinEdit";
import {
  applyPartMove,
  linesPulledApart,
  planPartMove,
} from "@/services/timeline/moveEdit";
import { reuseSameVideoDub } from "@/services/dub/sameVideoStore";

import FrameOverlay from "@/components/editor/FrameOverlay";
import BackgroundBoxOverlay from "@/components/editor/BackgroundBoxOverlay";
import BackgroundPanel, {
  BG_BACK_COLOR,
  BG_BACK_ID,
  BG_MAIN_COLOR,
  BG_MAIN_ID,
} from "@/components/editor/BackgroundPanel";
import FramePanel from "@/components/editor/FramePanel";
import ImageOverlay from "@/components/editor/ImageOverlay";
import VideoLayerOverlay from "@/components/editor/VideoLayerOverlay";
import VideoLayerPanel from "@/components/editor/VideoLayerPanel";
import ImagePanel from "@/components/editor/ImagePanel";
import TextOverlay from "@/components/editor/TextOverlay";
import TextPanel from "@/components/editor/TextPanel";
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
import {
  groupIntoParts,
  splitSecond,
  timeParts,
} from "@/services/dub/subtitleStyle";
import {
  addCommentary,
  addTypedLine,
  hasBothLanguages,
  keepTypedLines,
  swapLanguages,
  typedStartAt,
  deleteLine,
  restoreLine,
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
import PartsBar from "@/components/editor/PartsBar";
import { setPlayingLine } from "@/components/editor/playingLine";
import {
  emptyHistory,
  recordChange,
  redo as redoEdit,
  undo as undoEdit,
} from "@/services/timeline/history";
import {
  mirroredRanges,
  partVolumeRanges,
  toggleSoundAt,
  partsOf,
  setPartEdge,
  splitAt,
  toggleDeleteAt,
  toggleMirrorAt,
} from "@/services/timeline/parts";
import { sameCut } from "@/services/timeline/cutPlan";
import { outputToSource } from "@/services/timeline/stretch";
import EditedPreviewBar, {
  type EditedPreviewStatus,
} from "@/components/editor/EditedPreviewBar";
import {
  type LayerImageInput,
  isRenderingAvailable,
  RenderCancelledError,
  renderEditedPreview,
  smoothPreviewSound,
  type RenderHandle,
} from "@/services/render/renderProject";
import VideoPreview from "@/components/editor/VideoPreview";
import { MovieCapColors as C } from "@/constants/theme";
import { MIRROR_NEW_SETTING } from "@/constants/settings";
import {
  getAppSetting,
  getGeminiKey,
  getMyDefaultPreset,
  getProjectById,
  getProjectEdit,
  saveAppSetting,
  saveGeminiKey,
  saveMyDefaultPreset,
  saveProjectEdit,
  updateProjectSource,
  updateProjectVideoInfo,
} from "@/services/database";
import { createProjectThumbnail } from "@/services/thumbnailService";
import { isFragmentedMp4, repairVideoIfNeeded } from "@/services/videoRepair";
import { createProjectDirectory } from "@/services/videoStorage";
import {
  isAiDubOn,
  applyDefaultEdit,
  applyMyDefault,
  buildTimeline,
  createEmptyEditConfig,
  hasEditEffects,
  presetFromConfig,
  resolveFreezes,
  unapplyDefaultEdit,
} from "@/services/timeline/editTimeline";
import { defaultBackground } from "@/services/timeline/background";
import type {
  AudioLayer,
  BackgroundSettings,
  Box,
  CutSettings,
  DubSegment,
  DubVoice,
  EditConfig,
  ImageLayer,
  MyDefaultPreset,
  Speaker,
  TextLayer,
  VideoLayer,
} from "@/types/edit";
import type { VideoProject } from "@/types/project";
import {
  TranscribeCancelledError,
  transcribeToBurmese,
  type TranscribeHandle,
  type TranscribeStage,
} from "@/services/dub/transcribe";
import type { RecapOptions } from "@/services/dub/gemini";
import {
  makeBurmeseVoice,
  tryVoice,
  withLineRecords,
  VoiceCancelledError,
  type VoiceHandle,
} from "@/services/dub/voice";
import {
  addBlur,
  blurColor,
  blurName,
  deleteBlur,
  updateBlur,
} from "@/services/timeline/blur";
import {
  addAudio,
  addImage,
  addText,
  addVideo,
  audioName,
  deleteAudio,
  deleteImage,
  deleteText,
  deleteVideo,
  imageName,
  LAYER_COLORS,
  textName,
  updateAudio,
  updateImage,
  updateText,
  updateVideo,
  videoName,
} from "@/services/timeline/layers";
import {
  isApplyMyDefaultsOn,
  prepareMyDefaults,
  saveAudioDefault,
  saveBackgroundDefault,
  saveFrameDefault,
  saveImageDefault,
  saveTextDefault,
  saveVideoDefault,
} from "@/services/myDefaultsStore";
import {
  canPickAudioFile,
  deleteLayerFile,
  pickAudioFile,
  pickAudioFromVideo,
  pickLayerImage,
  pickLayerVideo,
} from "@/services/layerFiles";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
} from "react";
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

/** 62.3 -> "1:02.3" */
const formatClock = (t: number) => {
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(1).padStart(4, "0")}`;
};

export default function EditorScreen() {
  // open=dub: opened from Home's "AI Video Dubbing": show the AI Dub section.
  const { id, open } = useLocalSearchParams<{ id: string; open?: string }>();
  const router = useRouter();

  const [project, setProject] = useState<VideoProject | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  // Rewriting a streaming (fragmented) MP4 before it can be opened.
  const [preparingVideo, setPreparingVideo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Non-destructive edit settings (the original video is never changed).
  const [editConfig, setEditConfig] = useState<EditConfig | null>(null);
  const [videoDuration, setVideoDuration] = useState(0);
  // The main video file: the edit's (➕ Join to end makes a new one; ↶ Undo
  // goes back), else the project's own original.
  const editSourceUri = editConfig?.sourceUri;
  const editSourceDuration = editConfig?.sourceDuration ?? 0;
  const mainUri = useMemo(() => {
    const original = project?.originalUri ?? "";
    if (!editSourceUri || !original) return original;
    const plain = (u: string) => decodeURI(u.replace(/^file:\/\//, ""));
    if (plain(editSourceUri) === plain(original)) return original;
    try {
      return new File(editSourceUri).exists ? editSourceUri : original;
    } catch {
      return original;
    }
  }, [editSourceUri, project?.originalUri]);
  // A different main file: its length until the player reports it.
  const [seenMainUri, setSeenMainUri] = useState(mainUri);
  if (mainUri !== seenMainUri) {
    setSeenMainUri(mainUri);
    if (seenMainUri && editSourceDuration > 0)
      setVideoDuration(editSourceDuration);
  }

  // Trim selection reported by the preview; the one Export button uses it.
  const [trimRange, setTrimRange] = useState({ start: 0, end: 0 });
  const handleTrimChange = useCallback((start: number, end: number) => {
    setTrimRange({ start, end });
  }, []);

  // Playhead is kept in a ref: it changes 10x per second and only matters
  // when "Add at playhead" is pressed, so it must not re-render the screen.
  const playheadRef = useRef(0);
  const dubSegmentsRef = useRef<{ start: number; end: number }[]>([]);
  const handlePlayheadChange = useCallback((time: number) => {
    playheadRef.current = time;
    const line = dubSegmentsRef.current.find(
      (s) => time >= s.start && time < s.end,
    );
    setPlayingLine(line ? line.start : -1);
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
  // (Only the scroll views redraw, not the page: see LockableScrollView.)
  const scrollLockRef = useRef<ScrollLock>(new Set());

  // Scroll once to the AI Dub section (opened from "AI Video Dubbing").
  // Portrait: the whole page scrolls (tools sit below the video);
  // landscape: only the tools column does.
  const pageScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const toolsScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const toolsYRef = useRef(0);
  const dubYRef = useRef<number | null>(null);
  const scrolledToDubRef = useRef(open !== "dub");
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollToDubSoon = () => {
    if (scrolledToDubRef.current) return;
    // Wait until the page stops changing size (panels fill in as they load).
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(() => {
      const dubY = dubYRef.current;
      if (dubY === null || scrolledToDubRef.current) return;
      scrolledToDubRef.current = true;
      const landscape =
        Dimensions.get("window").width > Dimensions.get("window").height;
      if (landscape) {
        toolsScrollRef.current?.scrollTo({ y: dubY, animated: true });
      } else {
        pageScrollRef.current?.scrollTo({
          y: toolsYRef.current + dubY,
          animated: true,
        });
      }
    }, 700);
  };
  useEffect(
    () => () => {
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    },
    [],
  );
  const handleDraggingChange = useCallback((isDragging: boolean) => {
    scrollLockRef.current.forEach((setLocked) => setLocked(isDragging));
  }, []);

  useEffect(() => {
    let isActive = true;

    const loadProject = async () => {
      try {
        setIsLoading(true);
        setError(null);

        const [savedProject, savedEdit] = await Promise.all([
          getProjectById(id),
          getProjectEdit(id),
        ]);

        if (!savedProject) {
          throw new Error("Project not found.");
        }

        // A streaming (fragmented) MP4 imported before this fix: the player
        // can't tell its length, so rewrite it once as a normal MP4.
        if (await isFragmentedMp4(savedProject.originalUri)) {
          if (isActive) setPreparingVideo(true);
          const repaired = await repairVideoIfNeeded(savedProject.originalUri);
          if (repaired) {
            const thumbnailUri = savedProject.thumbnailUri
              ? null
              : await createProjectThumbnail(
                  savedProject.originalUri,
                  createProjectDirectory(savedProject.id),
                ).catch(() => null);
            const durationMs = repaired.duration * 1000;
            await updateProjectVideoInfo(
              savedProject.id,
              thumbnailUri,
              durationMs,
            ).catch(() => {});
            if (thumbnailUri) savedProject.thumbnailUri = thumbnailUri;
            if (durationMs > 0) savedProject.duration = durationMs;
          }
          if (isActive) setPreparingVideo(false);
        }

        if (isActive) {
          setProject(savedProject);
          setEditConfig(savedEdit);
        }
      } catch (err) {
        console.error("Failed to load project:", err);

        if (isActive) {
          setError("Could not load this project.");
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
  }, [id]);

  // ---- Changes show IMMEDIATELY and are saved in order in the background:
  // quick drags are never dropped, and nothing waits for the database (while
  // the video plays on a small phone its answer can take half a minute).
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  // ✋ "Move picture inside" for the selected ▢ / ◯ logo: drags on the video
  // move the picture inside its shape. Ends when another layer is picked.
  const [logoAdjustId, setLogoAdjustId] = useState<string | null>(null);
  if (logoAdjustId && logoAdjustId !== selectedLayerId) setLogoAdjustId(null);
  const latestEditRef = useRef<EditConfig | null>(null);
  useEffect(() => {
    latestEditRef.current = editConfig;
  }, [editConfig]);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());

  // ---- ↶ Undo / ↷ Redo: the last 30 changes while this page is open
  // (starts empty each time; AI Dub keeps its own line Undo).
  const historyRef = useRef(emptyHistory());
  const [historyCounts, setHistoryCounts] = useState({ undo: 0, redo: 0 });
  const setHistory = (next: ReturnType<typeof emptyHistory>) => {
    historyRef.current = next;
    setHistoryCounts((old) =>
      old.undo === next.past.length && old.redo === next.future.length
        ? old
        : { undo: next.past.length, redo: next.future.length },
    );
  };
  function remember(before: EditConfig, after: EditConfig) {
    setHistory(recordChange(historyRef.current, before, after, Date.now()));
  }

  // Files of deleted/replaced layers are removed only when leaving the page,
  // and only if no longer used, so ↶ Undo can bring the layer back.
  const trashRef = useRef<string[]>([]);
  const trashLater = (uri: string) => {
    trashRef.current.push(uri);
  };
  useEffect(
    () => () => {
      const used = JSON.stringify(latestEditRef.current ?? {});
      for (const uri of trashRef.current) {
        // A running export may still need it: deleted once it is done.
        if (!used.includes(uri))
          deleteWhenFree(uri, () => deleteLayerFile(uri));
      }
      trashRef.current = [];
    },
    [],
  );

  const editNow = (
    makeNext: (base: EditConfig) => EditConfig,
    options?: { fromHistory?: boolean },
  ) => {
    if (!project || !videoDuration) return;
    const current = latestEditRef.current;
    const base = current
      ? { ...current, sourceDuration: videoDuration }
      : createEmptyEditConfig(project.originalUri, videoDuration);
    const next = makeNext(base);
    if (!options?.fromHistory) remember(base, next);
    latestEditRef.current = next;
    setEditConfig(next);

    const projectId = project.id;
    saveQueueRef.current = saveQueueRef.current
      .then(() => saveProjectEdit(projectId, next))
      .catch((err) => {
        console.error("Failed to save the edit:", err);
        Alert.alert(
          "Could not save",
          "Your last change was not saved. Please try again.",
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
    if (newId) setSelectedLayerId(newId);
  };
  const handleDeleteBlur = (blurId: string) => {
    editNow((base) => deleteBlur(base, blurId));
    setSelectedLayerId((current) => (current === blurId ? null : current));
  };

  // ---- Text layers: added at the playhead, picked like blurs.
  const handleAddText = () => {
    let newId: string | null = null;
    editNow((base) => {
      const result = addText(base, playheadRef.current);
      newId = result.id;
      return result.config;
    });
    if (newId) setSelectedLayerId(newId);
  };
  const handleChangeText = (textId: string, patch: Partial<TextLayer>) =>
    editNow((base) => updateText(base, textId, patch));
  const handleDeleteText = (textId: string) => {
    editNow((base) => deleteText(base, textId));
    setSelectedLayerId((current) => (current === textId ? null : current));
  };
  // ---- Image layers: picked from the gallery, copied into the project.
  const [imageBusy, setImageBusy] = useState(false);
  const pickImage = async () => {
    if (!project) return null;
    setImageBusy(true);
    try {
      return await pickLayerImage(project.id);
    } catch (err) {
      Alert.alert(
        "Could not add the image",
        err instanceof Error ? err.message : String(err),
      );
      return null;
    } finally {
      setImageBusy(false);
    }
  };
  const handleAddImage = async () => {
    const file = await pickImage();
    if (!file) return;
    let newId: string | null = null;
    editNow((base) => {
      const result = addImage(base, playheadRef.current, file);
      newId = result.id;
      return result.config;
    });
    if (newId) setSelectedLayerId(newId);
  };
  const handleReplaceImage = async (imageId: string) => {
    const old = latestEditRef.current?.custom.images?.find(
      (i) => i.id === imageId,
    );
    const file = await pickImage();
    if (!file) return;
    editNow((base) =>
      updateImage(base, imageId, {
        uri: file.uri,
        aspect: file.width > 0 ? file.height / file.width : 1,
      }),
    );
    if (old) trashLater(old.uri);
  };
  const handleChangeImage = (imageId: string, patch: Partial<ImageLayer>) =>
    editNow((base) => updateImage(base, imageId, patch));
  const handleDeleteImage = (imageId: string) => {
    const old = latestEditRef.current?.custom.images?.find(
      (i) => i.id === imageId,
    );
    editNow((base) => deleteImage(base, imageId));
    setSelectedLayerId((current) => (current === imageId ? null : current));
    if (old) trashLater(old.uri);
  };

  // ---- Your own audio (music / voice-over), mixed with the video's sound.
  const [audioBusy, setAudioBusy] = useState(false);
  const addAudioFrom = async (
    pick: (
      projectId: string,
    ) => Promise<{ uri: string; duration: number; name: string } | null>,
  ) => {
    if (!project) return;
    setAudioBusy(true);
    try {
      const file = await pick(project.id);
      if (!file) return;
      let newId: string | null = null;
      editNow((base) => {
        const result = addAudio(base, playheadRef.current, file);
        newId = result.id;
        const next = result.config;
        // No Burmese voice playing: make sure the original isn't left muted
        // (AI Dub mutes it) when the first own sound is added.
        const voiceOn = isAiDubOn(next) && Boolean(next.dub?.voice);
        return !voiceOn &&
          (base.custom.audios ?? []).length === 0 &&
          next.audio.originalVolume === 0
          ? { ...next, audio: { ...next.audio, originalVolume: 1 } }
          : next;
      });
      if (newId) setSelectedLayerId(newId);
    } catch (err) {
      Alert.alert(
        "Could not add the sound",
        err instanceof Error ? err.message : String(err),
      );
    } finally {
      setAudioBusy(false);
    }
  };
  const handleChangeAudio = (
    audioId: string,
    patch: Partial<AudioLayer>,
    final: boolean,
  ) => {
    if (final) editNow((base) => updateAudio(base, audioId, patch));
  };
  const handleDeleteAudio = (audioId: string) => {
    const old = latestEditRef.current?.custom.audios?.find(
      (a) => a.id === audioId,
    );
    editNow((base) => deleteAudio(base, audioId));
    setSelectedLayerId((current) => (current === audioId ? null : current));
    if (old) trashLater(old.uri);
  };

  // ---- Video on video (picture-in-picture).
  const [videoBusy, setVideoBusy] = useState(false);
  const handleAddVideo = async () => {
    if (!project) return;
    setVideoBusy(true);
    try {
      const file = await pickLayerVideo(project.id);
      if (!file) return;
      let newId: string | null = null;
      editNow((base) => {
        const result = addVideo(base, playheadRef.current, file);
        newId = result.id;
        return result.config;
      });
      if (newId) setSelectedLayerId(newId);
    } catch (err) {
      Alert.alert(
        "Could not add the video",
        err instanceof Error ? err.message : String(err),
      );
    } finally {
      setVideoBusy(false);
    }
  };
  const handleChangeVideo = (
    videoId: string,
    patch: Partial<VideoLayer>,
    final = true,
  ) => {
    if (final) editNow((base) => updateVideo(base, videoId, patch));
  };
  const handleDeleteVideo = (videoId: string) => {
    const old = latestEditRef.current?.custom.videos?.find(
      (v) => v.id === videoId,
    );
    editNow((base) => deleteVideo(base, videoId));
    setSelectedLayerId((current) => (current === videoId ? null : current));
    if (old) trashLater(old.uri);
  };

  // ---- ➕ Join a video layer to the END of the main video: a new main file
  // (main + clip) is written once; the edit points at it (so ↶ Undo goes
  // back to the old file, which is kept until leaving the page).
  const [joinProgress, setJoinProgress] = useState<number | null>(null);
  const [joinTitle, setJoinTitle] = useState("Joining videos…");
  const joinCancelRef = useRef<(() => void) | null>(null);
  const handleJoinToEnd = (videoId: string) => {
    const config = latestEditRef.current;
    const layer = config?.custom.videos?.find((v) => v.id === videoId);
    if (!project || !layer || !videoDuration) return;
    if (!isRenderingAvailable()) {
      Alert.alert(
        "Not available",
        "Joining videos needs the latest MovieCap app build.",
      );
      return;
    }
    const length = Math.max(0.1, layer.end - layer.start);
    Alert.alert(
      "Join to end of main video?",
      `“${layer.name}” (${length.toFixed(1)} s) plays after the main video, ` +
        `which becomes about ${(videoDuration + length).toFixed(1)} s long. ` +
        "Your subtitles, voice and effects stay where they are. The whole video " +
        "is saved again once, which can take a while for long videos. " +
        "↶ Undo brings the old video back.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Join",
          onPress: () => {
            setJoinTitle("Joining videos…");
            setJoinProgress(0);
            const job = joinClipToMain(
              project.id,
              mainUri,
              {
                uri: layer.uri,
                offset: layer.offset,
                length,
                hasAudio: layer.hasAudio,
              },
              setJoinProgress,
            );
            joinCancelRef.current = job.cancel;
            job.done
              .then(({ uri, duration }) => {
                editNow((base) =>
                  joinClipAtEnd(base, {
                    uri,
                    duration,
                    layerId: layer.id,
                    partId: `part-j${Date.now().toString(36)}`,
                  }),
                );
                setSelectedLayerId(null);
                setVideoDuration(duration);
                // Kept for ↶ Undo; removed on leaving if no longer used.
                trashLater(mainUri);
                trashLater(layer.uri);
                trashLater(uri);
              })
              .catch((err) => {
                if (err instanceof JoinCancelledError) return;
                console.warn("Join failed:", err);
                Alert.alert(
                  "Could not join the videos",
                  err instanceof Error ? err.message : String(err),
                );
              })
              .finally(() => {
                joinCancelRef.current = null;
                setJoinProgress(null);
              });
          },
        },
      ],
    );
  };
  // ✋ Move a part (long-press it on the strip, drop it between two other
  // parts): the main video is saved again in the new order, then everything
  // that starts inside a part goes with it (moveEdit). ↶ Undo goes back to
  // the old file, which is kept until leaving the page.
  const handleMovePart = (partId: string, toIndex: number) => {
    const config = latestEditRef.current;
    if (!project || !config || !videoDuration) return;
    const current = { ...config, sourceDuration: videoDuration };
    const move = planPartMove(current, partId, toIndex);
    if (!move) return;
    if (!isRenderingAvailable()) {
      Alert.alert(
        "Not available",
        "Moving parts needs the latest MovieCap app build.",
      );
      return;
    }
    const number = partsOf(current).findIndex((p) => p.id === partId) + 1;
    const apart = linesPulledApart(current, move.parts);
    Alert.alert(
      `Move part ${number} here?`,
      "Its subtitles, voice, text, logos and effects go with it. Music stays " +
        "where it is. The whole video is saved again once, which can take a " +
        "while for long videos. ↶ Undo puts it back." +
        (apart > 0
          ? `\n\n⚠ ${apart === 1 ? "1 subtitle is" : `${apart} subtitles are`} ` +
            "spoken across a split. It goes with the part where most of it " +
            "is, so the other part may have no voice there. Better: split " +
            "between two subtitles."
          : ""),
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Move",
          onPress: () => {
            setJoinTitle("Moving parts…");
            setJoinProgress(0);
            const job = reorderMain(
              project.id,
              mainUri,
              move.pieces,
              setJoinProgress,
            );
            joinCancelRef.current = job.cancel;
            job.done
              .then(({ uri }) => {
                editNow((base) => applyPartMove(base, move.parts, uri));
                const moved = move.parts.find((p) => p.id === partId);
                if (moved)
                  setSeekRequest({ time: moved.start, key: Date.now() });
                // Kept for ↶ Undo; removed on leaving if no longer used.
                trashLater(mainUri);
                trashLater(uri);
              })
              .catch((err) => {
                if (err instanceof JoinCancelledError) return;
                console.warn("Move part failed:", err);
                Alert.alert(
                  "Could not move the part",
                  err instanceof Error ? err.message : String(err),
                );
              })
              .finally(() => {
                joinCancelRef.current = null;
                setJoinProgress(null);
              });
          },
        },
      ],
    );
  };

  // The main video file in the edit changed (a join, or ↶ Undo / ↷ Redo of
  // one): remember it for the project (list, other screens).
  const savedMainRef = useRef<string | null>(null);
  useEffect(() => {
    if (!project || !mainUri) return;
    // The file the project record points at (first time: its own original).
    savedMainRef.current ??= project.originalUri;
    if (mainUri === savedMainRef.current) return;
    savedMainRef.current = mainUri;
    updateProjectSource(project.id, mainUri, editSourceDuration * 1000).catch(
      (err) => console.warn("Could not save the main video:", err),
    );
  }, [mainUri, editSourceDuration, project]);

  // ---- Background behind a cut, smaller video.
  // While a box is dragged on the preview it follows the finger here; it
  // is saved on release.
  const [bgDraft, setBgDraft] = useState<BackgroundSettings | null>(null);
  const [bgBusy, setBgBusy] = useState(false);
  const setBackground = (next: BackgroundSettings) => {
    const old = latestEditRef.current?.background?.source;
    editNow((base) => ({ ...base, background: next }));
    // A replaced own image/video file is no longer needed.
    if (old && old.kind !== "default" && old.uri !== next.source?.uri)
      trashLater(old.uri);
  };
  const currentBackground = (): BackgroundSettings =>
    latestEditRef.current?.background ?? defaultBackground(videoDuration);
  const handlePickBackground = async (kind: "image" | "video") => {
    if (!project) return;
    setBgBusy(true);
    try {
      const bg = currentBackground();
      if (kind === "image") {
        const file = await pickLayerImage(project.id);
        if (!file) return;
        setBackground({
          ...bg,
          enabled: true,
          source: {
            kind: "image",
            uri: file.uri,
            name: "Image",
            fileDuration: 0,
            offset: 0,
            start: 0,
            end: videoDuration,
          },
        });
      } else {
        const file = await pickLayerVideo(project.id);
        if (!file) return;
        setBackground({
          ...bg,
          enabled: true,
          source: {
            kind: "video",
            uri: file.uri,
            name: file.name,
            fileDuration: file.duration,
            offset: 0,
            start: 0,
            end: videoDuration,
          },
        });
      }
    } catch (err) {
      Alert.alert(
        "Could not add the background",
        err instanceof Error ? err.message : String(err),
      );
    } finally {
      setBgBusy(false);
    }
  };
  const handleBackgroundBox = (which: string, box: Box, final: boolean) => {
    const bg = currentBackground();
    const next =
      which === BG_MAIN_ID
        ? { ...bg, videoBox: box }
        : { ...bg, backgroundBox: box };
    if (final) {
      setBgDraft(null);
      editNow((base) => ({ ...base, background: next }));
    } else {
      setBgDraft(next);
    }
  };
  // ✂ Split: cut the part under the playhead into two there.
  const handleSplitPart = () => {
    if (!project || !videoDuration) return;
    const config = latestEditRef.current;
    const next = splitAt(
      config
        ? { ...config, sourceDuration: videoDuration }
        : createEmptyEditConfig(project.originalUri, videoDuration),
      playheadRef.current,
    );
    if (!next) {
      Alert.alert(
        "Can't split here",
        "Move the white line a little: it is too close to the start, the end or another split.",
      );
      return;
    }
    editNow(() => next);
  };
  const handleUndo = () => {
    const current = latestEditRef.current;
    const step = current && undoEdit(historyRef.current, current);
    if (!step) return;
    setHistory(step.history);
    setBgDraft(null);
    editNow(() => step.config, { fromHistory: true });
  };
  const handleRedo = () => {
    const current = latestEditRef.current;
    const step = current && redoEdit(historyRef.current, current);
    if (!step) return;
    setHistory(step.history);
    setBgDraft(null);
    editNow(() => step.config, { fromHistory: true });
  };

  // ⇋ Mirror on/off for the part under the playhead (no split: the whole video).
  const handleMirrorPart = () => {
    const time = playheadRef.current;
    editNow((base) => toggleMirrorAt(base, time));
  };
  // 🔊 Sound on/off for the part under the playhead.
  const handleSoundPart = () => {
    const time = playheadRef.current;
    editNow((base) => toggleSoundAt(base, time));
  };
  // 🗑 Delete the part under the playhead (↶ Undo brings it back).
  const handleDeletePart = () => {
    const config = latestEditRef.current;
    if (!config) return;
    const index = partsOf(config).findIndex(
      (p) => playheadRef.current >= p.start && playheadRef.current < p.end,
    );
    if (index >= 0 && partsOf(config)[index].deleted) return;
    const next = toggleDeleteAt(config, playheadRef.current);
    if (!next) {
      Alert.alert(
        "Can't delete",
        "This is the only part left. A video needs at least one part.",
      );
      return;
    }
    editNow(() => next);
  };
  // A part's blue handle moved: shorten (or lengthen) it.
  const handlePartEdge = (
    partId: string,
    side: "start" | "end",
    time: number,
  ) => editNow((base) => setPartEdge(base, partId, side, time));
  const parts = useMemo(() => partsOf(editConfig), [editConfig]);
  const mirrored = useMemo(() => mirroredRanges(editConfig), [editConfig]);
  // With a Burmese voice or your own audio, the original sound plays ONLY
  // on parts with 🔊 Sound on.
  const soundOnlyOn = Boolean(
    editConfig &&
    ((isAiDubOn(editConfig) && editConfig.dub?.voice) ||
      (editConfig.custom.audios ?? []).length > 0),
  );
  const partVolumes = useMemo(
    () => partVolumeRanges(editConfig, soundOnlyOn),
    [editConfig, soundOnlyOn],
  );

  const handleBackgroundDefault = () => {
    const bg = latestEditRef.current?.background;
    if (!bg) return;
    saveBackgroundDefault(bg)
      .then(() =>
        Alert.alert(
          "⭐ Saved as default",
          "New videos will get this background and sizes. See ⚙ Settings → My defaults.",
        ),
      )
      .catch((err) =>
        Alert.alert(
          "Could not save",
          err instanceof Error ? err.message : String(err),
        ),
      );
  };

  // "⭐ Set as default": this item is added to every NEW video.
  const handleSetDefault = (
    kind: "text" | "image" | "video" | "audio" | "frame",
    layerId?: string,
  ) => {
    const config = latestEditRef.current;
    if (!config || !videoDuration) return;
    const custom = config.custom;
    const save =
      kind === "frame"
        ? saveFrameDefault(config.frame ?? null)
        : kind === "text"
          ? (() => {
              const t = custom.texts?.find((x) => x.id === layerId);
              return t ? saveTextDefault(t, videoDuration) : null;
            })()
          : kind === "image"
            ? (() => {
                const i = custom.images?.find((x) => x.id === layerId);
                return i ? saveImageDefault(i, videoDuration) : null;
              })()
            : kind === "video"
              ? (() => {
                  const v = custom.videos?.find((x) => x.id === layerId);
                  return v ? saveVideoDefault(v, videoDuration) : null;
                })()
              : (() => {
                  const a = custom.audios?.find((x) => x.id === layerId);
                  return a ? saveAudioDefault(a, videoDuration) : null;
                })();
    if (!save) return;
    save
      .then(() =>
        Alert.alert(
          "⭐ Saved as default",
          kind === "frame"
            ? "New videos will get this frame."
            : "New videos will get this too (same place, size and timing). See ⚙ Settings → My defaults.",
        ),
      )
      .catch((err) =>
        Alert.alert(
          "Could not save",
          err instanceof Error ? err.message : String(err),
        ),
      );
  };

  // LAYERS timeline: move/resize a bar of any kind.
  const handleLayerTimes = (layerId: string, start: number, end: number) =>
    editNow((base) =>
      layerId === BG_BACK_ID
        ? base.background?.source
          ? {
              ...base,
              background: {
                ...base.background,
                source: { ...base.background.source, start, end },
              },
            }
          : base
        : layerId.startsWith("text-")
          ? updateText(base, layerId, { start, end })
          : layerId.startsWith("image-")
            ? updateImage(base, layerId, { start, end })
            : layerId.startsWith("audio-")
              ? updateAudio(base, layerId, { start, end })
              : layerId.startsWith("video-")
                ? updateVideo(base, layerId, { start, end })
                : updateBlur(base, layerId, { start, end }),
    );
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
  // AI Dub switch: off = no Burmese subtitles or voice (kept for later).
  const dubOn = editConfig ? isAiDubOn(editConfig) : true;
  const liveDub = dubOn ? dub : null;
  const setDubOn = (on: boolean) =>
    editNow((base) => ({ ...base, aiDubEnabled: on }));
  useEffect(() => {
    dubSegmentsRef.current = dub?.segments ?? [];
  }, [dub]);

  // The voice step is defined further down; reached through this ref.
  const makeVoiceRef = useRef<
    ((voice: string, lines?: DubSegment[]) => void) | null
  >(null);
  // Translate or Suggest story, then the Burmese voice (the one used before).
  const handleStartDub = (recap?: RecapOptions) => {
    if (!project || !videoDuration || !geminiKey) return;
    const voiceName = latestEditRef.current?.dub?.voice?.name ?? DEFAULT_VOICE;
    setDubError(null);
    setDubStage("audio");
    const handle = transcribeToBurmese(
      mainUri,
      videoDuration,
      geminiKey,
      setDubStage,
      recap,
    );
    dubHandleRef.current = handle;
    handle.done
      .then((track) => {
        // Subtitles the user typed (✏️ Add Subtitle) are kept.
        editNow((base) => ({
          ...base,
          dub: {
            ...track,
            segments: keepTypedLines(track.segments, base.dub?.segments),
            cut: base.dub?.cut,
          },
        }));
        // Straight on to the voice (typed subtitles are spoken too).
        if (track.segments.length > 0) {
          makeVoiceRef.current?.(
            voiceName,
            latestEditRef.current?.dub?.segments ?? track.segments,
          );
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
  // First time for this video: the same video may have been done in another
  // project; its lines and voice can be used again without Gemini.
  const handleChooseDub = async (recap?: RecapOptions) => {
    if (!project) return;
    const lines = latestEditRef.current?.dub?.segments ?? [];
    // "Make new lines" was confirmed already.
    if (lines.some((s) => !s.typed)) {
      handleStartDub(recap);
      return;
    }
    const askToSend = () =>
      Alert.alert(
        recap ? "Send the video to Gemini?" : "Send the sound to Gemini?",
        recap
          ? `A small copy of the video (pictures and sound) is sent to Google Gemini, which suggests ${recap.language === "english" ? "an English" : "a Burmese"} story narration. Then the voice is made.`
          : "The video's sound is sent to Google Gemini to be understood and translated. Then the Burmese voice is made.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Send", onPress: () => handleStartDub(recap) },
        ],
      );
    // Typed subtitles or other wishes than last time (an English story is
    // never an old Burmese one): always new lines.
    if (
      lines.length > 0 ||
      recap?.length === "short" ||
      recap?.tone ||
      recap?.language === "english"
    ) {
      askToSend();
      return;
    }
    setDubError(null);
    const reused = await reuseSameVideoDub(
      project,
      recap ? "recap" : "dialogue",
    ).catch((err) => {
      console.warn("Same-video check failed:", err);
      return null;
    });
    if (!reused) {
      askToSend();
      return;
    }
    Alert.alert(
      "You did this video before",
      "Use the same Burmese lines and voice again? It is quick and uses little or no Gemini credit.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Make new", onPress: askToSend },
        {
          text: "Use again",
          onPress: () => {
            editNow((base) => ({ ...base, dub: reused.dub }));
            makeVoiceRef.current?.(
              reused.voiceName ?? DEFAULT_VOICE,
              reused.dub.segments,
            );
          },
        },
      ],
    );
  };
  // A freshly imported video is set up automatically the first time it is
  // opened here: Default Edit, background, mirror and My defaults. Nothing is
  // sent to Gemini. Only once, and never for older projects.
  const autoDubCheckedRef = useRef(false);
  useEffect(() => {
    if (autoDubCheckedRef.current || !project || !videoDuration) return;
    autoDubCheckedRef.current = true;
    const key = `autoDub:${project.id}`;
    getAppSetting(key)
      .then((value) => {
        if (value !== "1") return;
        saveAppSetting(key, "done").catch(() => {});
        // 1. Default Edit (transitions + zoom-in freezes), like Apply Default.
        editNow((base) => (base.defaultEdit ? base : applyDefaultEdit(base)));
        // 1a. Background: cut 10 px, 80% centred, the default background video.
        editNow((base) =>
          base.background !== undefined
            ? base
            : { ...base, background: defaultBackground(base.sourceDuration) },
        );
        // 1a. ⇋ Mirror the whole video, unless switched off in ⚙ Settings.
        getAppSetting(MIRROR_NEW_SETTING)
          .catch(() => null)
          .then((mirror) => {
            if (mirror === "off") return;
            editNow((base) => (base.parts ? base : toggleMirrorAt(base, 0)));
          });
        // 1b. My defaults (title text, logo, video logo, music, frame).
        void isApplyMyDefaultsOn()
          .then((on) => (on ? prepareMyDefaults(project.id) : null))
          .then((add) => {
            if (add) editNow(add);
          })
          .catch((err) => console.warn("My defaults not added:", err));
        // AI Dub waits: the user chooses Translate or Suggest story.
      })
      .catch(() => {});
    // Runs once the project and video length are known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, videoDuration]);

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
  // What making the voice is waiting for (e.g. Gemini's limit), or null.
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const voiceHandleRef = useRef<VoiceHandle | null>(null);
  useEffect(() => () => voiceHandleRef.current?.cancel(), []);

  const handleMakeVoice = (
    voiceName: string,
    lines?: DubSegment[],
    options?: { existing?: DubVoice | null; cut?: CutSettings | null },
  ) => {
    const segments = lines ?? dub?.segments;
    if (!project || !videoDuration || !segments?.length) return;
    // Lines that only change place need no key (nothing is sent to Gemini).
    const nothingToSpeak =
      options?.existing != null &&
      options.existing.name === voiceName &&
      changes?.respeak.length === 0;
    if (!geminiKey && !nothingToSpeak) return;
    setVoiceError(null);
    setVoiceProgress({ done: 0, total: segments.length });
    const handle = makeBurmeseVoice(
      project.id,
      segments,
      voiceName,
      geminiKey ?? "",
      videoDuration,
      (done, total) => setVoiceProgress({ done, total }),
      options?.existing ?? null,
      // Deleted lines keep their voice pieces (restorable without Gemini).
      lines ? [] : (dub?.deleted ?? []).map((s) => s.id),
      setVoiceStatus,
      options?.cut !== undefined
        ? options.cut
        : (latestEditRef.current?.dub?.cut ?? null),
      latestEditRef.current?.dub?.skip,
    );
    voiceHandleRef.current = handle;
    handle.done
      .then((voice) => {
        // Lines Gemini never answered were skipped: say so (Apply changes
        // makes only those).
        const missing = segments.length - voice.lineCount;
        if (missing > 0)
          setVoiceError(
            `${missing} ${missing === 1 ? "line" : "lines"} got no voice (Gemini did not answer). ` +
              "Tap “Apply changes” to make only those.",
          );
        editNow((base) => {
          if (!base.dub) return base;
          const first = !base.dub.voice;
          return {
            ...base,
            dub: { ...base.dub, voice },
            // First voice: Burmese at 40%, the original sound muted (defaults);
            // a recap narration keeps the movie's sound quietly underneath.
            audio: first
              ? {
                  ...base.audio,
                  originalVolume:
                    base.dub.mode === "recap" ? 0.15 : DEFAULT_ORIGINAL_VOLUME,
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
        setVoiceStatus(null);
      });
  };
  useEffect(() => {
    makeVoiceRef.current = handleMakeVoice;
  });
  // 🗣 Speak the story in its other language: the two texts swap places
  // (and so do their subtitle switches), then the voice is made again. No
  // new story from Gemini; lines that keep their words keep their voice.
  const handleSwapVoice = () => {
    const current = latestEditRef.current?.dub;
    if (!current || !hasBothLanguages(current) || voiceProgress) return;
    const swapped = swapLanguages(current);
    editNow((base) =>
      base.dub
        ? {
            ...base,
            dub: swapLanguages(base.dub),
            subtitles: {
              ...base.subtitles,
              burnIn: base.subtitles.both === true,
              both: base.subtitles.burnIn !== false,
            },
          }
        : base,
    );
    handleMakeVoice(voiceTrack?.name ?? DEFAULT_VOICE, swapped.segments, {
      existing: voiceTrack,
    });
  };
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
      // Heard live, straight from the players (no page redraw per move).
      liveVolume.set(kind, value);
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
      ? voiceChanges(
          dub.segments,
          voiceTrack.lines,
          { setting: voiceTrack.name, madeWith: voiceTrack.name },
          voiceTrack.spare,
        )
      : null;
  const editedIds = new Set(
    changes ? [...changes.respeak, ...changes.moved] : [],
  );
  const pendingVoice = {
    total: changes
      ? changes.respeak.length + changes.moved.length + changes.removed.length
      : 0,
    respeak: changes?.respeak.length ?? 0,
    cut: Boolean(voiceTrack) && !sameCut(dub?.cut, voiceTrack?.cut),
  };
  // ✂ Cut to voice: the saved line pieces are only placed again (nothing is
  // sent to Gemini). With edited lines waiting, "Apply changes" does both.
  const handleCut = (cut: CutSettings | null) => {
    editNow((base) =>
      base.dub ? { ...base, dub: { ...base.dub, cut } } : base,
    );
    if (!voiceTrack || pendingVoice.respeak > 0) return;
    handleMakeVoice(voiceTrack.name, undefined, { existing: voiceTrack, cut });
  };
  const handleSaveLine = (patch: {
    text: string;
    second?: string;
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
  // Deleted lines go to a "Deleted lines" list and can be restored; right
  // after a delete, an Undo bar shows for a few seconds.
  const [undoLineId, setUndoLineId] = useState<string | null>(null);
  useEffect(() => {
    if (!undoLineId) return;
    const timer = setTimeout(() => setUndoLineId(null), 6000);
    return () => clearTimeout(timer);
  }, [undoLineId]);
  const handleDeleteLine = () => {
    const id = editingLineId;
    setEditingLineId(null);
    if (!id) return;
    editNow((base) =>
      base.dub ? { ...base, dub: deleteLine(base.dub, id) } : base,
    );
    setUndoLineId(id);
  };
  // "⏸ Add commentary here": the video freezes at the playhead while the
  // narrator comments (then "Apply changes" makes its voice).
  const [commentAt, setCommentAt] = useState<number | null>(null);
  const handleAddCommentary = (text: string, seconds: number) => {
    const at = commentAt;
    setCommentAt(null);
    if (at === null) return;
    editNow((base) =>
      base.dub
        ? {
            ...base,
            dub: {
              ...base.dub,
              segments: addCommentary(
                base.dub.segments,
                at,
                text,
                seconds,
                `comment-${Date.now().toString(36)}`,
              ),
            },
          }
        : base,
    );
  };
  // "✏️ Add Subtitle here": a line typed in any language at the playhead
  // (then "Apply changes" gives it a voice, spoken as written).
  const [subtitleAt, setSubtitleAt] = useState<number | null>(null);
  const handleAddSubtitle = (text: string, start: number, end: number) => {
    setSubtitleAt(null);
    const id = `typed-${Date.now().toString(36)}`;
    editNow((base) => ({
      ...base,
      dub: base.dub
        ? {
            ...base.dub,
            segments: addTypedLine(base.dub.segments, start, end, text, id),
          }
        : {
            // No AI lines yet (e.g. a video without speech).
            sourceLanguage: "",
            segments: addTypedLine([], start, end, text, id),
            model: "typed",
            generatedAt: new Date().toISOString(),
          },
    }));
  };
  const typedFirstCount =
    dub && !voiceTrack && dub.segments.every((s) => s.typed)
      ? dub.segments.length
      : 0;
  const handleRestoreLine = (id: string) => {
    setUndoLineId(null);
    editNow((base) =>
      base.dub ? { ...base, dub: restoreLine(base.dub, id) } : base,
    );
  };
  const handleApplyChanges = () => {
    if (!voiceTrack) return;
    handleMakeVoice(voiceTrack.name, undefined, { existing: voiceTrack });
  };
  // ✋ A part was moved (or ↶ Undo / ↷ Redo of a move): the voice lines
  // only changed place, so the voice track is placed again by itself (the
  // saved line pieces are reused: nothing is sent to Gemini).
  const placedMainRef = useRef<string | null>(null);
  useEffect(() => {
    if (!mainUri) return;
    const before = placedMainRef.current;
    placedMainRef.current = mainUri;
    if (!before || before === mainUri) return;
    if (
      !changes ||
      changes.respeak.length > 0 ||
      changes.moved.length === 0 ||
      voiceProgress
    )
      return;
    // Started just after this screen update (not inside it).
    const timer = setTimeout(handleApplyChanges, 0);
    return () => clearTimeout(timer);
    // Only when the main video file changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mainUri]);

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
        scale: next.scale,
        color: next.color,
        box: next.box,
        font: next.font,
      },
    }));
  const [wraps, setWraps] = useState<Record<string, string[]>>({});
  const handleMeasured = useCallback((key: string, lines: string[]) => {
    setWraps((w) => (w[key] ? w : { ...w, [key]: lines }));
  }, []);
  // Two subtitle switches, each for the preview AND the export: the spoken
  // language's (on top) and the 2nd language's (a story's translation).
  const showMain = editConfig?.subtitles.burnIn !== false;
  const showBoth = editConfig?.subtitles.both === true;
  const subtitleCues = useMemo(
    () =>
      (dub?.segments ?? []).flatMap((s) => {
        const lines = wraps[splitKey(s, look)];
        const parts = lines ? groupIntoParts(lines) : [s.text];
        const texts = parts.length ? parts : [s.text];
        // Shown while the line is heard (a line that waits for the one
        // before shows late too; an edited line: at its own times until the
        // changes are applied). Older voices: at the line's own times.
        const placed = dub?.voice?.lines?.[s.id];
        const spoken = dub?.voice?.spoken?.[s.id];
        const slowParts = dub?.voice?.slowParts ?? [];
        const cues =
          dubOn &&
          spoken &&
          placed &&
          placed.start === s.start &&
          placed.end === s.end
            ? timeParts(texts, spoken.start, spoken.end).map((cue) => ({
                ...cue,
                start: outputToSource(cue.start, slowParts),
                end: outputToSource(cue.end, slowParts),
              }))
            : timeParts(texts, s.start, s.end);
        // The 2nd language goes with the parts, split at spaces.
        const seconds =
          showBoth && s.second ? splitSecond(s.second, cues.length) : null;
        if (showMain)
          return seconds
            ? cues.map((cue, i) => ({ ...cue, second: seconds[i] }))
            : cues;
        // Only the 2nd language: it alone, at the normal size.
        return seconds
          ? cues.map((cue, i) => ({ ...cue, text: seconds[i] }))
          : [];
      }),
    [dub?.segments, dub?.voice, dubOn, wraps, look, showMain, showBoth],
  );

  // Burmese subtitles burned into the export: drawn as images on Export.
  const subtitleMakerRef = useRef<SubtitleImageMakerHandle>(null);
  const burnIn = showMain;
  const prepareSubtitles =
    liveDub && subtitleCues.length > 0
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

  const [seekRequest, setSeekRequest] = useState<{
    time: number;
    key: number;
  } | null>(null);

  const changeBlurIntensity = (blurId: string, intensity: number) =>
    editNow((base) => updateBlur(base, blurId, { intensity }));
  const blurs = editConfig?.custom.blurs ?? [];
  const texts = editConfig?.custom.texts ?? [];
  const images = editConfig?.custom.images ?? [];
  const audios = editConfig?.custom.audios ?? [];
  const videos = editConfig?.custom.videos ?? [];
  // ✋ mode only matters for a logo with a ▢ / ◯ shape.
  const adjustedLogo = logoAdjustId
    ? (images.find((i) => i.id === logoAdjustId) ??
      videos.find((v) => v.id === logoAdjustId))
    : undefined;
  const shapedAdjustId =
    adjustedLogo?.shape && adjustedLogo.shape !== "original"
      ? logoAdjustId
      : null;
  const background = editConfig?.background;
  const layerBars: TimelineBar[] = [
    ...(background?.enabled && background.source
      ? [
          {
            id: BG_BACK_ID,
            label:
              background.source.kind === "default"
                ? "🌿 Background"
                : `🌿 ${background.source.name || "Background"}`,
            color: BG_BACK_COLOR,
            start: background.source.start,
            end: Math.min(background.source.end, videoDuration),
          },
        ]
      : []),
    ...blurs.map((b) => ({
      id: b.id,
      label: `▦ ${blurName(b)}`,
      color: blurColor(b),
      start: b.start,
      end: b.end,
    })),
    ...videos.map((v) => ({
      id: v.id,
      label: `🎞 ${v.name || videoName(v)}`,
      color: LAYER_COLORS.video,
      start: v.start,
      end: v.end,
    })),
    ...images.map((i) => ({
      id: i.id,
      label: `🖼 ${imageName(i)}`,
      color: LAYER_COLORS.image,
      start: i.start,
      end: i.end,
    })),
    ...audios.map((a) => ({
      id: a.id,
      label: `🎵 ${a.name || audioName(a)}`,
      color: LAYER_COLORS.audio,
      start: a.start,
      end: a.end,
    })),
    ...texts.map((t) => ({
      id: t.id,
      label: `T ${t.text.split("\n")[0] || textName(t)}`,
      color: LAYER_COLORS.text,
      start: t.start,
      end: t.end,
    })),
  ];
  // Text layers drawn as pictures for the export (same look as the preview).
  const layerMakerRef = useRef<LayerImageMakerHandle>(null);
  // Images first (below), then texts (on top).
  const prepareLayers =
    texts.length + images.length > 0
      ? async (): Promise<LayerImageInput[]> => {
          const imageLayers: LayerImageInput[] = images.map((i) => ({
            start: i.start,
            end: i.end,
            x: i.x,
            y: i.y,
            width: i.width,
            opacity: i.opacity,
            uri: i.uri,
            aspect: i.aspect,
            shape: i.shape,
            border: i.border,
            crop: i.crop,
          }));
          if (texts.length === 0) return imageLayers;
          const maker = layerMakerRef.current;
          if (!maker) throw new Error("The text drawing board is not ready.");
          return [...imageLayers, ...(await maker.makeTexts(texts))];
        }
      : undefined;

  const window = useWindowDimensions();
  const isLandscape = window.width > window.height;
  // Landscape: each column scrolls inside the visible page height.
  const [pageHeight, setPageHeight] = useState(0);
  // The page width as measured, and whether the phone was turned sideways
  // then. Right after turning it is still the old one for a moment: both
  // columns were made for the old width (too narrow) and jumped. Until the
  // new width is measured, the window's width is used instead.
  const [measured, setMeasured] = useState({ width: 0, landscape: false });
  const pageMeasured = measured.width > 0 && measured.landscape === isLandscape;
  const pageWidth = pageMeasured ? measured.width : window.width;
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

  const handleApplyDefault = (regenerate: boolean) =>
    editNow((base) => applyDefaultEdit(base, { regenerate }));

  const handleUnapplyDefault = () =>
    editNow((base) => unapplyDefaultEdit(base));

  const handleApplyMine = () => {
    if (!myDefault) return;
    editNow((base) => applyMyDefault(base, myDefault));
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
    /** The cuts and freezes in this preview (see smoothKey). */
    smoothKey: string;
    /** The video file it was made from. */
    from: string;
  }>({ status: "rendering", progress: 0, uri: null, smoothKey: "", from: "" });
  const editedPreviewRef = useRef(editedPreview);
  useEffect(() => {
    editedPreviewRef.current = editedPreview;
  }, [editedPreview]);
  const [showEdited, setShowEdited] = useState(true);
  const [previewRun, setPreviewRun] = useState(0);
  const previewHandleRef = useRef<RenderHandle | null>(null);
  // 🔒 An export runs: the video is paused and no preview is made.
  const [exporting, setExporting] = useState(false);
  const exportingRef = useRef(false);
  // Blur is NOT rendered into the preview: it's drawn live on top, so
  // moving, resizing or changing a blur never re-runs "Applying effects".
  // (Export still renders everything together.)
  // ✂ Cut to voice: the cuts, slowed parts and freezes ARE rendered into the
  // preview. Jumping, stopping and slowing the video while it plays is too
  // much for small phones (it stalled while the voice went on).
  const smoothParts = useMemo(() => {
    const voice =
      editConfig && isAiDubOn(editConfig) ? editConfig.dub?.voice : null;
    // (Off too, when the story has commentary freezes.)
    return voice?.slowParts?.some((p) => p.cut || p.pause)
      ? voice.slowParts
      : null;
  }, [editConfig]);
  const smoothKey = smoothParts ? JSON.stringify(smoothParts) : "";
  const motionConfig = useMemo(
    () =>
      editConfig
        ? {
            ...editConfig,
            // Blur and text are drawn live on top (no preview render).
            custom: {
              ...editConfig.custom,
              blurs: [],
              texts: [],
              images: [],
              audios: [],
              videos: [],
            },
            // The frame is drawn live on top too.
            frame: null,
            // Speed is played live too (never rendered into the preview).
            speed: 1,
            // The voice is played live too (only its cuts are rendered).
            dub: smoothParts ? editConfig.dub : null,
          }
        : null,
    [editConfig, smoothParts],
  );
  const motionKey = motionConfig
    ? JSON.stringify([
        motionConfig.defaultEdit,
        motionConfig.custom,
        motionConfig.sourceDuration,
        smoothKey,
        smoothParts ? smoothPreviewSound(motionConfig) : null,
      ])
    : "";
  const motionConfigRef = useRef(motionConfig);
  useEffect(() => {
    motionConfigRef.current = motionConfig;
  }, [motionConfig]);
  const wantsEditedPreview =
    project !== null &&
    motionConfig !== null &&
    hasEditEffects(motionConfig) &&
    isRenderingAvailable();

  useEffect(() => {
    const previewConfig = motionConfigRef.current;
    if (!wantsEditedPreview || !project || !previewConfig) return;

    let active = true;
    let handle: RenderHandle | null = null;
    let timer: ReturnType<typeof setTimeout>;
    const begin = () => {
      // Never next to an export, a join or a move (one video chip).
      if (exportingRef.current || isExportRunning()) {
        timer = setTimeout(begin, 500);
        return;
      }
      // Same video and same cuts: the preview there is now goes on until the
      // new one is ready (playing never has to stop for it).
      const shown = editedPreviewRef.current;
      const keptUri =
        shown.smoothKey === smoothKey && shown.from === mainUri
          ? shown.uri
          : null;
      setEditedPreview({
        status: "rendering",
        progress: 0,
        uri: keptUri,
        smoothKey,
        from: mainUri,
      });
      handle = renderEditedPreview(
        project.id,
        previewConfig,
        (progress) => {
          if (active) setEditedPreview((p) => ({ ...p, progress }));
        },
        keptUri,
      );
      previewHandleRef.current = handle;
      handle.done
        .then((uri) => {
          if (active)
            setEditedPreview({
              status: "ready",
              progress: 1,
              uri,
              smoothKey,
              from: mainUri,
            });
        })
        .catch((err) => {
          if (!active || err instanceof RenderCancelledError) return;
          console.warn("Edited preview failed:", err);
          setEditedPreview({
            status: "error",
            progress: 0,
            // (Without cuts: the original with the effects drawn live.)
            uri: smoothKey !== "" ? keptUri : null,
            smoothKey,
            from: mainUri,
          });
        });
    };
    timer = setTimeout(begin, 700);

    return () => {
      active = false;
      clearTimeout(timer);
      handle?.cancel();
    };
    // Re-render only when transitions/freezes change (motionKey), not blur.
  }, [wantsEditedPreview, project, motionKey, smoothKey, previewRun, mainUri]);

  const hasPreviewEffects =
    motionConfig !== null && hasEditEffects({ ...motionConfig, dub: null });
  // (The Edited / Original switch is only there with effects.)
  const wantsEditedShown = showEdited || !hasPreviewEffects;
  const sourceDuration = editConfig?.sourceDuration ?? 0;
  const showingEdited =
    wantsEditedPreview &&
    wantsEditedShown &&
    editedPreview.uri !== null &&
    editedPreview.from === mainUri &&
    // Never a preview with other cuts than the voice has now.
    editedPreview.smoothKey === smoothKey;
  // ✂ The smooth preview is still being made: ▶ waits for it.
  const smoothPreparing =
    smoothParts !== null &&
    wantsEditedPreview &&
    wantsEditedShown &&
    !showingEdited &&
    !(
      editedPreview.status === "error" && editedPreview.smoothKey === smoothKey
    );
  const smoothPreview = useMemo(
    () =>
      showingEdited && smoothParts
        ? { parts: smoothParts, duration: sourceDuration }
        : null,
    [showingEdited, smoothParts, sourceDuration],
  );

  const effectsPreview = useMemo(() => {
    if (!editConfig) return null;

    const timeline = buildTimeline(editConfig);
    return {
      freezes: resolveFreezes(editConfig),
      transitions: timeline.cuts.flatMap((cut) =>
        cut.transition
          ? [{ sourceTime: cut.sourceTime, duration: cut.transition.duration }]
          : [],
      ),
    };
  }, [editConfig]);

  return (
    <SafeAreaView style={styles.container}>
      <View style={[styles.header, isLandscape && styles.headerLandscape]}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>

        <Text style={styles.headerTitle} numberOfLines={1}>
          {project?.name ?? "Video Editor"}
        </Text>

        <View style={styles.historyButtons}>
          <Pressable
            onPress={handleUndo}
            disabled={historyCounts.undo === 0}
            style={[
              styles.historyButton,
              historyCounts.undo === 0 && styles.historyButtonOff,
            ]}
            accessibilityLabel="Undo"
          >
            <Text style={styles.historyText}>↶</Text>
          </Pressable>
          <Pressable
            onPress={handleRedo}
            disabled={historyCounts.redo === 0}
            style={[
              styles.historyButton,
              historyCounts.redo === 0 && styles.historyButtonOff,
            ]}
            accessibilityLabel="Redo"
          >
            <Text style={styles.historyText}>↷</Text>
          </Pressable>
        </View>
      </View>

      {isLoading ? (
        <View style={styles.loader}>
          <ActivityIndicator size="large" color={C.primary} />
          {preparingVideo && (
            <Text style={styles.preparingText}>
              Preparing video… (once, for this video)
            </Text>
          )}
        </View>
      ) : error ? (
        <View style={styles.messageContainer}>
          <Text style={styles.message}>{error}</Text>
        </View>
      ) : project ? (
        // One structure for both orientations, so turning the phone never
        // reloads the video or loses the trim: portrait = the outer page
        // scrolls; landscape = video (left) and tools (right) scroll apart.
        <LockableScrollView
          ref={pageScrollRef}
          lock={scrollLockRef}
          style={styles.scroll}
          contentContainerStyle={isLandscape ? styles.fill : undefined}
          scrollEnabled={!isLandscape}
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
            onLayout={(e) =>
              setMeasured({
                width: e.nativeEvent.layout.width,
                landscape: isLandscape,
              })
            }
          >
            <LockableScrollView
              lock={scrollLockRef}
              // Exact width (flex alone let the tools' content push it around).
              style={
                isLandscape
                  ? [styles.fixedColumn, { width: videoWidth }]
                  : undefined
              }
              contentContainerStyle={styles.content}
              scrollEnabled={isLandscape}
              nestedScrollEnabled
            >
              {/* key resets the player for another project's video */}
              <VideoPreview
                key={mainUri}
                // Just turned: hidden until the new size is measured.
                measuring={!pageMeasured}
                pictureSize={
                  project.width && project.height
                    ? { width: project.width, height: project.height }
                    : null
                }
                uri={showingEdited ? editedPreview.uri! : mainUri}
                smooth={smoothPreview}
                preparing={smoothPreparing ? editedPreview.progress : null}
                updating={
                  // (At 0 it may only be fetching a finished one.)
                  wantsEditedPreview &&
                  editedPreview.status === "rendering" &&
                  editedPreview.progress > 0
                    ? {
                        title: showingEdited
                          ? "Updating the preview"
                          : "Applying effects",
                        progress: editedPreview.progress,
                      }
                    : null
                }
                locked={exporting || joinProgress !== null}
                onTrimChange={handleTrimChange}
                onDraggingChange={handleDraggingChange}
                onDurationLoaded={setVideoDuration}
                onPlayheadChange={handlePlayheadChange}
                seekRequest={seekRequest}
                playbackSpeed={editConfig?.speed ?? 1}
                dubAudio={
                  voiceTrack && dubOn
                    ? {
                        trackUri: voiceTrack.trackUri,
                        originalVolume,
                        voiceVolume,
                        slowParts: voiceTrack.slowParts,
                      }
                    : audios.length > 0
                      ? { trackUri: null, originalVolume, voiceVolume }
                      : null
                }
                videoHeight={
                  isLandscape ? Math.round(window.height * 0.42) : undefined
                }
                // The edited preview already contains the real effects.
                effectsPreview={showingEdited ? null : effectsPreview}
                background={bgDraft ?? editConfig?.background ?? null}
                videoOverlay={({
                  currentTime,
                  rect,
                  mainRect,
                  isPlaying,
                  blurTarget,
                }) => (
                  <>
                    <BlurOverlay
                      blurs={blurs}
                      currentTime={currentTime}
                      // Blur belongs to the main video (smaller over a background).
                      rect={mainRect}
                      isPlaying={isPlaying}
                      blurTarget={blurTarget}
                      selectedId={selectedLayerId}
                      onSelect={setSelectedLayerId}
                      onCommit={(blurId, box) =>
                        editNow((base) => updateBlur(base, blurId, box))
                      }
                      onDelete={handleDeleteBlur}
                      onDraggingChange={handleDraggingChange}
                    />
                    <AudioLayersPlayback
                      audios={audios}
                      currentTime={currentTime}
                      isPlaying={isPlaying}
                      speed={editConfig?.speed ?? 1}
                      slowParts={dubOn ? voiceTrack?.slowParts : undefined}
                    />
                    <VideoLayerOverlay
                      videos={videos}
                      speed={editConfig?.speed ?? 1}
                      slowParts={dubOn ? voiceTrack?.slowParts : undefined}
                      currentTime={currentTime}
                      rect={rect}
                      isPlaying={isPlaying}
                      selectedId={selectedLayerId}
                      onSelect={setSelectedLayerId}
                      onCommit={(videoId, box) =>
                        handleChangeVideo(videoId, box)
                      }
                      adjustId={shapedAdjustId}
                      onCrop={(videoId, crop) =>
                        handleChangeVideo(videoId, { crop })
                      }
                      onDelete={handleDeleteVideo}
                      onDraggingChange={handleDraggingChange}
                    />
                    <ImageOverlay
                      images={images}
                      currentTime={currentTime}
                      rect={rect}
                      isPlaying={isPlaying}
                      selectedId={selectedLayerId}
                      onSelect={setSelectedLayerId}
                      onCommit={handleChangeImage}
                      adjustId={shapedAdjustId}
                      onCrop={(imageId, crop) =>
                        handleChangeImage(imageId, { crop })
                      }
                      onDelete={handleDeleteImage}
                      onDraggingChange={handleDraggingChange}
                    />
                    <TextOverlay
                      texts={texts}
                      currentTime={currentTime}
                      rect={rect}
                      isPlaying={isPlaying}
                      selectedId={selectedLayerId}
                      onSelect={setSelectedLayerId}
                      onCommit={handleChangeText}
                      onDelete={handleDeleteText}
                      onDraggingChange={handleDraggingChange}
                    />
                    <FrameOverlay frame={editConfig?.frame} rect={rect} />
                    {background?.enabled &&
                      (selectedLayerId === BG_MAIN_ID ||
                        (selectedLayerId === BG_BACK_ID &&
                          background.source)) && (
                        <BackgroundBoxOverlay
                          key={selectedLayerId}
                          box={
                            selectedLayerId === BG_MAIN_ID
                              ? (bgDraft ?? background).videoBox
                              : (bgDraft ?? background).backgroundBox
                          }
                          rect={rect}
                          label={
                            selectedLayerId === BG_MAIN_ID
                              ? "🎬 Main video"
                              : "🌿 Background"
                          }
                          color={
                            selectedLayerId === BG_MAIN_ID
                              ? BG_MAIN_COLOR
                              : BG_BACK_COLOR
                          }
                          onChange={(box, final) =>
                            handleBackgroundBox(selectedLayerId, box, final)
                          }
                          onDone={() => setSelectedLayerId(null)}
                          onDraggingChange={handleDraggingChange}
                        />
                      )}
                    {liveDub && liveDub.segments.length > 0 && (
                      <SubtitleOverlay
                        cues={subtitleCues}
                        look={look}
                        currentTime={currentTime}
                        slowParts={dubOn ? voiceTrack?.slowParts : undefined}
                        rect={rect}
                        visible
                        bottomY={editConfig?.subtitles.bottomY}
                        onResize={(scale) =>
                          editNow((base) => ({
                            ...base,
                            subtitles: { ...base.subtitles, scale },
                          }))
                        }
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
                )}
                parts={parts.length > 1 ? parts : undefined}
                onPartEdge={handlePartEdge}
                onMovePart={handleMovePart}
                mirrored={mirrored}
                // (The effects preview has the plain original sound too.)
                partVolumes={partVolumes}
                belowTimeline={({ currentTime }) => (
                  <PartsBar
                    parts={parts}
                    slowParts={dubOn ? voiceTrack?.slowParts : undefined}
                    currentTime={currentTime}
                    disabled={!videoDuration}
                    onSplit={handleSplitPart}
                    onMirror={handleMirrorPart}
                    onDelete={handleDeletePart}
                    onSound={handleSoundPart}
                    soundOnlyOn={soundOnlyOn}
                  />
                )}
                aboveTimeline={({ currentTime, duration, dragFraction }) => (
                  <LayersTimeline
                    bars={layerBars}
                    slowParts={dubOn ? voiceTrack?.slowParts : undefined}
                    duration={duration}
                    currentTime={currentTime}
                    dragFraction={dragFraction}
                    selectedId={selectedLayerId}
                    onSelect={setSelectedLayerId}
                    onChangeTimes={handleLayerTimes}
                    onDraggingChange={handleDraggingChange}
                  />
                )}
              />

              {wantsEditedPreview && (
                <EditedPreviewBar
                  status={editedPreview.status}
                  showEdited={showEdited}
                  onShowEditedChange={setShowEdited}
                  smooth={smoothParts !== null}
                  updating={showingEdited}
                  canCompare={hasPreviewEffects}
                />
              )}
            </LockableScrollView>

            <SplitDivider
              visible={isLandscape && pageWidth > 0}
              split={split}
              pageWidth={pageWidth}
              onChange={handleSplit}
              onDraggingChange={handleDraggingChange}
            />

            <ScrollView
              ref={toolsScrollRef}
              onLayout={(e) => {
                toolsYRef.current = e.nativeEvent.layout.y;
                scrollToDubSoon();
              }}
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
                  sourceUri={mainUri}
                  config={editConfig}
                  range={trimRange}
                  videoDuration={videoDuration}
                  // Pause the background preview while exporting (CPU and the
                  // export's cleanup), then resume it.
                  onExportStart={() => {
                    exportingRef.current = true;
                    setExporting(true);
                    previewHandleRef.current?.cancel();
                  }}
                  onExportEnd={() => {
                    exportingRef.current = false;
                    setExporting(false);
                    setPreviewRun((n) => n + 1);
                  }}
                  prepareSubtitles={prepareSubtitles}
                  prepareLayers={prepareLayers}
                  onSpeedChange={(speed) =>
                    editNow((base) => ({ ...base, speed }))
                  }
                />
              )}

              <DefaultEditPanel
                config={editConfig}
                isReady={videoDuration > 0}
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

              <BlurPanel
                part="tools"
                blurs={blurs}
                duration={videoDuration}
                currentTime={0}
                selectedId={selectedLayerId}
                disabled={!videoDuration}
                onAdd={handleAddBlur}
                onSelect={setSelectedLayerId}
                onChangeTimes={() => {}}
                onChangeIntensity={changeBlurIntensity}
              />

              <TextPanel
                onSetDefault={(id) => handleSetDefault("text", id)}
                texts={texts}
                selectedId={selectedLayerId}
                disabled={!videoDuration}
                onAdd={handleAddText}
                onChange={handleChangeText}
                onDelete={handleDeleteText}
                onDone={() => setSelectedLayerId(null)}
              />

              <ImagePanel
                onSetDefault={(id) => handleSetDefault("image", id)}
                adjustId={logoAdjustId}
                onAdjust={setLogoAdjustId}
                images={images}
                selectedId={selectedLayerId}
                disabled={!videoDuration}
                busy={imageBusy}
                onAdd={() => void handleAddImage()}
                onReplace={(imageId) => void handleReplaceImage(imageId)}
                onChange={handleChangeImage}
                onDelete={handleDeleteImage}
                onDone={() => setSelectedLayerId(null)}
              />

              <FramePanel
                onSetDefault={() => handleSetDefault("frame")}
                frame={editConfig?.frame}
                disabled={!videoDuration}
                onChange={(frame) => editNow((base) => ({ ...base, frame }))}
              />

              <BackgroundPanel
                background={editConfig?.background}
                videoDuration={videoDuration}
                disabled={!videoDuration}
                busy={bgBusy}
                selectedId={selectedLayerId}
                onSelect={setSelectedLayerId}
                onChange={setBackground}
                onPick={(kind) => void handlePickBackground(kind)}
                onSetDefault={handleBackgroundDefault}
                onDraggingChange={handleDraggingChange}
              />

              <AudioPanel
                onSetDefault={(id) => handleSetDefault("audio", id)}
                audios={audios}
                selectedId={selectedLayerId}
                disabled={!videoDuration}
                busy={audioBusy}
                canPickFile={canPickAudioFile}
                originalVolume={originalVolume}
                onAddFromVideo={() => void addAudioFrom(pickAudioFromVideo)}
                onAddFile={() => void addAudioFrom(pickAudioFile)}
                onChange={handleChangeAudio}
                onOriginalVolume={(value, final) =>
                  handleVolume("original", value, final)
                }
                onDelete={handleDeleteAudio}
                onDone={() => setSelectedLayerId(null)}
                onDraggingChange={handleDraggingChange}
              />

              <VideoLayerPanel
                onSetDefault={(id) => handleSetDefault("video", id)}
                adjustId={logoAdjustId}
                onAdjust={setLogoAdjustId}
                videos={videos}
                selectedId={selectedLayerId}
                disabled={!videoDuration}
                busy={videoBusy}
                onAdd={() => void handleAddVideo()}
                onChange={handleChangeVideo}
                onDelete={handleDeleteVideo}
                onDone={() => setSelectedLayerId(null)}
                onDraggingChange={handleDraggingChange}
                onJoinToEnd={handleJoinToEnd}
              />

              <View
                style={styles.dubMark}
                onLayout={(e) => {
                  dubYRef.current = e.nativeEvent.layout.y;
                  scrollToDubSoon();
                }}
              />
              <DubPanel
                dub={dub}
                enabled={dubOn}
                onEnabledChange={setDubOn}
                apiKey={geminiKey}
                stage={dubStage}
                error={dubError}
                disabled={!videoDuration}
                onStart={(recap) => void handleChooseDub(recap)}
                onCancel={handleCancelDub}
                onSaveKey={handleSaveKey}
                onSeek={(time) => {
                  // Highlight the tapped line right away (the video and
                  // voice need a moment to start there).
                  playheadRef.current = time;
                  setPlayingLine(time);
                  setSeekRequest({ time, key: Date.now() });
                }}
                onEditLine={setEditingLineId}
                editedIds={editedIds}
                undoLineId={undoLineId}
                onRestoreLine={handleRestoreLine}
                onAddCommentary={() => setCommentAt(playheadRef.current)}
                onAddSubtitle={() =>
                  setSubtitleAt(
                    typedStartAt(dub?.segments ?? [], playheadRef.current),
                  )
                }
                onAddAfter={(lineId) => {
                  const line = dub?.segments.find((l) => l.id === lineId);
                  if (line) setSubtitleAt(line.end);
                }}
                burnIn={burnIn}
                onBurnInChange={setBurnIn}
                both={showBoth}
                onSwapVoice={handleSwapVoice}
                voiceBusy={Boolean(voiceProgress)}
                onBothChange={(value) =>
                  editNow((base) => ({
                    ...base,
                    subtitles: { ...base.subtitles, both: value },
                  }))
                }
                look={look}
                onLookChange={handleLookChange}
              >
                <DubVoiceSection
                  voice={voiceTrack}
                  english={dub?.storyLanguage === "english"}
                  progress={voiceProgress}
                  status={voiceStatus}
                  error={voiceError}
                  disabled={!videoDuration || !geminiKey || dubStage !== null}
                  originalVolume={originalVolume}
                  voiceVolume={voiceVolume}
                  onMake={(name) =>
                    handleMakeVoice(name, undefined, { existing: voiceTrack })
                  }
                  pending={pendingVoice}
                  cut={dub?.cut ?? null}
                  duration={videoDuration ?? 0}
                  onCut={handleCut}
                  onApplyChanges={handleApplyChanges}
                  typedCount={typedFirstCount}
                  onCancel={handleCancelVoice}
                  onTry={handleTryVoice}
                  onVolume={handleVolume}
                  onDraggingChange={handleDraggingChange}
                />
              </DubPanel>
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

              <View style={styles.info}>
                <Text style={styles.projectName}>{project.name}</Text>
                <Text style={styles.subtitle}>
                  Your video is ready for editing.
                </Text>
              </View>
            </ScrollView>
          </View>
        </LockableScrollView>
      ) : null}
      <SubtitleImageMaker ref={subtitleMakerRef} />
      <LayerImageMaker ref={layerMakerRef} />
      <AddSubtitleModal
        at={subtitleAt}
        atLabel={formatClock(subtitleAt ?? 0)}
        segments={dub?.segments ?? []}
        duration={videoDuration ?? 0}
        onClose={() => setSubtitleAt(null)}
        onAdd={handleAddSubtitle}
      />
      <ProgressModal
        visible={joinProgress !== null}
        title={joinTitle}
        hint="The whole video is saved again once. Please keep MovieCap open."
        progress={joinProgress}
        onCancel={() => joinCancelRef.current?.()}
      />
      <CommentaryModal
        visible={commentAt !== null}
        atLabel={formatClock(commentAt ?? 0)}
        onClose={() => setCommentAt(null)}
        onAdd={handleAddCommentary}
      />
      {liveDub && (
        <SubtitleSplitMeasurer
          segments={liveDub.segments}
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
  historyButtons: {
    flexDirection: "row",
    gap: 6,
  },
  historyButton: {
    width: 40,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.elevated,
  },
  historyButtonOff: {
    opacity: 0.35,
  },
  historyText: {
    color: C.text,
    fontSize: 22,
    fontWeight: "700",
  },
  loader: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: 12,
  },
  preparingText: {
    color: C.secondaryText,
    fontSize: 14,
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
  // Empty marker just above the AI Dub section; cancels its own gap.
  dubMark: { marginTop: -16 },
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
