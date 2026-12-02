import type { ReactNode } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from "react-native";

/**
 * The dark background of a pop-up card that can SCROLL: when the card is
 * taller than the screen (phone turned sideways, keyboard open), its
 * bottom buttons can still be reached. A tap outside the card calls
 * `onClose` (when given). The card itself should swallow its own taps.
 */
export default function ScrollableBackdrop({
  onClose,
  style,
  children,
}: {
  onClose?: () => void;
  /** The backdrop look (colour, padding, centring). */
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <Pressable
        style={[style, styles.fill]}
        onPress={onClose}
        disabled={!onClose}
      >
        {children}
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { flexGrow: 1 },
  fill: { flexGrow: 1 },
});
