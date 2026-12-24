/**
 * Encoding of vectors.json, shared by the build (writer) and the browser
 * (reader).
 *
 * All vectors are stored as one base64 string of little-endian Float32
 * values, row after row. This keeps full precision at about 5.3 bytes per
 * value, against 8 to 10 bytes for decimal numbers in JSON. Rounding the
 * decimals would be smaller but lossy, and 8-bit quantization smaller still
 * but lossier; the eval can show whether that loss matters.
 */

export const INDEX_FORMAT = 'float32-base64';

const CHUNK = 0x8000; // bytes per String.fromCharCode call

function assertLittleEndian() {
  if (new Uint8Array(new Uint16Array([1]).buffer)[0] !== 1) throw new Error('Big-endian platforms are not supported');
}

/** @param {Float32Array[]} vectors */
export function encodeVectors(vectors) {
  assertLittleEndian();
  const dim = vectors[0]?.length ?? 0;
  const flat = new Float32Array(vectors.length * dim);
  vectors.forEach((v, i) => {
    if (v.length !== dim) throw new Error(`Vector ${i} has ${v.length} values, expected ${dim}`);
    flat.set(v, i * dim);
  });
  const bytes = new Uint8Array(flat.buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(binary);
}

/**
 * @param {string} base64
 * @param {number} count number of vectors
 * @param {number} dim values per vector
 * @returns {Float32Array} all vectors, row after row
 */
export function decodeVectors(base64, count, dim) {
  assertLittleEndian();
  const binary = atob(base64);
  if (binary.length !== count * dim * 4) {
    throw new Error(`Index holds ${binary.length} bytes, expected ${count * dim * 4} for ${count} x ${dim}`);
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}
