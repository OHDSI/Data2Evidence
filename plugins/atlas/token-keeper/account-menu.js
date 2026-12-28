/*
 * Account page integration with the Atlas3 chrome (injected into index.html).
 *
 * Replaces Atlas3's own "Sign Out" in the user menu. It only drops Atlas's token
 * and leaves the D2E session signed in; the account plugin adds a "Sign out"
 * item that goes through the portal logout instead. Atlas3 renders its item
 * as the only one without a test id, and renders plugin items before its own,
 * so the plugin's item is moved to the end. Atlas's item is
 * hidden only once the plugin's is there, so the menu never loses sign-out.
 *
 * Hides Atlas's top links on the account page, which users without Atlas access
 * may also open. Done here rather than in the plugin, which mounts after Atlas
 * has drawn the links and would show them for a moment.
 */
(function () {
  "use strict";
  var apiKeys = '[data-testid="account-menu-api-keys"]';
  var signOut = '[data-testid="account-menu-plugin:account:sign-out"]';
  var menu = ".v-list:has(> " + apiKeys + ")";
  var PAGE_CLASS = "d2e-account-page";
  var style = document.createElement("style");
  style.textContent = [
    ".v-list:has(> " + signOut + ") > .v-list-item:not([data-testid]) { display: none !important; }",
    menu + " { display: flex; flex-direction: column; border-radius: 8px !important; }",
    menu + " > .v-list-item { padding: 8px 24px 8px 16px !important; color: var(--d2e-color-primary, #000080); }",
    menu + " .v-list-item-title { font-family: 'IBM Plex Sans Variable', 'IBM Plex Sans', sans-serif; }",
    menu + " .v-list-item__prepend > .v-icon { font-size: 20px; opacity: 1; }",
    menu + " .v-list-item__spacer { width: 12px !important; }",
    menu + " > .v-divider { display: none; }",
    menu + " > " + signOut + ' { order: 1; border-top: 1px solid rgba(0, 0, 0, 0.12) !important; }',
    "." + PAGE_CLASS + " .nav-bar__nav-wrapper { visibility: hidden; }"
  ].join("\n");
  document.head.appendChild(style);

  function markAccountPage() {
    var onAccountPage = /^#\/plugins\/account(\/|$)/.test(location.hash);
    document.documentElement.classList.toggle(PAGE_CLASS, onAccountPage);
  }

  markAccountPage();
  ["hashchange", "popstate", "single-spa:routing-event"].forEach(function (event) {
    window.addEventListener(event, markAccountPage);
  });
})();
