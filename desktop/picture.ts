// Pictures that the page hands over to be saved or copied.

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const MOST = 20 * 1024 * 1024;

/** The bytes, if they are a PNG of a sensible size. */
export function checkPicture(png: unknown): Buffer {
  if (!(png instanceof Uint8Array) || png.length > MOST || PNG.some((byte, i) => png[i] !== byte))
    throw Error("Not a picture");
  return Buffer.from(png.buffer, png.byteOffset, png.byteLength);
}
