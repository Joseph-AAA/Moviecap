import { Pressable, Text, View } from "react-native";

import { MovieCapColors as C } from "@/constants/theme";

export type EditedPreviewStatus = "rendering" | "ready" | "error";

interface EditedPreviewBarProps {
  status: EditedPreviewStatus;
  showEdited: boolean;
  onShowEditedChange: (showEdited: boolean) => void;
  /** ✂ Cut to voice: ▶ waits for this preview. */
  smooth?: boolean;
  /** The preview there is now plays on while a newer one is made. */
  updating?: boolean;
  /** There are effects to compare with the original. */
  canCompare?: boolean;
}

/**
 * Under the Edit page player: what happens while the edited preview renders
 * (the card on the video shows how far it is), then an Edited / Original switch.
 */
export default function EditedPreviewBar({
  status,
  showEdited,
  onShowEditedChange,
  smooth = false,
  updating = false,
  canCompare = true,
}: EditedPreviewBarProps) {
  if (status === "rendering") {
    return (
      <Text style={{ color: C.secondaryText, fontSize: 12 }}>
        {updating
          ? "The preview is being updated. You can keep playing and editing."
          : smooth
            ? "Tap ▶ and it plays when the smooth preview is ready. You can keep editing."
            : "Showing the original until the effects are ready. You can keep playing and editing."}
      </Text>
    );
  }

  if (status === "error") {
    return (
      <Text style={{ color: C.secondaryText, fontSize: 12 }}>
        {smooth
          ? "The smooth preview couldn’t be made, so playing may stop for a moment at each cut. Export still works."
          : "The effects preview couldn’t be made. Export still works."}
      </Text>
    );
  }

  if (!canCompare) return null;

  return (
    <View
      style={{
        flexDirection: "row",
        alignSelf: "flex-start",
        backgroundColor: C.elevated,
        borderRadius: 10,
        padding: 3,
      }}
    >
      {[
        { value: true, label: "✨ Edited" },
        { value: false, label: "Original" },
      ].map((option) => {
        const selected = showEdited === option.value;
        return (
          <Pressable
            key={option.label}
            onPress={() => onShowEditedChange(option.value)}
            style={{
              paddingHorizontal: 14,
              paddingVertical: 7,
              borderRadius: 8,
              backgroundColor: selected ? C.primary : "transparent",
            }}
          >
            <Text
              style={{
                color: selected ? "#fff" : C.secondaryText,
                fontSize: 13,
                fontWeight: "600",
              }}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
