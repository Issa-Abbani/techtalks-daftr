/*
 * A tiny script that has to run before the page is drawn, otherwise visitors
 * would see a flash of the wrong thing. It does two jobs:
 *
 * 1. Adds the `js` class to <html>. The scroll animations only hide content when
 *    this class is there, so people without JavaScript still see everything.
 *
 * 2. Picks light or dark mode. A choice saved by the theme toggle wins; otherwise
 *    it follows the device setting. Adding the `dark` class switches the colours
 *    (see the `.dark` block in globals.css).
 *
 * localStorage can throw in some private-browsing modes, hence the try/catch.
 *
 * A plain string in its own file, so both the root layout (components/boot-script.tsx) and
 * the 404 page (app/global-not-found.tsx) can put it in their HTML.
 */
export const BOOT_SCRIPT = `
(function () {
  var html = document.documentElement;
  html.classList.add("js");

  try {
    var savedTheme = localStorage.getItem("theme");
    var prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    var useDark = savedTheme ? savedTheme === "dark" : prefersDark;
    html.classList.toggle("dark", useDark);
  } catch (error) {
    // No access to storage: stay on the default (light) theme.
  }
})();
`;
