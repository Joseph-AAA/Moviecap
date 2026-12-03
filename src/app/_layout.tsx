import { AnimatedSplashOverlay } from "@/components/animated-icon";
import { TEXT_FONT_FILES } from "@/components/editor/layerText";
import { initializeDatabase } from "@/services/database";
import { tidyStorage } from "@/services/storage";
import { DarkTheme, Stack, ThemeProvider } from "expo-router";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  // Fonts for text on the video (loaded in the background; until then the
  // phone's font is shown).
  useFonts(TEXT_FONT_FILES);
  useEffect(() => {
    initializeDatabase()
      // Nothing is importing or exporting yet: remove temporary files
      // left from earlier (never project videos, voices or clips).
      .then(() => tidyStorage())
      .then((freed) => {
        if (freed > 0) console.log(`Tidied ${Math.round(freed / 1024)} KB`);
      })
      .catch((error) => {
        console.error("Database initialization failed:", error);
      });
  }, []);

  return (
    <ThemeProvider
      value={{
        ...DarkTheme,
        colors: {
          ...DarkTheme.colors,
          background: "#101014",
          card: "#101014",
        },
      }}
    >
      <AnimatedSplashOverlay />
      {/* Gestures that run on the display thread (smooth sliders). */}
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: "#101014" }}>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: {
              backgroundColor: "#101014",
            },
            animation: "ios_from_right",
            // Every screen stays upright; only the Edit page can turn.
            orientation: "portrait",
          }}
        >
          <Stack.Screen name="(tabs)" />

          {/* Edit page: turn the phone for video on the left, tools on the right. */}
          <Stack.Screen
            name="editor/[id]"
            options={{ orientation: "default" }}
          />

          <Stack.Screen
            name="import-video"
            options={{
              presentation: "card",
              animation: "ios_from_right",
            }}
          />
        </Stack>
      </GestureHandlerRootView>
    </ThemeProvider>
  );
}
