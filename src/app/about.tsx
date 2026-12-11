import Constants from "expo-constants";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { KeyModal } from "@/components/editor/DubPanel";
import { MovieCapColors as C } from "@/constants/theme";
import { getGeminiKey, saveGeminiKey } from "@/services/database";

/** The 4 steps of a Burmese recap, in English and Burmese. */
const STEPS: { en: string; my: string }[] = [
  {
    en: "Pick a video (＋ New Project or AI Video Dubbing).",
    my: "ဗီဒီယိုတစ်ခု ရွေးပါ။",
  },
  {
    en: "In AI Dub, choose Translate dialogue or Suggest story.",
    my: "AI Dub မှာ Translate dialogue (ဘာသာပြန်) သို့မဟုတ် Suggest story (ဇာတ်လမ်းပြော) ကို ရွေးပါ။",
  },
  {
    en: "Check the Burmese lines. Fix a wrong word with ✎ Edit.",
    my: "မြန်မာစာကြောင်းတွေကို စစ်ပါ။ စာလုံးမှားရင် ✎ Edit နဲ့ ပြင်ပါ။",
  },
  {
    en: "Tap Export to save your video.",
    my: "Export ကို နှိပ်ပြီး ဗီဒီယိုကို သိမ်းပါ။",
  },
];

/**
 * About (the person icon on Home): app version, how to use, the Gemini
 * key and what leaves the phone.
 */
export default function AboutScreen() {
  const router = useRouter();
  const version = Constants.expoConfig?.version ?? "1.0.0";
  // undefined = still loading; null = no key saved.
  const [apiKey, setApiKey] = useState<string | null | undefined>(undefined);
  const [keyOpen, setKeyOpen] = useState(false);

  useFocusEffect(
    useCallback(() => {
      getGeminiKey()
        .then(setApiKey)
        .catch(() => setApiKey(null));
    }, []),
  );

  const saveKey = (key: string | null) => {
    setKeyOpen(false);
    setApiKey(key);
    saveGeminiKey(key).catch((error) => {
      console.warn("Saving the Gemini key failed:", error);
      Alert.alert("Gemini key", "Could not save the key. Please try again.");
    });
  };

  return (
    <SafeAreaView style={styles.page} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Text style={styles.back}>‹ Back</Text>
        </Pressable>
        <Text style={styles.title}>About</Text>
        <View style={{ width: 56 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.card, styles.appCard]}>
          <View style={styles.logo}>
            <View style={styles.playIcon} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.appName}>MovieCap</Text>
            <Text style={styles.meta}>
              Burmese movie recaps with AI · version {version}
            </Text>
          </View>
        </View>

        <Text style={styles.section}>HOW TO USE</Text>
        <View style={styles.card}>
          {STEPS.map((step, index) => (
            <View key={step.en} style={styles.step}>
              <Text style={styles.stepNumber}>{index + 1}</Text>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.text}>{step.en}</Text>
                <Text style={styles.burmese}>{step.my}</Text>
              </View>
            </View>
          ))}
        </View>

        <Text style={styles.section}>GEMINI KEY</Text>
        <View style={styles.card}>
          <Text style={styles.text}>
            {apiKey === undefined
              ? "Checking…"
              : apiKey
                ? `🔑 Saved on this phone: ••••${apiKey.slice(-4)}`
                : "No key yet. AI Dub needs your own free Gemini key."}
          </Text>
          <Pressable
            style={[styles.button, apiKey === undefined && { opacity: 0.5 }]}
            disabled={apiKey === undefined}
            onPress={() => setKeyOpen(true)}
          >
            <Text style={styles.buttonText}>
              {apiKey ? "Change or remove key" : "Add your free key"}
            </Text>
          </Pressable>
        </View>

        <Text style={styles.section}>PRIVACY</Text>
        <View style={styles.card}>
          <Text style={styles.text}>
            Your videos stay on your phone. Only the sound of the video and the
            Burmese text for the voice are sent to Google Gemini, with your own
            key.
          </Text>
          <Text style={styles.burmese}>
            သင့်ဗီဒီယိုတွေက ဖုန်းထဲမှာပဲ ရှိပါတယ်။ ဗီဒီယိုရဲ့ အသံနဲ့ အသံထွက်ဖို့ မြန်မာစာသားကိုပဲ သင့်ကိုယ်ပိုင် key နဲ့
            Google Gemini ဆီ ပို့ပါတယ်။
          </Text>
        </View>
      </ScrollView>

      <KeyModal
        visible={keyOpen}
        current={apiKey ?? null}
        onClose={() => setKeyOpen(false)}
        onSave={saveKey}
      />
    </SafeAreaView>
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
  appCard: { flexDirection: "row", alignItems: "center", gap: 14 },
  logo: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: C.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  // A white "play" triangle drawn with borders.
  playIcon: {
    width: 0,
    height: 0,
    marginLeft: 4,
    borderTopWidth: 10,
    borderBottomWidth: 10,
    borderLeftWidth: 16,
    borderTopColor: "transparent",
    borderBottomColor: "transparent",
    borderLeftColor: "#fff",
  },
  appName: { color: C.text, fontSize: 20, fontWeight: "800" },
  meta: { color: C.secondaryText, fontSize: 12, marginTop: 2 },
  section: {
    color: C.secondaryText,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1,
    marginTop: 6,
  },
  step: { flexDirection: "row", gap: 12 },
  stepNumber: {
    width: 24,
    height: 24,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: C.primary,
    color: "#fff",
    fontSize: 13,
    fontWeight: "800",
    textAlign: "center",
    lineHeight: 24,
  },
  text: { color: C.text, fontSize: 14, lineHeight: 20 },
  burmese: { color: C.secondaryText, fontSize: 14, lineHeight: 24 },
  button: {
    alignItems: "center",
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: C.primary,
  },
  buttonText: { color: "#fff", fontSize: 15, fontWeight: "700" },
});
