import {
  useEffect,
  useState,
  type ComponentProps,
  type RefObject,
} from "react";
import { ScrollView } from "react-native";

/** Switch page scrolling off (true) / on (false) for every subscriber. */
export type ScrollLock = Set<(locked: boolean) => void>;

/**
 * A ScrollView that drags (trim handles, the white ball, the zoomed video...)
 * can stop without redrawing the whole page: only this view redraws, its
 * content is passed through unchanged. Redrawing the Edit page at the start
 * of every drag made drags start late on small phones.
 */
export default function LockableScrollView({
  lock,
  scrollEnabled = true,
  ...props
}: ComponentProps<typeof ScrollView> & { lock: RefObject<ScrollLock> }) {
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    const listeners = lock.current;
    listeners.add(setLocked);
    return () => {
      listeners.delete(setLocked);
    };
  }, [lock]);
  return <ScrollView {...props} scrollEnabled={scrollEnabled && !locked} />;
}
