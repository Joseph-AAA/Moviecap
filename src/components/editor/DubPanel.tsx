import GeminiCostInfo from "@/components/editor/GeminiCostInfo";
import { useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";

import { useIsPlayingLine } from "@/components/editor/playingLine";
import { MovieCapColors as C } from "@/constants/theme";
import type { RecapOptions, StoryLanguage } from "@/services/dub/gemini";
import { SPEAKER_LABELS } from "@/services/dub/geminiTts";
import { strangeLetters } from "@/services/dub/lines";
import type { SubtitleLook } from "@/components/editor/subtitleText";
import type { TranscribeStage } from "@/services/dub/transcribe";
import type { DubTrack } from "@/types/edit";
import ScrollableBackdrop from "@/components/ScrollableBackdrop";

const KEY_PAGE = "https://aistudio.google.com/apikey";

const STAGE_TEXT: Record<TranscribeStage, string> = {
  audio: "Taking the sound from the video…",
  sending: "Sending the sound to Gemini…",
  listening: "Gemini is listening and translating… (about 1 minute)",
};

interface DubPanelProps {
  dub: DubTrack | null;
  /** AI Dub switch (off: no Burmese subtitles or voice; all kept). */
  enabled: boolean;
  onEnabledChange: (on: boolean) => void;
  /** null = still loading the saved key. */
  apiKey: string | null | undefined;
  stage: TranscribeStage | null;
  error: string | null;
  disabled?: boolean;
  /** Start: translate the dialogue, or (recap) write a story narration. */
  onStart: (recap?: RecapOptions) => void;
  onCancel: () => void;
  onSaveKey: (key: string | null) => void;
  onSeek: (time: number) => void;
  /** Open the editor for a line. */
  onEditLine: (id: string) => void;
  /** Lines edited since the voice was made (voice not updated yet). */
  editedIds: Set<string>;
  /** A line just deleted: show "Line deleted · Undo". */
  undoLineId: string | null;
  /** Put a deleted line back. */
  onRestoreLine: (id: string) => void;
  /** Open "Add commentary here" (video freezes while the narrator comments). */
  onAddCommentary?: () => void;
  /** Open "✏️ Add Subtitle" (type a line in any language at the playhead). */
  onAddSubtitle?: () => void;
  /** "＋ Add after" on a line: a typed subtitle right after that line. */
  onAddAfter?: (id: string) => void;
  /** Burn the Burmese subtitles into the exported video. */
  burnIn: boolean;
  onBurnInChange: (value: boolean) => void;
  /** Show each line's 2nd language under it (preview and export). */
  both?: boolean;
  onBothChange?: (value: boolean) => void;
  /** 🗣 Speak the story in its other language (makes the voice again). */
  onSwapVoice?: () => void;
  /** A voice is being made: the voice language can't change now. */
  voiceBusy?: boolean;
  /** Subtitle size / colour / box. */
  look: SubtitleLook;
  onLookChange: (look: SubtitleLook) => void;
  /** Voice + volume controls, shown once there are lines. */
  children?: ReactNode;
}

/** Subtitle size, colour and background box (preview + export). */
function SubtitleStyleRow({
  look,
  onChange,
}: {
  look: SubtitleLook;
  onChange: (look: SubtitleLook) => void;
}) {
  const chip = (
    on: boolean,
    label: string,
    onPress: () => void,
    swatch?: string,
  ) => (
    <Pressable
      key={label}
      onPress={onPress}
      style={[styles.styleChip, on && styles.styleChipOn]}
    >
      {swatch ? (
        <View style={[styles.swatch, { backgroundColor: swatch }]} />
      ) : null}
      <Text style={[styles.styleChipText, on && styles.styleChipTextOn]}>
        {label}
      </Text>
    </Pressable>
  );
  return (
    <View style={styles.styleBlock}>
      <Text style={styles.styleTitle}>Subtitle style</Text>
      <View style={styles.styleRow}>
        {chip(look.font === "system", "Phone font", () =>
          onChange({ ...look, font: "system" }),
        )}
        {chip(look.font === "noto", "Noto မြန်မာ", () =>
          onChange({ ...look, font: "noto" }),
        )}
        {chip(look.font === "padauk", "Padauk ပိတောက်", () =>
          onChange({ ...look, font: "padauk" }),
        )}
      </View>
      <View style={styles.styleRow}>
        {(["S", "M", "L"] as const).map((size) =>
          chip(
            // A size set with the corner handle: none of them is lit.
            look.scale === undefined && look.size === size,
            size === "S" ? "Small" : size === "M" ? "Medium" : "Large",
            () => onChange({ ...look, size, scale: undefined }),
          ),
        )}
      </View>
      <View style={styles.styleRow}>
        {chip(
          look.color === "white",
          "White",
          () => onChange({ ...look, color: "white" }),
          "#FFFFFF",
        )}
        {chip(
          look.color === "yellow",
          "Yellow",
          () => onChange({ ...look, color: "yellow" }),
          "#FFD60A",
        )}
        {chip(look.box, "Box", () => onChange({ ...look, box: true }))}
        {chip(!look.box, "No box", () => onChange({ ...look, box: false }))}
      </View>
    </View>
  );
}

const formatTime = (seconds: number) => {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
};

/** One line in the list; highlights itself while it plays. */
function LineRow({
  start,
  end,
  wrong,
  onPress,
  children,
}: {
  start: number;
  end: number;
  /** Has letters from another script: outlined in red. */
  wrong?: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  const isNow = useIsPlayingLine(start, end);
  return (
    <Pressable
      onPress={onPress}
      style={[styles.line, isNow && styles.lineNow, wrong && styles.lineWrong]}
    >
      {children}
    </Pressable>
  );
}

/**
 * AI DUB (step 1): listen to the video and translate it into Burmese with
 * the user's own free Gemini key. Shows the timed lines it made.
 */
export default function DubPanel({
  dub,
  apiKey,
  stage,
  error,
  disabled,
  onStart,
  onCancel,
  onSaveKey,
  onSeek,
  onEditLine,
  undoLineId,
  onRestoreLine,
  onAddCommentary,
  onAddSubtitle,
  onAddAfter,
  editedIds,
  burnIn,
  onBurnInChange,
  both = false,
  onBothChange,
  onSwapVoice,
  voiceBusy = false,
  look,
  onLookChange,
  children,
  enabled,
  onEnabledChange,
}: DubPanelProps) {
  const [keyOpen, setKeyOpen] = useState(false);
  const [showDeleted, setShowDeleted] = useState(false);
  const deleted = dub?.deleted ?? [];
  // Lines where Gemini mixed in letters from another script.
  const wrongLineCount = (dub?.segments ?? []).filter(
    (s) => strangeLetters(s.text).length > 0,
  ).length;
  const busy = stage !== null;
  const hasKey = Boolean(apiKey);

  // What to write: the actors' lines translated, or a recap narration. The
  // user chooses; nothing is chosen until then.
  const [picked, setStyle] = useState<"dialogue" | "recap" | null>(null);
  const hasAiLines = dub?.segments.some((s) => !s.typed) ?? false;
  const style = picked ?? (hasAiLines ? (dub?.mode ?? "dialogue") : null);
  const [recapLength, setRecapLength] = useState<"short" | "detailed">(
    "detailed",
  );
  const [tone, setTone] = useState("");
  // The story's language (Burmese unless English is picked; "again" keeps it).
  const [pickedLanguage, setLanguage] = useState<StoryLanguage | null>(null);
  const storyLanguage: StoryLanguage =
    pickedLanguage ??
    (dub?.storyLanguage === "english" ? "english" : "burmese");
  const english = dub?.storyLanguage === "english";
  // The story has its lines in the other language too (2nd subtitle).
  const hasSecond = dub?.segments.some((s) => Boolean(s.second)) ?? false;
  const askSwap = (lang: StoryLanguage) =>
    Alert.alert(
      lang === "english" ? "Speak in English?" : "Speak in Burmese?",
      `The ${lang === "english" ? "English" : "Burmese"} lines you already have are used (no new story). A new voice is made for them, which uses Gemini voice credit.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Make voice", onPress: () => onSwapVoice?.() },
      ],
    );
  const begin = () =>
    onStart(
      style === "recap"
        ? { length: recapLength, tone: tone.trim(), language: storyLanguage }
        : undefined,
    );

  const start = () => {
    if (!hasKey) {
      setKeyOpen(true);
      return;
    }
    if (hasAiLines) {
      Alert.alert(
        style === "recap" ? "Suggest a new story?" : "Translate again?",
        "The current lines (and any changes you made) will be replaced and a new voice is made (uses Gemini credit). Subtitles you typed yourself are kept.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Make new lines", style: "destructive", onPress: begin },
        ],
      );
      return;
    }
    begin(); // the page asks before anything is sent
  };

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>
          AI DUB · {english ? "ENGLISH" : "BURMESE"}
        </Text>
        <View style={styles.switchRow}>
          {enabled && dub ? (
            <Text style={styles.badgeText}>{dub.segments.length} LINES</Text>
          ) : null}
          <Switch
            value={enabled}
            onValueChange={onEnabledChange}
            accessibilityLabel="AI Dub on or off"
          />
        </View>
      </View>

      {!enabled ? (
        <Text style={styles.hint}>
          AI Dub is off: no Burmese subtitles or voice in the preview or the
          export, and the original sound plays at full volume. Use your own text
          and audio instead.
          {dub
            ? " Your Burmese lines and voice are kept: switch it on to bring them back."
            : ""}
        </Text>
      ) : (
        <>
          {/* What AI Dub writes. */}
          {!busy && (
            <View style={{ gap: 8 }}>
              <View style={styles.styleRow}>
                {(
                  [
                    { id: "dialogue", label: "🗣 Translate dialogue" },
                    { id: "recap", label: "📖 Suggest story" },
                  ] as const
                ).map((o) => (
                  <Pressable
                    key={o.id}
                    onPress={() => setStyle(o.id)}
                    style={[
                      styles.styleChip,
                      styles.choice,
                      style === o.id && styles.styleChipOn,
                    ]}
                  >
                    <Text
                      style={[
                        styles.styleChipText,
                        styles.choiceText,
                        style === o.id && styles.styleChipTextOn,
                      ]}
                    >
                      {o.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
              {style === "recap" && (
                <>
                  <View style={styles.styleRow}>
                    {(
                      [
                        { id: "burmese", label: "🇲🇲 Burmese" },
                        { id: "english", label: "🇬🇧 English" },
                      ] as const
                    ).map((o) => (
                      <Pressable
                        key={o.id}
                        onPress={() => setLanguage(o.id)}
                        accessibilityLabel={`Story in ${o.id}`}
                        style={[
                          styles.styleChip,
                          storyLanguage === o.id && styles.styleChipOn,
                        ]}
                      >
                        <Text
                          style={[
                            styles.styleChipText,
                            storyLanguage === o.id && styles.styleChipTextOn,
                          ]}
                        >
                          {o.label}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  <View style={styles.styleRow}>
                    {(
                      [
                        { id: "short", label: "Short summary" },
                        { id: "detailed", label: "Detailed (follows scenes)" },
                      ] as const
                    ).map((o) => (
                      <Pressable
                        key={o.id}
                        onPress={() => setRecapLength(o.id)}
                        style={[
                          styles.styleChip,
                          recapLength === o.id && styles.styleChipOn,
                        ]}
                      >
                        <Text
                          style={[
                            styles.styleChipText,
                            recapLength === o.id && styles.styleChipTextOn,
                          ]}
                        >
                          {o.label}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  <TextInput
                    value={tone}
                    onChangeText={setTone}
                    placeholder="Tone (optional, English): e.g. dramatic suspense, funny"
                    placeholderTextColor={C.secondaryText}
                    style={styles.toneInput}
                  />
                </>
              )}
            </View>
          )}
          <Text style={styles.hint}>
            {style === null
              ? "Choose one: translate what the actors say, or let Gemini tell the story. Nothing is sent until you start."
              : style === "recap"
                ? `Gemini watches and listens to the video and suggests a story-style ${storyLanguage === "english" ? "English" : "Burmese"} narration, each line timed to its scene. Then it makes the voice and subtitles in the same language.`
                : "Gemini listens to the video and writes each line in Burmese. Then it makes the voice."}
          </Text>

          {busy ? (
            <View style={styles.busyRow}>
              <ActivityIndicator color={C.primaryLight} />
              <Text style={styles.busyText}>{STAGE_TEXT[stage]}</Text>
              <Pressable onPress={onCancel} hitSlop={8}>
                <Text style={styles.link}>Cancel</Text>
              </Pressable>
            </View>
          ) : hasKey && style === null ? null : (
            <Pressable
              onPress={start}
              disabled={disabled || apiKey === undefined}
              style={[
                styles.mainButton,
                (disabled || apiKey === undefined) && { opacity: 0.5 },
              ]}
            >
              <Text style={styles.mainButtonText}>
                {!hasKey
                  ? "🔑 Add your free Gemini key"
                  : style === "recap"
                    ? hasAiLines
                      ? "📖 Suggest story again"
                      : "📖 Suggest story"
                    : hasAiLines
                      ? "🎙 Listen & translate again"
                      : "🎙 Listen & translate"}
              </Text>
            </Pressable>
          )}

          {error && !busy && <Text style={styles.error}>{error}</Text>}

          {!busy && !dub && onAddSubtitle && (
            <AddSubtitleButton onPress={onAddSubtitle} disabled={disabled} />
          )}

          {dub && !busy && (
            <>
              <Text style={styles.meta}>
                {dub.sourceLanguage ? `Heard: ${dub.sourceLanguage} · ` : ""}
                {dub.segments.length} lines · tap a line to watch it
              </Text>
              {wrongLineCount > 0 && (
                <Text style={styles.error}>
                  ⚠{" "}
                  {wrongLineCount === 1
                    ? "1 line has"
                    : `${wrongLineCount} lines have`}{" "}
                  wrong letters ({english ? "another script" : "not Burmese"}) ·
                  tap ✎ Edit to fix
                </Text>
              )}
              {dub.segments.length === 0 ? (
                <Text style={styles.hint}>
                  No speech was found in this video. You can add your own
                  subtitles below.
                </Text>
              ) : (
                <ScrollView style={styles.list} nestedScrollEnabled>
                  {dub.segments.map((s) => {
                    const strange = strangeLetters(s.text);
                    return (
                      <LineRow
                        key={s.id}
                        onPress={() => onSeek(s.start)}
                        start={s.start}
                        end={s.end}
                        wrong={strange.length > 0}
                      >
                        <View style={styles.lineHeader}>
                          <Text style={styles.lineTime}>
                            {s.freeze
                              ? `⏸ ${formatTime(s.start)} · freeze ${s.freeze} s · comment`
                              : `${SPEAKER_LABELS[s.speaker ?? "man"].icon}  ${formatTime(s.start)} – ${formatTime(s.end)}`}
                            {s.typed ? "  ·  ✏️ typed" : ""}
                            {editedIds.has(s.id)
                              ? "  ·  ✎ edited, voice not updated"
                              : ""}
                          </Text>
                          <View style={styles.lineButtons}>
                            {onAddAfter && (
                              <Pressable
                                onPress={() => onAddAfter(s.id)}
                                hitSlop={8}
                                style={styles.editButton}
                                accessibilityLabel="Add a subtitle after this line"
                              >
                                <Text style={styles.editText}>
                                  ＋ Add after
                                </Text>
                              </Pressable>
                            )}
                            <Pressable
                              onPress={() => onEditLine(s.id)}
                              hitSlop={8}
                              style={styles.editButton}
                              accessibilityLabel="Edit this line"
                            >
                              <Text style={styles.editText}>✎ Edit</Text>
                            </Pressable>
                          </View>
                        </View>
                        <Text style={styles.lineText}>{s.text}</Text>
                        {s.second ? (
                          <Text style={styles.lineOriginal}>
                            2nd: {s.second}
                          </Text>
                        ) : null}
                        {strange.length > 0 && (
                          <Text style={styles.error}>
                            ⚠ Wrong letters: {strange.join(" ")}
                          </Text>
                        )}
                        {s.original ? (
                          <Text style={styles.lineOriginal}>{s.original}</Text>
                        ) : null}
                      </LineRow>
                    );
                  })}
                </ScrollView>
              )}
              {onAddSubtitle && (
                <AddSubtitleButton
                  onPress={onAddSubtitle}
                  disabled={disabled}
                />
              )}
              {onAddCommentary && dub.segments.length > 0 && (
                <Pressable
                  onPress={onAddCommentary}
                  style={styles.commentButton}
                  accessibilityLabel="Add commentary at the playhead"
                >
                  <Text style={styles.commentText}>
                    ⏸ Add commentary here (video freezes)
                  </Text>
                </Pressable>
              )}
              {undoLineId && deleted.some((s) => s.id === undoLineId) && (
                <View style={styles.undoBar}>
                  <Text style={styles.undoText}>🗑 Line deleted</Text>
                  <Pressable
                    onPress={() => onRestoreLine(undoLineId)}
                    hitSlop={8}
                  >
                    <Text style={styles.undoLink}>Undo</Text>
                  </Pressable>
                </View>
              )}
              {deleted.length > 0 && (
                <View style={styles.deletedBox}>
                  <Pressable
                    onPress={() => setShowDeleted((v) => !v)}
                    hitSlop={6}
                    style={styles.deletedHeader}
                  >
                    <Text style={styles.deletedTitle}>
                      🗑 Deleted lines ({deleted.length})
                    </Text>
                    <Text style={styles.deletedTitle}>
                      {showDeleted ? "▲" : "▼"}
                    </Text>
                  </Pressable>
                  {showDeleted &&
                    [...deleted].reverse().map((s) => (
                      <View key={s.id} style={styles.deletedLine}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={styles.lineTime}>
                            {formatTime(s.start)} – {formatTime(s.end)}
                          </Text>
                          <Text style={styles.deletedText} numberOfLines={2}>
                            {s.text}
                          </Text>
                        </View>
                        <Pressable
                          onPress={() => onRestoreLine(s.id)}
                          hitSlop={8}
                          style={styles.restoreButton}
                          accessibilityLabel="Restore this line"
                        >
                          <Text style={styles.restoreText}>↺ Restore</Text>
                        </Pressable>
                      </View>
                    ))}
                  {showDeleted && (
                    <Text style={styles.hint}>
                      A restored line keeps its words, times and voice. Then tap
                      “Apply changes” (no Gemini credit for its voice).
                    </Text>
                  )}
                </View>
              )}
              {dub.segments.length > 0 && (
                <View style={{ gap: 6 }}>
                  {/* 🗣 Which language is spoken (a story in both languages). */}
                  {hasSecond && onSwapVoice && (
                    <View style={styles.burnRow}>
                      <Text style={styles.burnText}>🗣 Voice</Text>
                      <View style={styles.styleRow}>
                        {(["english", "burmese"] as const).map((lang) => {
                          const on = (lang === "english") === english;
                          return (
                            <Pressable
                              key={lang}
                              disabled={on || voiceBusy || disabled}
                              onPress={() => askSwap(lang)}
                              accessibilityLabel={`Speak in ${lang}`}
                              style={[
                                styles.styleChip,
                                on && styles.styleChipOn,
                                !on &&
                                  (voiceBusy || disabled) && { opacity: 0.5 },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.styleChipText,
                                  on && styles.styleChipTextOn,
                                ]}
                              >
                                {lang === "english" ? "English" : "Burmese"}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  )}
                  {/* Each switch: those subtitles in the preview AND the export. */}
                  <View style={styles.burnRow}>
                    <Text style={styles.burnText}>
                      {english ? "English" : "Burmese"} subtitles
                    </Text>
                    <Switch
                      value={burnIn}
                      onValueChange={onBurnInChange}
                      accessibilityLabel={`${english ? "English" : "Burmese"} subtitles`}
                    />
                  </View>
                  {hasSecond && onBothChange && (
                    <View style={styles.burnRow}>
                      <Text style={styles.burnText}>
                        {english ? "Burmese" : "English"} subtitles
                      </Text>
                      <Switch
                        value={both}
                        onValueChange={onBothChange}
                        accessibilityLabel={`${english ? "Burmese" : "English"} subtitles`}
                      />
                    </View>
                  )}
                  <Text style={styles.hint}>
                    {hasSecond
                      ? "Each switch shows its subtitles in the preview and the exported video. The spoken language is on top."
                      : "Shows the subtitles in the preview and the exported video."}
                  </Text>
                  {dub.mode === "recap" && !hasSecond && (
                    <Text style={styles.hint}>
                      This story has only one language. Tap “Suggest story
                      again” to get English and Burmese.
                    </Text>
                  )}
                </View>
              )}
              {dub.segments.length > 0 && (
                <SubtitleStyleRow look={look} onChange={onLookChange} />
              )}
              {dub.segments.length > 0 && children}
            </>
          )}

          {hasKey && (
            <Pressable onPress={() => setKeyOpen(true)} hitSlop={6}>
              <Text style={styles.keyLink}>
                🔑 Gemini key: ••••{apiKey!.slice(-4)} · change
              </Text>
            </Pressable>
          )}
        </>
      )}

      <KeyModal
        visible={keyOpen}
        current={apiKey ?? null}
        onClose={() => setKeyOpen(false)}
        onSave={(key) => {
          onSaveKey(key);
          setKeyOpen(false);
        }}
      />
    </View>
  );
}

/** Enter, change or remove the Gemini key (also used on the About page). */
export function KeyModal({
  visible,
  current,
  onClose,
  onSave,
}: {
  visible: boolean;
  current: string | null;
  onClose: () => void;
  onSave: (key: string | null) => void;
}) {
  const [value, setValue] = useState("");
  const trimmed = value.trim();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <ScrollableBackdrop style={styles.backdrop} onClose={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <Text style={styles.sheetTitle}>Your free Gemini key</Text>
          <Text style={styles.sheetText}>
            It is free and takes about 2 minutes. No card is needed.{"\n"}
            {"\n"}
            1. Tap “Open Google AI Studio” below.{"\n"}
            2. Sign in with your Google (Gmail) account.{"\n"}
            3. Tap “Create API key”, then copy the key (it starts with AIza…).
            {"\n"}
            4. Come back here, paste it and tap Save. It is saved only on this
            phone.
          </Text>
          <Pressable
            onPress={() => void Linking.openURL(KEY_PAGE)}
            style={styles.openButton}
          >
            <Text style={styles.openButtonText}>Open Google AI Studio ↗</Text>
          </Pressable>
          <GeminiCostInfo />
          <TextInput
            value={value}
            onChangeText={setValue}
            placeholder={
              current
                ? `••••${current.slice(-4)} (paste a new key)`
                : "Paste key here (starts with AIza…)"
            }
            placeholderTextColor={C.secondaryText}
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.input}
          />
          <View style={styles.sheetButtons}>
            {current ? (
              <Pressable
                onPress={() => {
                  setValue("");
                  onSave(null);
                }}
                hitSlop={6}
              >
                <Text style={styles.removeText}>Remove key</Text>
              </Pressable>
            ) : (
              <View />
            )}
            <View style={{ flexDirection: "row", gap: 16 }}>
              <Pressable onPress={onClose} hitSlop={6}>
                <Text style={styles.link}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={trimmed.length < 20}
                onPress={() => {
                  onSave(trimmed);
                  setValue("");
                }}
                hitSlop={6}
              >
                <Text
                  style={[styles.link, trimmed.length < 20 && { opacity: 0.4 }]}
                >
                  Save
                </Text>
              </Pressable>
            </View>
          </View>
        </Pressable>
      </ScrollableBackdrop>
    </Modal>
  );
}

function AddSubtitleButton({
  onPress,
  disabled,
}: {
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[styles.commentButton, disabled && { opacity: 0.5 }]}
      accessibilityLabel="Add a subtitle at the playhead"
    >
      <Text style={styles.commentText}>
        ✏️ Add Subtitle here (any language)
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  lineButtons: { flexDirection: "row", gap: 6 },
  card: {
    backgroundColor: C.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    padding: 14,
    gap: 12,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    color: C.secondaryText,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: C.elevated,
  },
  badgeText: { color: C.secondaryText, fontSize: 11, fontWeight: "700" },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  commentButton: {
    alignItems: "center",
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#FACC15",
    backgroundColor: "rgba(250,204,21,0.10)",
  },
  commentText: { color: "#FDE68A", fontSize: 13, fontWeight: "700" },
  toneInput: {
    color: C.text,
    fontSize: 14,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  hint: { color: C.secondaryText, fontSize: 12 },
  meta: { color: C.secondaryText, fontSize: 12 },
  mainButton: {
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: C.primary,
  },
  mainButtonText: {
    color: "#fff",
    fontSize: 15,
    fontWeight: "700",
    textAlign: "center",
  },
  busyRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  busyText: { flex: 1, color: C.text, fontSize: 13 },
  link: { color: C.primaryLight, fontSize: 14, fontWeight: "700" },
  error: { color: "#F87171", fontSize: 13 },
  list: { maxHeight: 320 },
  line: {
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    marginBottom: 6,
    backgroundColor: C.elevated,
    gap: 2,
  },
  lineNow: { borderWidth: 1, borderColor: C.primaryLight },
  lineWrong: { borderWidth: 1, borderColor: C.danger },
  styleBlock: { gap: 8 },
  styleTitle: { color: C.text, fontSize: 13, fontWeight: "600" },
  choice: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 6,
    borderRadius: 12,
  },
  // The whole width for the words, or some phones cut off the last one.
  choiceText: { flex: 1, textAlign: "center", color: C.text },
  styleRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  styleChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
  },
  styleChipOn: {
    borderColor: C.primaryLight,
    backgroundColor: "rgba(139,92,246,0.18)",
  },
  styleChipText: { color: C.secondaryText, fontSize: 13, fontWeight: "600" },
  styleChipTextOn: { color: C.text },
  swatch: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#00000055",
  },
  burnRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  burnText: { flex: 1, color: C.text, fontSize: 13, fontWeight: "600" },
  lineHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  editButton: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.primary,
  },
  editText: { color: C.primaryLight, fontSize: 12, fontWeight: "700" },
  lineTime: {
    flex: 1,
    color: C.secondaryText,
    fontSize: 11,
    fontWeight: "700",
  },
  lineText: { color: C.text, fontSize: 15, lineHeight: 24 },
  lineOriginal: { color: C.secondaryText, fontSize: 12 },
  undoBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: C.elevated,
  },
  undoText: { color: C.text, fontSize: 13, fontWeight: "600" },
  undoLink: { color: C.primaryLight, fontSize: 14, fontWeight: "800" },
  deletedBox: {
    gap: 8,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    padding: 10,
  },
  deletedHeader: { flexDirection: "row", justifyContent: "space-between" },
  deletedTitle: { color: C.secondaryText, fontSize: 13, fontWeight: "700" },
  deletedLine: { flexDirection: "row", alignItems: "center", gap: 10 },
  deletedText: { color: C.secondaryText, fontSize: 14 },
  restoreButton: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.primary,
  },
  restoreText: { color: C.primaryLight, fontSize: 13, fontWeight: "700" },
  keyLink: { color: C.secondaryText, fontSize: 12 },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "center",
    padding: 24,
  },
  sheet: {
    backgroundColor: C.card,
    borderRadius: 16,
    padding: 18,
    gap: 14,
    maxWidth: 520,
    width: "100%",
    alignSelf: "center",
  },
  sheetTitle: { color: C.text, fontSize: 17, fontWeight: "700" },
  sheetText: { color: C.secondaryText, fontSize: 13, lineHeight: 20 },
  openButton: {
    alignSelf: "flex-start",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.primary,
  },
  openButtonText: { color: C.primaryLight, fontSize: 13, fontWeight: "700" },
  input: {
    color: C.text,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  sheetButtons: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  removeText: { color: "#F87171", fontSize: 13, fontWeight: "600" },
});
