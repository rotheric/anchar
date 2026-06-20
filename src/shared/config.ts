/**
 * Shared constants for URL-fragment text highlight replay extension.
 *
 * Fragment format: <baseUrl>#h1=<urlsafe-base64-no-padding>
 * The `h1=` prefix is the extension marker AND version hint.
 * It avoids collision with plain anchors and the W3C Text Fragment spec (#:~:text=).
 *
 * Payload version 1 binary layout:
 *   byte[0]    : version byte = 0x01
 *   varint     : fragment count
 *   per fragment:
 *     varint   : selectedText byte length
 *     varint   : prefixContext byte length
 *     varint   : suffixContext byte length
 *     bytes    : selectedText (UTF-8)
 *     bytes    : prefixContext (UTF-8)
 *     bytes    : suffixContext (UTF-8)
 *
 * Normalization rules (applied identically at capture and replay):
 *   1. Unicode NFC normalization
 *   2. Remove every character that is not a Unicode letter, digit, or whitespace
 *      (strips ASCII/Unicode punctuation and symbols entirely — see normalizer module)
 *   3. Collapse all whitespace runs (space, tab, newline, etc.) to a single ASCII space
 *   4. Trim leading and trailing whitespace
 *
 * Prefix/suffix context:
 *   Grown from 0 up to MAX_CONTEXT_CHARS each side until the triple
 *   (prefix + selectedText + suffix) uniquely identifies one occurrence.
 */

/** Fragment marker prefix — acts as extension marker and payload version hint. */
export const FRAGMENT_MARKER = "h1=";

/** Payload version byte for version 1. */
export const PAYLOAD_VERSION = 1;

/** Maximum total URL length in bytes (conservative cross-browser limit). */
export const MAX_URL_BYTES = 8192;

/** Maximum fragment payload length in bytes (leaves room for base URL + marker). */
export const MAX_FRAGMENT_PAYLOAD_BYTES = 6144;

/**
 * Maximum base64url payload length, in characters, accepted on the decode path.
 *
 * Derived from MAX_FRAGMENT_PAYLOAD_BYTES: unpadded base64url uses ceil(bytes*4/3)
 * characters. location.hash is attacker-controlled on any matched page, so the
 * decoder rejects an oversized fragment by string length *before* allocating the
 * decoded byte buffer — capping the memory/CPU a hostile URL can force.
 */
export const MAX_FRAGMENT_B64_CHARS = Math.ceil((MAX_FRAGMENT_PAYLOAD_BYTES * 4) / 3);

/** Maximum prefix or suffix context characters grown during anchor minimization. */
export const MAX_CONTEXT_CHARS = 32;

/** CSS class applied to the currently active replay highlight element. */
export const HIGHLIGHT_CLASS = "anchar-highlight-active";

/**
 * Background color of the active replay highlight. The highlight's *text* color
 * is not fixed: it is derived from this background at render time so the
 * highlighted passage stays readable regardless of the page's own text color
 * (see `readableTextColor` in the highlight renderer).
 */
export const HIGHLIGHT_BG_COLOR = "#ffeb3b";

/** Keyboard shortcut command name registered in the extension manifest. */
export const CAPTURE_COMMAND = "capture_selection";

/**
 * Master switch for the spotlight blur presentation.
 *
 * When `true`, each highlight is visited in two steps — "spotlight" (highlight +
 * the rest of the page blurred) then "reveal" (highlight, blur removed) — the
 * full presentation experience.
 *
 * When `false` (current setting) there is NO blur at all and navigation is a
 * plain highlight-to-highlight walk: one step per highlight, no intermediate
 * reveal phase. The blur machinery in the highlight renderer and the two-phase
 * logic in `replay/state` are deliberately retained, just not exercised — flip
 * this back to `true` to restore the spotlight presentation.
 */
export const SPOTLIGHT_ENABLED = false;
