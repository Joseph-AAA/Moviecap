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
 * "Joining videos… 45%", "Moving parts… 45%" or "Exporting… 45%": work that
 * must not be disturbed. Covers the whole page, only Cancel can be touched.
 */
export default function ProgressModal({
  visible,
  title,
  hint,
  progress,
  cancelling = false,
  onCancel,
}: {
  visible: boolean;
  title: string;
  hint: string;
  /** 0..1, or null: not known. */
  progress: number | null;
  /** Cancel was tapped, it is stopping. */
  cancelling?: boolean;
  /** Left out: it can't be cancelled (a moment's work). */
  onCancel?: () => void;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {}}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <ActivityIndicator size="large" color={C.primaryLight} />
          <Text style={styles.title}>
            {title}
            {progress !== null && ` ${Math.round(progress * 100)}%`}
          </Text>
          {progress !== null && (
            <View style={styles.bar}>
              <View
                style={[
                  styles.fill,
                  { width: `${Math.round(progress * 100)}%` },
                ]}
              />
            </View>
          )}
          <Text style={styles.hint}>{hint}</Text>
          {onCancel && (
            <Pressable onPress={onCancel} disabled={cancelling} hitSlop={8}>
              <Text style={styles.cancel}>
                {cancelling ? "Cancelling…" : "Cancel"}
              </Text>
            </Pressable>
          )}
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
