import test from "node:test";
import assert from "node:assert/strict";
import { resolveDisplays, uniqueSize } from "../shell/shared/displays.js";

const laptop = { id: 2, label: "eDP-1", internal: true };
const tv = { id: 1, label: "HDMI-1", internal: false };
const auto = { workout: "", media: "" };
function outputs(displays, settings = {}) {
  const { workout, media } = resolveDisplays(displays, displays[0], {
    ...auto,
    ...settings,
  });
  return [workout.id, media.id];
}
test("A laptop wins over output order, but an explicit media choice wins over auto", () => {
  assert.deepEqual(outputs([tv, laptop]), [2, 1]);
  assert.deepEqual(outputs([laptop, tv], { media: "2" }), [1, 2]);
  assert.deepEqual(outputs([tv, laptop], { workout: "1" }), [1, 2]);
  assert.deepEqual(outputs([tv, laptop], { workout: "1", media: "1" }), [1, 2]);
});
test("Disconnect, reconnect with a reassigned ID and restore either role", () => {
  const other = { id: 1, label: "DP-1", internal: false };
  const reconnected = { ...tv, id: 4 };
  const settings = {
    workout: "1",
    workoutLabel: "HDMI-1",
    media: "2",
    mediaLabel: "eDP-1",
  };
  assert.deepEqual(outputs([laptop], settings), [2, 2]);
  assert.deepEqual(outputs([other, laptop, reconnected], settings), [4, 2]);
  assert.deepEqual(
    outputs([other, laptop, reconnected], { media: "1", mediaLabel: "HDMI-1" }),
    [2, 4],
  );
  assert.deepEqual(
    outputs([laptop, reconnected, other], { media: "1" }),
    [2, 1],
  );
});
test("Identical display names cannot overwrite an unambiguous saved ID", () => {
  const second = { ...tv, id: 8 };
  const screens = [laptop, tv, second];
  assert.deepEqual(
    outputs(screens, { media: "8", mediaLabel: "HDMI-1" }),
    [2, 8],
  );
  assert.equal(
    resolveDisplays(screens, laptop, {
      ...auto,
      media: "9",
      mediaLabel: "HDMI-1",
    }).video,
    undefined,
  );
});
test("An unnamed X11 screen can regain its role after its ID changes", () => {
  const work = { ...laptop, label: "", size: { width: 1366, height: 768 } };
  const video = { ...tv, label: "", size: { width: 1920, height: 1080 } };
  const newVideo = { ...video, id: 8 };
  const mediaSize = uniqueSize([work, video], video);
  const saved = { ...auto, media: "1", mediaSize };
  assert.equal(resolveDisplays([work, newVideo], work, saved).video, newVideo);
  assert.equal(resolveDisplays([work], work, saved).video, undefined);
  const twin = { ...newVideo, id: 9 };
  assert.equal(uniqueSize([newVideo, twin], newVideo), "");
  assert.equal(
    resolveDisplays([work, newVideo, twin], work, saved).video,
    undefined,
  );
});
