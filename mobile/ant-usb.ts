// The phone's USB port through AntUsbPlugin.java.
import type { Plugin } from "@capacitor/core";
import type { AntPort } from "./ant.ts";
import { Refusal } from "./trainer.ts";

/** AntUsbPlugin.java. Bytes cross the bridge as Base64. */
export interface AntUsb extends Plugin {
  find(): Promise<{ stick?: string; allowed?: boolean }>;
  open(options: { ask: boolean }): Promise<void>;
  write(options: { data: string }): Promise<void>;
  close(): Promise<void>;
}

/** The plugin writes its messages for the rider. */
const refuse = (e: Error) => {
  throw new Refusal(e.message);
};

export function usbPort(usb: AntUsb): AntPort {
  let receive = (_: Uint8Array) => {};
  let lost = () => {};
  void usb.addListener("data", ({ data }: { data: string }) =>
    receive(Uint8Array.from(atob(data), (c) => c.charCodeAt(0))),
  );
  void usb.addListener("lost", () => lost());
  return {
    async find() {
      const { stick, allowed = false } = await usb.find();
      return stick ? { id: stick, allowed } : null;
    },
    open(ask, onBytes, onLost) {
      receive = onBytes;
      lost = onLost;
      return usb.open({ ask }).catch(refuse);
    },
    write: (bytes) =>
      usb.write({ data: btoa(String.fromCharCode(...bytes)) }).catch(refuse),
    close: () => usb.close(),
    watch: (changed) => void usb.addListener("change", changed),
  };
}
