/**
 * Version-1 binary payload encoder/decoder.
 *
 * Payload binary layout (version 1):
 *   byte[0]       : version byte = 0x01
 *   varint        : fragment count N
 *   per fragment (N times):
 *     varint      : selectedText byte length
 *     varint      : prefixContext byte length
 *     varint      : suffixContext byte length
 *     bytes       : selectedText (UTF-8)
 *     bytes       : prefixContext (UTF-8)
 *     bytes       : suffixContext (UTF-8)
 *
 * Fragment marker: #h1=<urlsafe-base64-no-padding>
 * The "h1=" prefix is the extension marker AND payload version hint.
 * It avoids collision with plain anchors and the W3C Text Fragment spec (#:~:text=).
 */

import type { SelectionItem } from "../shared/types.js";
import { encodeVarint, decodeVarint } from "./varint.js";
import { encodeBase64Url, decodeBase64Url } from "./base64.js";
import {
  FRAGMENT_MARKER,
  PAYLOAD_VERSION,
  MAX_URL_BYTES,
  MAX_FRAGMENT_PAYLOAD_BYTES,
  MAX_FRAGMENT_B64_CHARS,
} from "../shared/config.js";

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

/** Encode SelectionItem[] into a version-1 binary payload Uint8Array. */
export function encode(items: SelectionItem[]): Uint8Array {
  const bytes: number[] = [];

  // Version byte
  bytes.push(PAYLOAD_VERSION);

  // Fragment count varint
  encodeVarint(items.length, bytes);

  for (const item of items) {
    const sel = TEXT_ENCODER.encode(item.selectedTextNormalized);
    const pre = TEXT_ENCODER.encode(item.prefixContextNormalized);
    const suf = TEXT_ENCODER.encode(item.suffixContextNormalized);

    encodeVarint(sel.length, bytes);
    encodeVarint(pre.length, bytes);
    encodeVarint(suf.length, bytes);

    for (const b of sel) bytes.push(b);
    for (const b of pre) bytes.push(b);
    for (const b of suf) bytes.push(b);
  }

  return new Uint8Array(bytes);
}

/**
 * Decode a version-1 binary payload back to SelectionItem[].
 * Throws if the version byte is not 0x01, if the payload is malformed, or if any
 * declared length would run past the end of the byte stream (Codex F11:
 * Uint8Array.slice silently truncates, so without an explicit bounds check a
 * corrupted fragment with inflated length headers would decode to partial items
 * instead of surfacing decode_error).
 * Returns decoded items with synthetic id/displayText/status fields — caller must
 * re-populate them.
 */
export function decode(bytes: Uint8Array): SelectionItem[] {
  if (bytes.length === 0) throw new Error("empty payload");

  // Decode-side size cap. The encoder enforces this on the produce side, but the
  // decoder runs against attacker-controlled location.hash on any matched page,
  // so it must reject oversized payloads independently rather than trust the
  // input (caps total memory/CPU a hostile fragment can force).
  if (bytes.length > MAX_FRAGMENT_PAYLOAD_BYTES) {
    throw new Error(
      `payload too large: ${bytes.length} bytes exceeds ${MAX_FRAGMENT_PAYLOAD_BYTES}`,
    );
  }

  const version = bytes[0];
  if (version !== PAYLOAD_VERSION) {
    throw new Error(`unsupported payload version: ${version}`);
  }

  let offset = 1;

  const [count, o1] = decodeVarint(bytes, offset);
  offset = o1;

  // Item-count sanity: each item needs at least three length varints (>= 3 bytes),
  // so a declared count larger than the remaining byte budget is structurally
  // impossible. Reject up front instead of letting the loop allocate against a
  // varint that claims hundreds of millions of items.
  if (count > bytes.length) {
    throw new Error(`implausible item count: ${count} for ${bytes.length}-byte payload`);
  }

  const items: SelectionItem[] = [];

  for (let i = 0; i < count; i++) {
    const [selLen, o2] = decodeVarint(bytes, offset);
    offset = o2;
    const [preLen, o3] = decodeVarint(bytes, offset);
    offset = o3;
    const [sufLen, o4] = decodeVarint(bytes, offset);
    offset = o4;

    const sel = readUtf8Slice(bytes, offset, selLen, "selected");
    offset += selLen;
    const pre = readUtf8Slice(bytes, offset, preLen, "prefix");
    offset += preLen;
    const suf = readUtf8Slice(bytes, offset, sufLen, "suffix");
    offset += sufLen;

    items.push({
      id: `decoded-${i}`,
      displayText: sel.slice(0, 80),
      selectedTextNormalized: sel,
      prefixContextNormalized: pre,
      suffixContextNormalized: suf,
      captureOrder: i,
      userOrder: i,
      status: "ready",
    });
  }

  if (offset !== bytes.length) {
    throw new Error(`trailing garbage: ${bytes.length - offset} unexpected bytes after decode`);
  }

  return items;
}

function readUtf8Slice(bytes: Uint8Array, offset: number, len: number, field: string): string {
  if (len < 0) throw new Error(`${field}: negative length ${len}`);
  if (offset + len > bytes.length) {
    throw new Error(
      `truncated payload: ${field} field declared ${len} bytes at offset ${offset}, only ${bytes.length - offset} available`,
    );
  }
  return TEXT_DECODER.decode(bytes.slice(offset, offset + len));
}

/**
 * Encode result type — either a URL string or an error.
 */
export type EncodeUrlResult =
  | { ok: true; url: string }
  | { ok: false; error: "too_large" | "empty_list" };

/**
 * Produce the full URL with the extension-managed fragment.
 *
 * Fragment placement rules:
 *  - No existing fragment: `<base>#h1=<payload>`
 *  - Existing extension fragment (`#h1=...` or `#anchor:~:h1=...`): replaced in place
 *  - Existing W3C Text Fragment (`#:~:text=...` or `#anchor:~:text=...`): dropped, our
 *    extension supersedes it
 *  - Existing native anchor (`#section`): preserved; our payload is appended after
 *    a `:~:` separator — `<base>#section:~:h1=<payload>`
 *
 * This keeps compatibility with hash-based SPA routing and native anchor links,
 * which would otherwise break when the extension URL is visited.
 */
export function toUrlFragment(items: SelectionItem[], baseUrl: string): EncodeUrlResult {
  if (items.length === 0) {
    return { ok: false, error: "empty_list" };
  }

  const payload = encode(items);

  if (payload.length > MAX_FRAGMENT_PAYLOAD_BYTES) {
    return { ok: false, error: "too_large" };
  }

  const b64 = encodeBase64Url(payload);
  const { base, preservedAnchor } = splitBaseAndPreservedAnchor(baseUrl);

  const url =
    preservedAnchor === null
      ? `${base}#${FRAGMENT_MARKER}${b64}`
      : `${base}#${preservedAnchor}:~:${FRAGMENT_MARKER}${b64}`;

  const urlBytes = TEXT_ENCODER.encode(url).length;
  if (urlBytes > MAX_URL_BYTES) {
    return { ok: false, error: "too_large" };
  }

  return { ok: true, url };
}

/**
 * Split a URL into its base (without fragment) and any anchor that must be preserved.
 *
 * Returned `preservedAnchor` is the leading portion of the fragment that is NOT
 * managed by this extension and NOT a W3C Text Fragment (those are replaced).
 * Returns an empty-string anchor if the fragment consists only of `:~:text=`
 * (the base stays intact but no anchor is added back).
 */
export function splitBaseAndPreservedAnchor(url: string): {
  base: string;
  preservedAnchor: string | null;
} {
  const hashIdx = url.indexOf("#");
  if (hashIdx === -1) return { base: url, preservedAnchor: null };

  const base = url.slice(0, hashIdx);
  const fragment = url.slice(hashIdx + 1);

  // Top-level extension fragment → no anchor to preserve
  if (fragment.startsWith(FRAGMENT_MARKER)) {
    return { base, preservedAnchor: null };
  }

  // Anchor with trailing `:~:h1=...` → keep anchor, drop the extension tail
  const extSepIdx = fragment.indexOf(`:~:${FRAGMENT_MARKER}`);
  if (extSepIdx !== -1) {
    const anchor = fragment.slice(0, extSepIdx);
    return { base, preservedAnchor: anchor === "" ? null : anchor };
  }

  // W3C Text Fragment (`:~:text=`) supersedes any carried anchor — drop it entirely
  const textFragIdx = fragment.indexOf(":~:text=");
  if (textFragIdx !== -1) {
    const anchor = fragment.slice(0, textFragIdx);
    return { base, preservedAnchor: anchor === "" ? null : anchor };
  }

  // Plain anchor — preserve it verbatim
  return { base, preservedAnchor: fragment };
}

/**
 * Remove the extension-managed fragment from a URL if present, preserving any
 * non-extension anchor (SPA route, section target, etc.).
 *
 * Exported mostly for tests — production callers should use `toUrlFragment`.
 */
export function stripExtensionFragment(url: string): string {
  const { base, preservedAnchor } = splitBaseAndPreservedAnchor(url);
  return preservedAnchor === null ? base : `${base}#${preservedAnchor}`;
}

/**
 * Check if a URL fragment belongs to this extension.
 *
 * Accepts the extension payload at two positions:
 *  - top of fragment: `h1=<b64>`
 *  - after a preserved anchor via W3C separator: `<anchor>:~:h1=<b64>`
 *
 * Returns the base64 payload string or null if not an extension fragment.
 */
export function parseExtensionFragment(fragment: string): string | null {
  const f = fragment.startsWith("#") ? fragment.slice(1) : fragment;
  if (f.startsWith(FRAGMENT_MARKER)) {
    return f.slice(FRAGMENT_MARKER.length);
  }
  const sepIdx = f.indexOf(`:~:${FRAGMENT_MARKER}`);
  if (sepIdx !== -1) {
    return f.slice(sepIdx + 3 + FRAGMENT_MARKER.length);
  }
  return null;
}

/**
 * Decode a URL fragment string (from location.hash) into SelectionItem[].
 * Returns null if the fragment is not an extension fragment or cannot be decoded.
 */
export function decodeFromFragment(fragment: string): SelectionItem[] | null {
  const b64 = parseExtensionFragment(fragment);
  if (b64 === null) return null;
  if (b64.length === 0) return null;
  // Reject an oversized fragment by string length before decodeBase64Url
  // allocates a byte buffer proportional to it (location.hash is untrusted).
  if (b64.length > MAX_FRAGMENT_B64_CHARS) return null;
  try {
    const bytes = decodeBase64Url(b64);
    return decode(bytes);
  } catch {
    return null;
  }
}
