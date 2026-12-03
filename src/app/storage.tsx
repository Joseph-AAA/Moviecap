import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  APPLY_MY_DEFAULTS_SETTING,
  AUTO_DUB_NEW_SETTING,
  AUTO_DUB_STYLE_SETTING,
  MIRROR_NEW_SETTING,
} from "@/constants/settings";
import {
  loadMyDefaults,
  removeMyDefault,
  saveBackgroundDefault,
  saveFrameDefault,
} from "@/services/myDefaultsStore";
import type { MyDefaults } from "@/services/timeline/myDefaults";
import { MovieCapColors as C } from "@/constants/theme";
import { getAppSetting, saveAppSetting } from "@/services/database";
import {
  formatBytes,
  getStorageUsage,
  tidyStorage,
  type StorageUsage,
} from "@/services/storage";

/**
 * ⚙ Settings: "AI Dub for new videos", and Storage: how much space
 * MovieCap uses, and a Clean up button that
 * removes only temporary files and edited previews (never videos, voices
 * or exported clips).
 */
export default function StorageScreen() {
  const router = useRouter();
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [cleaning, setCleaning] = useState(false);
  // AI Dub runs by itself on new videos unless switched off here.
  const [autoDub, setAutoDub] = useState(true);
  // What AI Dub writes for new videos (translate exactly by default).
  const [dubStyle, setDubStyle] = useState<"recap" | "dialogue">("dialogue");
  // "My defaults": items added to every NEW video.
  const [myDefaults, setMyDefaults] = useState<MyDefaults | null>(null);
  const [applyDefaults, setApplyDefaults] = useState(true);
  // New videos start mirrored (⇋) unless switched off here.
  const [mirrorNew, setMirrorNew] = useState(true);

  const load = useCallback(() => {
    loadMyDefaults()
      .then(setMyDefaults)
      .catch(() => {});
    getAppSetting(APPLY_MY_DEFAULTS_SETTING)
      .then((value) => setApplyDefaults(value !== "off"))
      .catch(() => {});
    getAppSetting(AUTO_DUB_STYLE_SETTING)
      .then((value) => setDubStyle(value === "recap" ? "recap" : "dialogue"))
      .catch(() => {});
    getAppSetting(AUTO_DUB_NEW_SETTING)
      .then((value) => setAutoDub(value !== "off"))
      .catch(() => {});
    getAppSetting(MIRROR_NEW_SETTING)
      .then((value) => setMirrorNew(value !== "off"))
      .catch(() => {});
    getStorageUsage()
      .then(setUsage)
      .catch((error) => {
        console.warn("Storage usage failed:", error);
        Alert.alert("Storage", "Could not read the storage sizes.");
      });
  }, []);
  useFocusEffect(load);

  const cleanable = usage ? usage.temporary + usage.previews : 0;
  const total = usage
    ? usage.originals +
      usage.exports +
      usage.voices +
      usage.other +
      usage.previews +
      usage.temporary
    : 0;

  const cleanUp = () => {
    Alert.alert(
      "Clean up?",
      "Temporary files and edited previews are removed. Your videos, " +
        "Burmese voices, edits and exported clips are NOT touched. " +
        "Edited previews are made again when you watch them.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clean up",
          onPress: async () => {
            setCleaning(true);
            try {
              const freed = await tidyStorage({ previews: true });
              load();
              Alert.alert("Done", `${formatBytes(freed)} freed.`);
            } catch (error) {
              console.warn("Clean up failed:", error);
              Alert.alert("Clean up", "Could not remove some files.");
            } finally {
              setCleaning(false);
            }
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView style={styles.page} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Text style={styles.back}>‹ Back</Text>
        </Pressable>
        <Text style={styles.title}>Settings</Text>
        <View style={{ width: 56 }} />
      </View>

      {!usage ? (
        <ActivityIndicator color={C.primaryLight} style={{ marginTop: 40 }} />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.section}>AI DUB</Text>
          <View style={styles.card}>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowLabel}>🇲🇲 AI Dub for new videos</Text>
                <Text style={styles.rowHint}>
                  {autoDub
                    ? "On: new videos are translated and get the Burmese voice by themselves (uses Gemini credit)."
                    : "Off: new videos start with AI Dub off. Turn it on in the Edit page when you want it."}
                </Text>
              </View>
              <Switch
                value={autoDub}
                onValueChange={(on) => {
                  setAutoDub(on);
                  saveAppSetting(AUTO_DUB_NEW_SETTING, on ? "on" : "off").catch(
                    () => {},
                  );
                }}
              />
            </View>
          </View>

          {autoDub && (
            <View style={styles.card}>
              <Text style={styles.rowLabel}>AI Dub style for new videos</Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {(
                  [
                    { id: "dialogue", label: "🗣 Translate dialogue" },
                    { id: "recap", label: "📖 Suggest story" },
                  ] as const
                ).map((o) => (
                  <Pressable
                    key={o.id}
                    onPress={() => {
                      setDubStyle(o.id);
                      saveAppSetting(AUTO_DUB_STYLE_SETTING, o.id).catch(
                        () => {},
                      );
                    }}
                    style={[
                      styles.styleChip,
                      dubStyle === o.id && styles.styleChipOn,
                    ]}
                  >
                    <Text
                      style={[
                        styles.styleChipText,
                        dubStyle === o.id && styles.styleChipTextOn,
                      ]}
                    >
                      {o.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.rowHint}>
                {dubStyle === "recap"
                  ? "Gemini suggests a story-style narration with ⏸ commentary moments."
                  : "Gemini listens and translates the actors' lines exactly into Burmese."}
              </Text>
            </View>
          )}

          <Text style={styles.section}>EDIT</Text>
          <View style={styles.card}>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowLabel}>⇋ Mirror new videos</Text>
                <Text style={styles.rowHint}>
                  {mirrorNew
                    ? "On: new videos start flipped left ↔ right. Tap ⇋ Mirror in the Edit page to turn it back for one video."
                    : "Off: new videos start normal. Tap ⇋ Mirror in the Edit page when you want it."}
                </Text>
              </View>
              <Switch
                value={mirrorNew}
                onValueChange={(on) => {
                  setMirrorNew(on);
                  saveAppSetting(MIRROR_NEW_SETTING, on ? "on" : "off").catch(
                    () => {},
                  );
                }}
              />
            </View>
          </View>

          <Text style={styles.section}>MY DEFAULTS</Text>
          <View style={styles.card}>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowLabel}>
                  ⭐ Add my defaults to new videos
                </Text>
                <Text style={styles.rowHint}>
                  Saved with “⭐ Set as default” in the Edit page (text, image,
                  video, music, frame, background).
                </Text>
              </View>
              <Switch
                value={applyDefaults}
                onValueChange={(on) => {
                  setApplyDefaults(on);
                  saveAppSetting(
                    APPLY_MY_DEFAULTS_SETTING,
                    on ? "on" : "off",
                  ).catch(() => {});
                }}
              />
            </View>
            {myDefaults &&
            myDefaults.texts.length +
              myDefaults.images.length +
              myDefaults.videos.length +
              myDefaults.audios.length ===
              0 &&
            !myDefaults.frame &&
            !myDefaults.background ? (
              <Text style={styles.rowHint}>Nothing saved yet.</Text>
            ) : null}
            {myDefaults &&
              [
                ...myDefaults.texts.map((t) => ({
                  kind: "texts" as const,
                  key: t.key,
                  label: `T  ${t.text.split(String.fromCharCode(10))[0] || "Text"}`,
                })),
                ...myDefaults.images.map((i) => ({
                  kind: "images" as const,
                  key: i.key,
                  label: "🖼  Image",
                })),
                ...myDefaults.videos.map((v) => ({
                  kind: "videos" as const,
                  key: v.key,
                  label: `🎞  ${v.name || "Video"}`,
                })),
                ...myDefaults.audios.map((a) => ({
                  kind: "audios" as const,
                  key: a.key,
                  label: `🎵  ${a.name || "Music"}`,
                })),
              ].map((item) => (
                <View key={item.key} style={styles.row}>
                  <Text
                    style={[styles.rowLabel, { flex: 1 }]}
                    numberOfLines={1}
                  >
                    {item.label}
                  </Text>
                  <Pressable
                    hitSlop={8}
                    onPress={() =>
                      removeMyDefault(item.kind, item.key)
                        .then(loadMyDefaults)
                        .then(setMyDefaults)
                        .catch(() => {})
                    }
                    accessibilityLabel="Remove this default"
                  >
                    <Text style={styles.remove}>✕ Remove</Text>
                  </Pressable>
                </View>
              ))}
            {myDefaults?.frame && (
              <View style={styles.row}>
                <Text style={[styles.rowLabel, { flex: 1 }]}>
                  {myDefaults.frame.style === "neon"
                    ? "⚡ Neon frame"
                    : "✨ Gold frame"}{" "}
                  · {myDefaults.frame.thickness} px
                </Text>
                <Pressable
                  hitSlop={8}
                  onPress={() =>
                    saveFrameDefault(null)
                      .then(loadMyDefaults)
                      .then(setMyDefaults)
                      .catch(() => {})
                  }
                >
                  <Text style={styles.remove}>✕ Remove</Text>
                </Pressable>
              </View>
            )}
          </View>

          {myDefaults?.background && (
            <View style={[styles.card, { marginTop: -8 }]}>
              <View style={styles.row}>
                <Text style={[styles.rowLabel, { flex: 1 }]} numberOfLines={1}>
                  {!myDefaults.background.enabled
                    ? "🖼  Background: off"
                    : !myDefaults.background.source
                      ? "🖼  Background: black"
                      : myDefaults.background.source.kind === "default"
                        ? "🌿  Background: default video"
                        : `🖼  Background: ${myDefaults.background.source.name || "yours"}`}
                </Text>
                <Pressable
                  hitSlop={8}
                  onPress={() =>
                    saveBackgroundDefault(null)
                      .then(loadMyDefaults)
                      .then(setMyDefaults)
                      .catch(() => {})
                  }
                  accessibilityLabel="Remove the saved background"
                >
                  <Text style={styles.remove}>✕ Remove</Text>
                </Pressable>
              </View>
            </View>
          )}

          <Text style={styles.section}>STORAGE</Text>
          <View style={styles.card}>
            <Text style={styles.big}>{formatBytes(total)}</Text>
            <Text style={styles.meta}>
              used by MovieCap · {formatBytes(usage.free)} free on this phone
            </Text>
          </View>

          <View style={styles.card}>
            <Row icon="🎬" label="Original videos" bytes={usage.originals} />
            <Row icon="📤" label="Exported clips" bytes={usage.exports} />
            <Row icon="🗣" label="Burmese voices" bytes={usage.voices} />
            <Row
              icon="🖼"
              label="Thumbnails, images & settings"
              bytes={usage.other}
            />
            <Row
              icon="✨"
              label="Edited previews"
              hint="made again when needed"
              bytes={usage.previews}
            />
            <Row
              icon="🧹"
              label="Temporary files"
              hint="safe to remove"
              bytes={usage.temporary}
            />
          </View>

          <Pressable
            onPress={cleanUp}
            disabled={cleaning || cleanable === 0}
            style={[
              styles.button,
              (cleaning || cleanable === 0) && { opacity: 0.5 },
            ]}
          >
            {cleaning ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.buttonText}>
                {cleanable > 0
                  ? `🧹 Clean up ${formatBytes(cleanable)}`
                  : "✓ Nothing to clean up"}
              </Text>
            )}
          </Pressable>
          <Text style={styles.meta}>
            Temporary files are also removed each time the app starts. To free
            more space, delete clips or projects you no longer need.
          </Text>

          {usage.projects.length > 0 && (
            <>
              <Text style={styles.section}>BY PROJECT</Text>
              <View style={styles.card}>
                {usage.projects.map((p) => (
                  <Row key={p.id} label={p.name} bytes={p.bytes} />
                ))}
              </View>
            </>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function Row({
  icon,
  label,
  hint,
  bytes,
}: {
  icon?: string;
  label: string;
  hint?: string;
  bytes: number;
}) {
  return (
    <View style={styles.row}>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowLabel} numberOfLines={1}>
          {icon ? `${icon}  ` : ""}
          {label}
        </Text>
        {hint ? <Text style={styles.rowHint}>{hint}</Text> : null}
      </View>
      <Text style={styles.rowValue}>{formatBytes(bytes)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.background },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  back: { color: C.primaryLight, fontSize: 16, fontWeight: "700", width: 56 },
  title: { color: C.text, fontSize: 18, fontWeight: "800" },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  card: {
    backgroundColor: C.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    padding: 14,
    gap: 12,
  },
  big: { color: C.text, fontSize: 28, fontWeight: "800" },
  meta: { color: C.secondaryText, fontSize: 12 },
  section: {
    color: C.secondaryText,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1,
    marginTop: 6,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  rowLabel: { color: C.text, fontSize: 14, fontWeight: "600" },
  rowHint: { color: C.secondaryText, fontSize: 11, marginTop: 1 },
  remove: { color: "#F87171", fontSize: 13, fontWeight: "700" },
  styleChip: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.border,
  },
  styleChipOn: {
    borderColor: C.primaryLight,
    backgroundColor: "rgba(139,92,246,0.18)",
  },
  styleChipText: { color: C.secondaryText, fontSize: 13, fontWeight: "600" },
  styleChipTextOn: { color: C.text },
  rowValue: { color: C.text, fontSize: 14, fontWeight: "700" },
  button: {
    alignItems: "center",
    paddingVertical: 13,
    borderRadius: 12,
    backgroundColor: C.primary,
  },
  buttonText: { color: "#fff", fontSize: 15, fontWeight: "700" },
});
