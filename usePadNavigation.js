// Menus with a game controller. Up and down move, A presses, B goes back, and left and right
// change a value. What a page says about itself:
//   data-pad-page     a page of the menu, for LB and RB
//   data-pad-content  what a page or a part of it shows
//   data-pad-first    where a page starts
//   data-pad-grid     cards or days, where up and down go to the next row
//   data-pad-opens    a list whose choice shows beside it, in the element with this selector
//   data-pad-root     an open menu, which keeps the controls until it closes
import { flushSync } from "react-dom";
import { useEffect, useLayoutEffect, useRef } from "react";

const visible = (el) =>
  el.getClientRects().length &&
  getComputedStyle(el).visibility === "visible" &&
  !el.closest("[inert]") &&
  // Not in a closed <details>. Older Android versions can't tell.
  (el.checkVisibility?.() ?? true);

function controls(root) {
  return [
    ...root.querySelectorAll(
      "button:enabled, select:enabled, input:enabled:not([type=hidden]), summary",
    ),
  ].filter(visible);
}
const nameOf = (el) => (el.getAttribute("aria-label") || el.innerText || "").split("\n")[0].trim();
const OUT = ["Close", "Back", "Cancel"];
/** Where to start: what is chosen in a question, or the first control that isn't the way out. */
const first = (list) =>
  list.find((el) => el.matches("[data-pad-first], [aria-modal] [data-pad-grid] > [aria-pressed=true]")) ||
  list.find((el) => !OUT.includes(nameOf(el))) ||
  list[0];
/** The first control in or after an element. */
const following = (el, list) =>
  list.find((other) => el.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING);

const modals = () => [...document.querySelectorAll("[aria-modal=true]")];
/** The question on top. The ones below it are inert (Desk.jsx). */
const modal = () => modals().findLast((el) => !el.closest("[inert]"));
const panels = () => [...document.querySelectorAll("[data-pad-content]")];
/** The list that this is the choice of. */
const listOf = (el) =>
  [...document.querySelectorAll("[data-pad-opens]")].find((list) =>
    document.querySelector(list.dataset.padOpens)?.contains(el),
  );
const chosen = (list) => list.querySelector("[aria-pressed=true], [aria-current=true]");

/** The control above or below in a grid. Past its end, the one after it. */
function inGrid(list, el, step) {
  const grid = el.closest("[data-pad-grid]");
  if (!grid) return null;
  const box = el.getBoundingClientRect();
  const middle = (at) => at.left + at.width / 2;
  const away = (at) => [Math.round(step * (at.top - box.top)), Math.abs(middle(at) - middle(box))];
  const inside = list.filter((other) => grid.contains(other));
  const [next] = inside
    .map((other) => [other, ...away(other.getBoundingClientRect())])
    .filter(([, down]) => down > box.height / 2)
    .sort((a, b) => a[1] - b[1] || a[2] - b[2]);
  return next?.[0] ?? list[list.indexOf(step > 0 ? inside.at(-1) : inside[0]) + step];
}

/** Moves the page instead of the focus while the next control is far out of sight, or when
 * there is none. So what has no buttons can be read too. */
function scrolled(el, next, step) {
  let box = el.parentElement;
  while (box && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY)))
    box = box.parentElement;
  const page = !box || box === document.body || box === document.documentElement;
  if (page) box = document.scrollingElement;
  const top = page ? 0 : box.getBoundingClientRect().top;
  const high = box.clientHeight;
  const room = step > 0 ? box.scrollHeight - high - box.scrollTop : box.scrollTop;
  if (room < 2) return false;
  if (next) {
    const at = next.getBoundingClientRect();
    if ((step > 0 ? at.bottom - top - high : top - at.top) < high * 0.6) return false;
  }
  box.scrollBy({ top: step * high * 0.6 });
  return true;
}

/** React only hears of a value that is set like this. */
function setValue(el, value) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, value);
}
const NUMBERS = "input[type=number], input[type=range], input[type=date], input[data-step]";

/** `fast` is for a button that is held. */
function adjust(el, direction, fast) {
  if (el instanceof HTMLSelectElement) {
    const options = [...el.options].filter(
      (option) => !option.matches(":disabled"),
    );
    if (!options.length) return;
    const i = options.indexOf(el.selectedOptions[0]);
    el.selectedIndex =
      options[(i + direction + options.length) % options.length].index;
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }
  const times = !fast || el.type === "range" ? 1 : el.type === "date" ? 7 : 5;
  if (el.dataset.step) {
    // Field in Menu.jsx is a text to the browser.
    const { min, max, step, usual } = el.dataset;
    const now = el.value.trim() ? Number(el.value.replace(",", ".")) : NaN;
    const next = Number.isFinite(now) ? now + direction * times * step : +usual;
    setValue(el, String(+Math.min(max, Math.max(min, next)).toFixed(1)));
  } else if (direction > 0) el.stepUp(times);
  // Native stepping respects min, max and fractional steps. Sensor fields
  // commit on blur, just as they do when the rider uses the keyboard.
  else el.stepDown(times);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

export function usePadNavigation(enabled, { dialog, onBack }) {
  const last = useRef(null);
  const back = useRef(onBack);
  back.current = onBack;

  // A route update briefly disables the active select. Restore its position
  // once the service responds, unless the user has moved on.
  useLayoutEffect(() => {
    const el = last.current;
    if (
      enabled &&
      el?.isConnected &&
      el.matches(":enabled") &&
      document.activeElement === document.body &&
      visible(el)
    )
      el.focus();
  });

  useEffect(() => {
    if (!enabled || !window.aero) return;
    // The names of the buttons that led here and are gone. Their way back ends on them.
    let trail = [];
    let late;
    function reset() {
      clearTimeout(late);
      last.current = null;
      delete document.body.dataset.pad;
    }
    function focus(el) {
      if (!el) return;
      document.body.dataset.pad = "";
      last.current = el;
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    const place = () => modal() || dialog?.current || document;
    const content = () => (dialog?.current || document).querySelector("[data-pad-content]");

    /** Where the focus goes on after a press, from what there was before it. */
    function goOn({ el, name, modals: asked, panels: shown, near, list }) {
      const open = modal();
      const now = document.activeElement;
      const all = controls(place());
      if (open && !asked.includes(open)) return focus(first(all));
      const menu = document.querySelector("[data-pad-root]");
      if (menu && !menu.contains(now) && now === el) return focus(first(controls(menu)));
      if (all.includes(now)) return focus(now);
      const panel = panels().findLast((one) => !shown.includes(one));
      const from = all.find((one) => nameOf(one) === trail.at(-1));
      if (from) trail.pop();
      else if (el && !el.isConnected && !asked.length) trail.push(name);
      // A new step has the focus as a whole.
      const step = now !== document.body && following(now, all);
      if (step) return focus(step);
      focus(
        (panel && first(controls(panel))) ||
          from ||
          (list?.isConnected && chosen(list)) ||
          near.find((one) => all.includes(one)) ||
          (content() && first(controls(content()))),
      );
    }
    function press(el, run) {
      const all = controls(place());
      const i = all.indexOf(el);
      const before = {
        el: i < 0 ? null : el,
        name: nameOf(el),
        modals: modals(),
        panels: panels(),
        list: listOf(el),
        near: i < 0 ? [] : [...all.slice(i + 1), ...all.slice(0, i).reverse()].filter((one) => !one.dataset.padPage),
      };
      flushSync(run);
      goOn(before);
      // An answer can change the page a moment later.
      clearTimeout(late);
      late = setTimeout(() => {
        if (document.activeElement === document.body) goOn({ ...before, el: null });
      }, 80);
    }
    function enter(page) {
      if (!page) return;
      focus(page);
      const asked = modals();
      // Commit the new page before locating its controls, even on a throttled display.
      flushSync(() => page.click());
      const open = modal();
      if (open && !asked.includes(open)) return focus(first(controls(open)));
      trail = [];
      if (content()) focus(first(controls(content())));
    }
    /** From a list to what its choice shows. */
    function choose(el, list) {
      focus(el);
      flushSync(() => el.click());
      focus(first(controls(document.querySelector(list.dataset.padOpens) || el)));
    }
    /** `again` counts while a direction is held. */
    const off = window.aero.listen(({ type, key, quick, again = 0 }) => {
      if (type !== "navigate" || quick !== !!dialog) return;
      const page = place();
      const root = page.querySelector("[data-pad-root]") || page;
      const list = controls(root);
      const pages = list.filter((el) => el.hasAttribute("data-pad-page"));
      const active = pages.find((el) => el.hasAttribute("aria-current"));
      const el = document.activeElement;
      const i = list.indexOf(el);
      if (key === "b" || key === "back") {
        const from = root === page && listOf(el);
        if (from && chosen(from)) return focus(chosen(from));
        let went = false;
        if (back.current)
          press(el, () => {
            el.blur();
            // false: nothing was open.
            went = back.current() !== false;
          });
        if (went) return;
        if (key === "back" && pages.length) {
          enter(pages.find((p) => p.dataset.padPage === "settings"));
        } else focus(active || first(list));
        return;
      }
      if ((key === "lb" || key === "rb") && pages.length) {
        const next = pages.indexOf(active) + (key === "lb" ? -1 : 1);
        enter(pages[(next + pages.length) % pages.length]);
        return;
      }
      if (!["up", "down", "left", "right", "a"].includes(key)) return;
      if (i === -1) {
        const start = content() && page === document ? controls(content()) : list;
        focus((el !== document.body && !page.matches?.("[aria-modal]") && following(el, list)) || first(start) || active);
        return;
      }
      if (
        pages.includes(el) &&
        (key === "a" || key === (quick ? "down" : "right"))
      ) {
        enter(el);
        return;
      }
      const step = key === "left" || key === "up" ? -1 : 1;
      const horizontal = key === "left" || key === "right";
      const opens = el.closest("[data-pad-opens]");
      if (((horizontal || key === "a") && el.matches("select")) || (horizontal && el.matches(NUMBERS))) {
        focus(el);
        adjust(el, step, again > 10);
      } else if (opens && (key === "a" || (key === "right" && !opens.matches("[data-pad-grid]")))) {
        choose(el, opens);
      } else if (key === "a") {
        // Nothing to press in a field.
        if (!el.matches("button, summary, input[type=checkbox]")) return;
        focus(el);
        press(el, () => el.click());
      } else {
        let next = (!horizontal && inGrid(list, el, step)) || list[i + step];
        if (!horizontal && !pages.includes(el) && scrolled(el, next, step)) return;
        if (!next && again) return; // Held, it stops at the end.
        next ??= list.at(step > 0 ? 0 : -1);
        const grid = next.closest("[data-pad-grid]");
        focus((grid && !grid.contains(el) && !horizontal && chosen(grid)) || next);
      }
    });
    window.addEventListener("pointerdown", reset, true);
    window.addEventListener("keydown", reset, true);
    return () => {
      off();
      reset();
      window.removeEventListener("pointerdown", reset, true);
      window.removeEventListener("keydown", reset, true);
    };
  }, [enabled, dialog]);
}
