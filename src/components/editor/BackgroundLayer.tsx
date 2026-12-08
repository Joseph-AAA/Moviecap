/* eslint-disable react-hooks/immutability -- expo-video players are controlled by setting their properties. */
/**
 * The background behind the main video in the editor preview (live, never
 * rendered): the default video, your video (looped, muted) or your image,
 * in its box on the picture, only during its time.
 */
import { Image } from "expo-image";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";

import { usePlayerRepair } from "@/components/editor/usePlayerRepair";
import type { VideoContentRect } from "@/components/editor/VideoPreview";
import { backgroundUri } from "@/services/backgroundAsset";
import { loopPart } from "@/services/timeline/background";
import { clipTime, type SlowPart } from "@/services/timeline/stretch";
import type { BackgroundSettings, BackgroundSource } from "@/types/edit";

interface Props {
  settings: BackgroundSettings;
  /** Where the whole picture is (before zoom: inside the zoom layer). */
  rect: VideoContentRect;
  currentTime: number;
  isPlaying: boolean;
  speed: number;
  /** ✂ Cut to voice: the background plays on over the cuts. */
  slowParts?: SlowPart[];
}

export default function BackgroundLayer({
  settings,
  rect,
  currentTime,
  isPlaying,
  speed,
  slowParts,
}: Props) {
  const source = settings.source;
  const sourceKey = source ? `${source.kind}:${source.uri}` : null;
  // The file found for which background (an old one is never shown).
  const [found, setFound] = useState<{ key: string; uri: string } | null>(null);
  const uri = found && found.key === sourceKey ? found.uri : null;
  useEffect(() => {
    let active = true;
    if (!source || !sourceKey) return;
    backgroundUri(source)
      .then((u) => {
        if (active) setFound({ key: sourceKey, uri: u });
      })
      .catch((err) => console.warn("Background not found:", err));
    return () => {
      active = false;
    };
    // Only a different file needs looking up again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey]);

  const box = settings.backgroundBox;
  const placed = {
    position: "absolute" as const,
    left: box.x * rect.width,
    top: box.y * rect.height,
    width: box.width * rect.width,
    height: box.height * rect.height,
  };
  const visible =
    source !== null &&
    currentTime >= source.start - 0.05 &&
    currentTime <= source.end + 0.05;

  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
        overflow: "hidden",
        backgroundColor: "#000000",
      }}
    >
      {source && uri && visible ? (
        source.kind === "image" ? (
          <Image source={{ uri }} style={placed} contentFit="fill" />
        ) : (
          <BackgroundVideo
            key={uri}
            uri={uri}
            source={source}
            style={placed}
            currentTime={currentTime}
            isPlaying={isPlaying}
            speed={speed}
            slowParts={slowParts}
          />
        )
      ) : null}
    </View>
  );
}

function BackgroundVideo({
  uri,
  source,
  style,
  currentTime: videoTime,
  isPlaying,
  speed,
  slowParts,
}: {
  uri: string;
  source: BackgroundSource;
  style: object;
  currentTime: number;
  isPlaying: boolean;
  speed: number;
  slowParts?: SlowPart[];
}) {
  // Time on the finished video's clock (the same without cuts).
  const currentTime =
    source.start + clipTime(slowParts, source.start, videoTime);
  // With cuts a freeze also moves this clock on at once: not a real jump.
  const jumpLimit = slowParts?.some((p) => p.cut) ? 8 : 1;
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
  });
  const lastTime = useRef(currentTime);

  // Where the background should be at this moment of the main video.
  const expected = () => {
    const { from, to } = loopPart(source);
    const part = Number.isFinite(to)
      ? to - from
      : Math.max(0.1, source.fileDuration - from);
    return from + (Math.max(0, currentTime - source.start) % part);
  };

  usePlayerRepair(player, uri, {
    onReady: () => {
      player.currentTime = expected();
      if (isPlaying) player.play();
    },
  });

  useEffect(() => {
    player.playbackRate = speed;
  }, [player, speed]);

  useEffect(() => {
    if (isPlaying) {
      player.play();
    } else {
      player.pause();
      player.currentTime = expected();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, isPlaying]);

  useEffect(() => {
    const jumped = Math.abs(currentTime - lastTime.current) > jumpLimit;
    lastTime.current = currentTime;
    if (jumped || !isPlaying) {
      player.currentTime = expected();
      return;
    }
    // A chosen part of the file loops: jump back at its end.
    const { from, to } = loopPart(source);
    if (Number.isFinite(to) && player.currentTime >= to) {
      player.currentTime = from;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, currentTime]);

  return (
    <VideoView
      player={player}
      style={style}
      contentFit="fill"
      nativeControls={false}
      allowsPictureInPicture={false}
      surfaceType="textureView"
    />
  );
}
