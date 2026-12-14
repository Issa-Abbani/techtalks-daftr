/*
 * A tiny script that has to run before the page is drawn, otherwise visitors
 * would see a flash of the wrong thing. It does five jobs:
 *
 * 1. Adds the `js` class to <html>. The scroll animations only hide content when
 *    this class is there, so people without JavaScript still see everything.
 *
 * 2. Picks light or dark mode. A choice saved by the theme toggle wins; otherwise
 *    it follows the device setting. Adding the `dark` class switches the colours
 *    (see the `.dark` block in globals.css).
 *
 * 3. Keeps barcode scans made while the page is still loading (lib/early-entries.ts):
 *    a form marked data-js-only never submits by itself, and an Enter in a box marked
 *    data-keeps-early-entries saves the box's text for the page and empties the box.
 *    It listens on the whole document, so it works for forms that arrive later too.
 *
 * 4. Leaves out the dashboard's first-run checklist for someone who hid it.
 *
 * 5. Keeps the last click on a button or tick box of a page that shows but hasn't started yet,
 *    and makes it again once it has. It listens last (on window, on the way up), when React has
 *    had its chance to answer. Links don't need this: the browser follows them by itself.
 *
 * localStorage can throw in some private-browsing modes, hence the try/catch.
 *
 * A plain string in its own file, so both the root layout (components/boot-script.tsx) and
 * the 404 page (app/global-not-found.tsx) can put it in their HTML.
 */
import { EARLY_ENTRIES_KEY } from "@/lib/early-entries";
import { CHECKLIST_HIDDEN_CLASS, keyOf } from "@/lib/on-device";

export const BOOT_SCRIPT = `
(function () {
  var html = document.documentElement;
  if (html.classList.contains("js")) return; // the page can hold this script twice (once prerendered, once streamed)
  html.classList.add("js");

  try {
    var savedTheme = localStorage.getItem("theme");
    var prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    var useDark = savedTheme ? savedTheme === "dark" : prefersDark;
    html.classList.toggle("dark", useDark);
    if (localStorage.getItem("${keyOf("hidden:checklist")}")) html.classList.add("${CHECKLIST_HIDDEN_CLASS}");
  } catch (error) {
    // No access to storage: stay on the default (light) theme, with nothing hidden.
  }

  document.addEventListener(
    "submit",
    function (event) {
      var form = event.target;
      if (!(form instanceof HTMLFormElement) || !form.hasAttribute("data-js-only")) return;
      event.preventDefault();
      var box = document.activeElement;
      if (box instanceof HTMLInputElement && box.form === form && box.hasAttribute("data-keeps-early-entries") && box.value.trim()) {
        (window.${EARLY_ENTRIES_KEY} = window.${EARLY_ENTRIES_KEY} || []).push({ name: box.name, value: box.value });
        box.value = "";
      }
    },
    true
  );

  var early = null;
  window.addEventListener("click", function (event) {
    var target = event.target instanceof Element && event.target.closest('button[type="button"], input[type="checkbox"]');
    if (!target || started(target)) return;
    event.preventDefault(); // a tick box is ticked when the click is made again
    early = target;
    var giveUpAt = Date.now() + 15000;
    (function again() {
      if (early !== target || !target.isConnected || Date.now() > giveUpAt) return;
      if (!started(target)) return requestAnimationFrame(again);
      early = null;
      target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); // menus open on the press
      target.click();
    })();
  });

  // React marks every element it runs with a property of this name.
  function started(element) {
    return Object.keys(element).some(function (key) { return key.indexOf("__reactProps") === 0; });
  }
})();
`;
