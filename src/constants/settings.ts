/** App setting keys (saved with saveAppSetting / getAppSetting). */

/** "off" = new imports start with AI Dub off (no automatic translate/voice). */
export const AUTO_DUB_NEW_SETTING = "autoDubNew";

/** Saved "my defaults" (JSON: texts, images, videos, audios, frame). */
export const MY_DEFAULTS_SETTING = "myDefaults";

/** "off" = new videos do NOT get my defaults added. */
export const APPLY_MY_DEFAULTS_SETTING = "myDefaultsNew";

/**
 * AI Dub style for NEW videos: "dialogue" (listen & translate exactly,
 * default) or "recap" (📖 Suggest story). A new key, so an older saved
 * "recap" choice starts again from Translate.
 */
export const AUTO_DUB_STYLE_SETTING = "autoDubStyle2";

/** "off" = new videos are NOT mirrored (⇋ flipped left <-> right). */
export const MIRROR_NEW_SETTING = "mirrorNew";
