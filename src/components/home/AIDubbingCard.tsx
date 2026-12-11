import { useRouter } from "expo-router";
import { Pressable, Text, View } from "react-native";

import { homeStyles as styles } from "@/styles/home.styles";

/** Pick a video, then the Edit page opens at the AI Dub section. */
export default function AIDubbingCard() {
  const router = useRouter();
  return (
    <Pressable
      style={styles.dubbingCard}
      onPress={() =>
        router.push({ pathname: "/import-video", params: { open: "dub" } })
      }
    >
      <View style={styles.dubbingIcon}>
        <Text style={styles.toolEmoji}>🎙</Text>
      </View>

      <View style={styles.dubbingInfo}>
        <Text style={styles.dubbingTitle}>AI Video Dubbing</Text>

        <Text style={styles.dubbingDescription}>
          Translate and dub videos into Burmese.
        </Text>

        <View style={styles.badge}>
          <Text style={styles.badgeText}>ONLINE AI · FREE</Text>
        </View>
      </View>

      <Text style={styles.arrow}>›</Text>
    </Pressable>
  );
}
