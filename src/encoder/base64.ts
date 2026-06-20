/**
 * URL-safe base64 encoding/decoding without padding (RFC 4648 §5).
 * Uses alphabet: A-Z a-z 0-9 - _
 * No '=' padding characters are appended or expected on decode.
 */

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** Encode a Uint8Array to URL-safe base64 without padding. */
export function encodeBase64Url(bytes: Uint8Array): string {
  let result = "";
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const b2 = i + 2 < len ? bytes[i + 2] : 0;
    result += B64_CHARS[b0 >> 2];
    result += B64_CHARS[((b0 & 3) << 4) | (b1 >> 4)];
    if (i + 1 < len) result += B64_CHARS[((b1 & 0xf) << 2) | (b2 >> 6)];
    if (i + 2 < len) result += B64_CHARS[b2 & 0x3f];
  }
  return result;
}

const DECODE_TABLE: Record<string, number> = {};
for (let i = 0; i < B64_CHARS.length; i++) DECODE_TABLE[B64_CHARS[i]] = i;

/**
 * Decode a URL-safe base64 string (no padding) to Uint8Array.
 *
 * Rejects three classes of malformed input so that downstream decoders do not
 * get a silently-truncated byte array to work with (Codex F14):
 *  1. any character outside the URL-safe alphabet
 *  2. an impossible length — `len % 4 === 1` can never be produced by a valid
 *     URL-safe-base64 encoder
 *  3. non-canonical trailing bits — when `len % 4 === 2` the final sextet's
 *     low 4 bits must be zero; when `len % 4 === 3` the final sextet's low 2
 *     bits must be zero. Otherwise two distinct inputs encode to the same
 *     bytes and the encoding is non-round-trippable.
 */
export function decodeBase64Url(str: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(str)) {
    throw new Error("invalid base64url characters");
  }
  const len = str.length;
  const rem = len % 4;
  if (rem === 1) {
    throw new Error(`invalid base64url length: ${len} (len % 4 === 1 is impossible)`);
  }
  if (rem === 2) {
    const last = DECODE_TABLE[str[len - 1]];
    if ((last & 0xf) !== 0) {
      throw new Error("non-canonical base64url: trailing bits must be zero");
    }
  } else if (rem === 3) {
    const last = DECODE_TABLE[str[len - 1]];
    if ((last & 0x3) !== 0) {
      throw new Error("non-canonical base64url: trailing bits must be zero");
    }
  }

  const outputLen = Math.floor((len * 6) / 8);
  const out = new Uint8Array(outputLen);
  let outIdx = 0;
  for (let i = 0; i < len; i += 4) {
    const c0 = DECODE_TABLE[str[i]];
    const c1 = i + 1 < len ? DECODE_TABLE[str[i + 1]] : 0;
    const c2 = i + 2 < len ? DECODE_TABLE[str[i + 2]] : 0;
    const c3 = i + 3 < len ? DECODE_TABLE[str[i + 3]] : 0;
    if (outIdx < outputLen) out[outIdx++] = (c0 << 2) | (c1 >> 4);
    if (outIdx < outputLen) out[outIdx++] = ((c1 & 0xf) << 4) | (c2 >> 2);
    if (outIdx < outputLen) out[outIdx++] = ((c2 & 3) << 6) | c3;
  }
  return out;
}
