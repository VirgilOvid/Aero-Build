// Files that leave the app. A WebView can't download, so the page hands a file
// to FilesPlugin.java in pieces, and the rider shares it or picks a folder.
import {
  checkBackup,
  createBackup,
  restoreBackup,
  type Contents,
  type Options,
} from "./backup.ts";
import type { Store } from "./store.ts";

/** FilesPlugin.java. Files wait in the app's cache, and old ones are removed. */
export interface Files {
  /** Add base64 data to a file. `first` starts it again. */
  write(options: { name: string; data: string; first: boolean }): Promise<void>;
  share(options: { name: string }): Promise<void>;
  save(options: { name: string }): Promise<{ saved: boolean }>;
}

// Each piece crosses to Android as text. This keeps every one well under 1 MB.
const PIECE = 384 * 1024;

/** The date on the phone's own calendar. */
export function localDay(now = new Date()): string {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function toBase64(data: Uint8Array): string {
  let text = "";
  // More arguments than this can overflow the stack.
  for (let i = 0; i < data.length; i += 32768)
    text += String.fromCharCode(...data.subarray(i, i + 32768));
  return btoa(text);
}

/** Waits for each piece to reach the disk, so a long file never piles up in memory. */
export async function writeFile(
  files: Files,
  name: string,
  source: string | Uint8Array<ArrayBuffer> | ReadableStream<Uint8Array>,
) {
  const stream =
    source instanceof ReadableStream
      ? source
      : (new Blob([source]).stream() as ReadableStream<Uint8Array>);
  const reader = stream.getReader();
  const piece = new Uint8Array(PIECE);
  let used = 0;
  let first = true;
  const flush = async () => {
    await files.write({ name, data: toBase64(piece.subarray(0, used)), first });
    first = false;
    used = 0;
  };
  try {
    for (let part = await reader.read(); !part.done; part = await reader.read())
      for (let at = 0; at < part.value.length; ) {
        const next = part.value.subarray(at, at + PIECE - used);
        piece.set(next, used);
        used += next.length;
        at += next.length;
        if (used === PIECE) await flush();
      }
    if (used || first) await flush();
  } catch (e) {
    reader.cancel(e).catch(() => {});
    throw e;
  }
}

/** The part of window.aero that Files.jsx uses. */
export function fileBridge(files: Files | null, store: Store) {
  const plugin = () => {
    if (!files) throw new Error("Files need the Android app");
    return files;
  };
  return {
    exportFile: async (name: string, data: string | Uint8Array<ArrayBuffer>) =>
      writeFile(plugin(), name, data),
    shareFile: async (name: string) => plugin().share({ name }),
    saveFile: async (name: string) => plugin().save({ name }),
    async backup(options: Options) {
      const name = `Aero-backup-${localDay()}.gz`;
      await writeFile(plugin(), name, createBackup(store, localStorage, options));
      options.signal?.throwIfAborted(); // Cancelled during the last piece.
      return name;
    },
    checkBackup: (file: Blob, signal: AbortSignal) => checkBackup(store, file, signal),
    restoreBackup: (file: Blob, found: Contents, options: Options & { settings: boolean }) =>
      restoreBackup(store, localStorage, file, found, options),
  };
}
