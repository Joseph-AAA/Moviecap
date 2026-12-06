import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { MovieCapColors as C } from "@/constants/theme";

/**
 * 💡 "About Gemini costs" in the key screen: free key, the optional paid
 * plan, and about what each AI step costs (estimates, Dec 2026 prices).
 */
const ROWS: { what: string; cost: string }[] = [
  { what: "✏️ Your own subtitles", cost: "Free (no Gemini)" },
  { what: "🎙 Listen & translate", cost: "≈ RM0.25" },
  { what: "📖 Suggest story", cost: "≈ RM0.45" },
  { what: "🗣 Voice (all lines)", cost: "≈ RM0.60" },
];

export default function GeminiCostInfo() {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.box}>
      <Pressable
        onPress={() => setOpen((v) => !v)}
        hitSlop={6}
        style={styles.header}
        accessibilityLabel="About Gemini costs"
      >
        <Text style={styles.title}>💡 About Gemini costs</Text>
        <Text style={styles.title}>{open ? "▲" : "▼"}</Text>
      </Pressable>
      {open && (
        <View style={{ gap: 8 }}>
          <Text style={styles.text}>
            <Text style={styles.bold}>Free key:</Text> no card needed. It has a
            daily limit (resets about 3–4 pm Malaysia time). When it is used up,
            try again later.
          </Text>
          <Text style={styles.text}>
            <Text style={styles.bold}>Need more?</Text> Turn on the paid plan in
            Google AI Studio: prepay from US$5 (about RM22). No monthly fee; it
            stops when the credit is used up. You do NOT need Google AI Pro.
          </Text>
          <Text style={styles.label}>About the cost of a 10-minute video</Text>
          <View style={styles.table}>
            {ROWS.map((r, i) => (
              <View key={r.what} style={[styles.row, i > 0 && styles.rowLine]}>
                <Text style={[styles.cell, { flex: 1.4 }]}>{r.what}</Text>
                <Text style={[styles.cell, styles.cost]}>{r.cost}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.small}>
            Only on the paid plan; free keys pay nothing. Estimates (±50%);
            Google may double the voice price from 1 Jan 2027. Your exact use is
            shown in Google AI Studio.
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    padding: 10,
    gap: 8,
  },
  header: { flexDirection: "row", justifyContent: "space-between" },
  title: { color: C.text, fontSize: 14, fontWeight: "700" },
  text: { color: C.secondaryText, fontSize: 13, lineHeight: 19 },
  bold: { color: C.text, fontWeight: "700" },
  label: { color: C.text, fontSize: 13, fontWeight: "600" },
  table: {
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 8,
    overflow: "hidden",
  },
  row: { flexDirection: "row", paddingHorizontal: 10, paddingVertical: 7 },
  rowLine: { borderTopWidth: 1, borderTopColor: C.border },
  cell: { color: C.text, fontSize: 13 },
  cost: { flex: 1, textAlign: "right", fontWeight: "700" },
  small: { color: C.secondaryText, fontSize: 11, lineHeight: 16 },
});
