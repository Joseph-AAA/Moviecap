import { useVideoPlayer, VideoView } from "expo-video";
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { MovieCapColors as C } from "@/constants/theme";
import { saveClipToGallery, shareClip } from "@/services/shareClip";
import { playableUri } from "@/utils/playableUri";

interface ExportPlayerModalProps {
  uri: string;
  title: string;
  onClose: () => void;
}

/**
 * Full-screen player for one exported clip.
 * Mount it only while a clip is selected so each clip gets a fresh player.
 */
export default function ExportPlayerModal({
  uri,
  title,
  onClose,
}: ExportPlayerModalProps) {
  // contentUri is required on Android (same fix as the editor preview).
  const videoUri = useMemo(() => playableUri(uri), [uri]);

  const player = useVideoPlayer(videoUri, (instance) => {
    instance.play();
  });
  const [busy, setBusy] = useState<"save" | "share" | null>(null);
  const run = async (kind: "save" | "share") => {
    setBusy(kind);
    try {
      if (kind === "share") {
        await shareClip(uri);
      } else {
        const ok = await saveClipToGallery(uri);
        Alert.alert(
          ok ? "Saved to Gallery" : "Not saved",
          ok
            ? "Find it in your phone's Gallery / Photos."
            : "Please allow MovieCap to save to your photos and try again.",
        );
      }
    } catch (error) {
      Alert.alert(
        "Could not do that",
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>

          <Pressable onPress={onClose} style={styles.closeButton} hitSlop={8}>
            <Text style={styles.closeText}>Close</Text>
          </Pressable>
        </View>

        <VideoView
          player={player}
          style={styles.video}
          contentFit="contain"
          nativeControls
          allowsPictureInPicture={false}
        />

        {/* Get the video out of MovieCap. */}
        <View style={styles.actions}>
          <Pressable
            onPress={() => void run("save")}
            disabled={busy !== null}
            style={[styles.action, busy !== null && { opacity: 0.6 }]}
          >
            {busy === "save" ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.actionText}>💾 Save to Gallery</Text>
            )}
          </Pressable>
          <Pressable
            onPress={() => void run("share")}
            disabled={busy !== null}
            style={[
              styles.action,
              styles.actionShare,
              busy !== null && { opacity: 0.6 },
            ]}
          >
            {busy === "share" ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.actionText}>📤 Share</Text>
            )}
          </Pressable>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#000000",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  actions: {
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  action: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 13,
    borderRadius: 12,
    backgroundColor: "#2563EB",
  },
  actionShare: { backgroundColor: C.primary },
  actionText: { color: "#fff", fontSize: 15, fontWeight: "700" },
  title: {
    flex: 1,
    color: C.text,
    fontSize: 16,
    fontWeight: "700",
  },
  closeButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: C.elevated,
  },
  closeText: {
    color: C.text,
    fontSize: 14,
    fontWeight: "600",
  },
  video: {
    flex: 1,
  },
});
