import { useEffect, useRef, useState } from "react";
import { Text, type StyleProp, type TextStyle } from "react-native";

import { SUBTITLE_MAX_LINES } from "@/services/dub/subtitleStyle";

const STEP = 0.9;
const MIN_SCALE = 0.4;

/**
 * Subtitle text that never takes more than two lines: it is laid out,
 * the real number of lines is measured, and the font shrinks step by step
 * until it fits (Burmese wraps at spaces, so an estimate isn't enough).
 * `onFitted` fires once the final size is on screen.
 */
export default function FitSubtitleText({
  text,
  baseSize,
  style,
  onFitted,
}: {
  text: string;
  baseSize: number;
  style: StyleProp<TextStyle>;
  onFitted?: () => void;
}) {
  // Start again whenever the text or the size changes.
  const key = `${baseSize}|${text}`;
  const [fit, setFit] = useState({ key, scale: 1, done: false });
  const current = fit.key === key ? fit : { key, scale: 1, done: false };
  if (current !== fit) setFit(current);

  // Backup: if Android doesn't report the layout (it can skip it when the
  // text changes in place), show the text anyway after a moment.
  const onFittedRef = useRef(onFitted);
  useEffect(() => {
    onFittedRef.current = onFitted;
  });
  useEffect(() => {
    if (current.done) return;
    const timer = setTimeout(() => {
      setFit((f) => (f.key === key && !f.done ? { ...f, done: true } : f));
      onFittedRef.current?.();
    }, 200);
    return () => clearTimeout(timer);
  }, [key, current.done, current.scale]);

  const size = baseSize * current.scale;
  const atFloor = current.scale <= MIN_SCALE;

  return (
    <Text
      // Hidden while being measured, so a too-long first layout never flashes.
      style={[
        style,
        {
          fontSize: size,
          lineHeight: size * 1.65,
          opacity: current.done ? 1 : 0,
        },
      ]}
      // While measuring, let it wrap freely; at the smallest size, cut at 2.
      numberOfLines={current.done || atFloor ? SUBTITLE_MAX_LINES : undefined}
      onTextLayout={(e) => {
        if (current.done) return;
        const lines = e.nativeEvent.lines.length;
        if (lines > SUBTITLE_MAX_LINES && !atFloor) {
          setFit({
            key,
            scale: Math.max(MIN_SCALE, current.scale * STEP),
            done: false,
          });
        } else {
          setFit({ key, scale: current.scale, done: true });
          onFitted?.();
        }
      }}
    >
      {text}
    </Text>
  );
}
