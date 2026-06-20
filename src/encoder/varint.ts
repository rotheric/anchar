/**
 * Unsigned varint (LEB128) encode/decode.
 * Encodes unsigned integers as 1-5 bytes: 7 bits per byte, MSB=1 if more bytes follow.
 * Max value: 2^28-1 (safe for any realistic string length in this prototype).
 */

/** Encode a non-negative integer as a varint into a byte array. */
export function encodeVarint(value: number, out: number[]): void {
  if (value < 0 || !Number.isInteger(value))
    throw new Error("varint value must be non-negative integer");
  do {
    let byte = value & 0x7f;
    value >>>= 7;
    if (value !== 0) byte |= 0x80;
    out.push(byte);
  } while (value !== 0);
}

/** Decode a varint from bytes starting at offset. Returns [value, newOffset]. */
export function decodeVarint(bytes: Uint8Array, offset: number): [number, number] {
  let result = 0;
  let shift = 0;
  while (offset < bytes.length) {
    const byte = bytes[offset++];
    result |= (byte & 0x7f) << shift;
    shift += 7;
    if ((byte & 0x80) === 0) return [result, offset];
    if (shift >= 35) throw new Error("varint overflow");
  }
  throw new Error("varint: unexpected end of bytes");
}
