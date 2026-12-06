import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { MovieCapColors as C } from "@/constants/theme";

/**
 * "Joining videos… 45%" while ➕ Join to end of main video runs (or
 * "Moving parts…" while ✋ a moved part is saved).
 */
export default function JoinProgressModal({
  title = "Joining videos…",
  progress,
  onCancel,
}: {
  title?: string;
  /** 0..1, or null = closed. */
  progress: number | null;
  onCancel: () => void;
}) {
  return (
    <Modal
      visible={progress !== null}
      transparent
      animationType="fade"
      onRequestClose={() => {}}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <ActivityIndicator size="large" color={C.primaryLight} />
          <Text style={styles.title}>
            {title} {Math.round((progress ?? 0) * 100)}%
          </Text>
          <View style={styles.bar}>
            <View
              style={[
                styles.fill,
                { width: `${Math.round((progress ?? 0) * 100)}%` },
              ]}
            />
          </View>
          <Text style={styles.hint}>
            The whole video is saved again once. Please keep MovieCap open.
          </Text>
          <Pressable onPress={onCancel} hitSlop={8}>
            <Text style={styles.cancel}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.65)",
    justifyContent: "center",
    padding: 24,
  },
  sheet: {
    backgroundColor: C.card,
    borderRadius: 16,
    padding: 20,
    gap: 12,
    alignItems: "center",
    maxWidth: 480,
    width: "100%",
    alignSelf: "center",
  },
  title: { color: C.text, fontSize: 17, fontWeight: "700" },
  bar: {
    alignSelf: "stretch",
    height: 8,
    borderRadius: 4,
    backgroundColor: C.elevated,
    overflow: "hidden",
  },
  fill: { height: 8, backgroundColor: C.primary },
  hint: { color: C.secondaryText, fontSize: 12, textAlign: "center" },
  cancel: { color: C.primaryLight, fontSize: 15, fontWeight: "700" },
});
