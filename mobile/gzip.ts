// JSON as gzip, for the computer (sync.ts) and the account (account.ts).
async function through(data: BufferSource, change: CompressionStream | DecompressionStream) {
  const stream = new Blob([data]).stream().pipeThrough(change as unknown as TransformStream);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
/** gzip in Base64, which is how native code takes and gives bytes. */
export async function pack(value: unknown) {
  const bytes = await through(new TextEncoder().encode(JSON.stringify(value)), new CompressionStream("gzip"));
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
export async function unpack(body: string) {
  const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return JSON.parse(
    new TextDecoder().decode(await through(bytes, new DecompressionStream("gzip"))),
  );
}
