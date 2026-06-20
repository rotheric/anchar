import { decodeFromFragment, parseExtensionFragment } from "../encoder/index.js";
import type { SelectionItem } from "../shared/types.js";

export type DetectResult =
  | { kind: "none" }
  | { kind: "decode_error" }
  | { kind: "decoded"; items: SelectionItem[] };

/**
 * Check location.hash for an extension fragment and attempt decode.
 * Never throws — all errors become DetectResult.decode_error.
 * Returns none if the fragment doesn't match the extension marker.
 *
 * Recognizes both fragment shapes the encoder can emit:
 *  - `#h1=<payload>` (no existing anchor)
 *  - `#<anchor>:~:h1=<payload>` (anchor-preserving form for pages with a native hash)
 * Delegates that detection to `parseExtensionFragment` so the gate cannot drift from
 * the decoder's own accepted grammar.
 */
export function detectAndDecode(hash: string): DetectResult {
  if (!hash || hash === "#") return { kind: "none" };

  const fragment = hash.startsWith("#") ? hash.slice(1) : hash;
  if (parseExtensionFragment(fragment) === null) return { kind: "none" };

  try {
    const items = decodeFromFragment(hash);
    if (items === null) return { kind: "decode_error" };
    return { kind: "decoded", items };
  } catch {
    return { kind: "decode_error" };
  }
}
