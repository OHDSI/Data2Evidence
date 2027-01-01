/*
 * Atlas3 idle guard (injected into index.html). Atlas3 refreshes its own token, so
 * the portal's idle timeout never fires while a user sits in Atlas. Shares the
 * portal's activity key so activity in either app counts for both, warns before
 * the timeout, then logs out through the portal.
 *
 * Once the server refuses the refresh token, asks the user to sign in again in place
 * of Atlas3's expiry dialog, whose extend cannot work and whose logout keeps the D2E
 * session.
 */
(function () {
  "use strict";

  var LAST_ACTIVITY_KEY = "d2e.session.lastActivity";
  var REFRESH_TOKEN_KEY = "atlas_refresh_token";
  var LOGOUT_URL = "/d2e/portal/logout";
  var HOME_URL = "/d2e/portal";
  var LOGOUT_HINT_KEY = "d2e.logout.idTokenHint";
  var EVENTS = ["mousedown", "mousemove", "keydown", "scroll", "touchstart", "wheel"];
  var THROTTLE_MS = 5000;
  var MAX_WARNING_MS = 2 * 60 * 1000;
  var CONFIG_RETRY_MS = 30 * 1000;

  var forcedLogout = false;
  // Registered before Atlas3's own unsaved-changes prompts (e.g. Cohort Builder), which would hold the idle logout.
  window.addEventListener("beforeunload", function (e) {
    if (forcedLogout) e.stopImmediatePropagation();
  });

  // A portal tab timing out at the same moment clears localStorage before this tab's logout reads it.
  function keepLogoutHint() {
    try {
      var hint = localStorage.getItem("atlas_id_token");
      if (hint) sessionStorage.setItem(LOGOUT_HINT_KEY, hint);
    } catch (e) { /* ignore */ }
  }

  // Mirrors the portal's ui-react Dialog (size "s") so both apps show the same warning.
  var FONT = "'IBM Plex Sans Variable', 'IBM Plex Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  var BUTTON = "flex:1;height:36px;padding:0 16px;border-radius:8px;font:500 14px/normal " + FONT + ";cursor:pointer;";
  var PRIMARY = BUTTON + "border:0;background:#000080;color:#FAF8F8;box-shadow:0 3px 1px -2px rgba(0,0,0,.2),0 2px 2px 0 rgba(0,0,0,.14),0 1px 5px 0 rgba(0,0,0,.12)";
  var SECONDARY = BUTTON + "border:1px solid rgba(0,0,128,.5);background:transparent;color:#000080";
  var CLOSE = '<button type="button" data-close aria-label="Close" style="display:flex;align-items:center;justify-content:center;width:34px;height:34px;padding:5px;border:0;border-radius:50%;background:transparent;color:#000080;cursor:pointer">' +
    '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg></button>';

  function renderDialog(id, title, message, close, buttons) {
    var overlay = document.createElement("div");
    overlay.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:32px;background:rgba(0,0,0,.4)";
    overlay.innerHTML =
      '<div role="dialog" aria-modal="true" aria-labelledby="' + id + '-title" aria-describedby="' + id + '-message" style="display:flex;flex-direction:column;width:100%;max-width:540px;border-radius:16px;background:#fff;font-family:' + FONT + ';box-shadow:0 8px 10px -5px rgba(0,0,0,.2),0 16px 24px 2px rgba(0,0,0,.14),0 6px 30px 5px rgba(0,0,0,.12)">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:16px;padding:24px 24px 12px">' +
      '<h2 id="' + id + '-title" style="margin:0;font-size:18px;font-weight:600;line-height:1.2;color:#000080">' + title + "</h2>" + (close ? CLOSE : "") + "</div>" +
      '<div id="' + id + '-message" style="padding:24px;font-size:16px;line-height:1.5;color:#000">' + message + "</div>" +
      '<div style="display:flex;align-items:center;justify-content:flex-end;gap:16px;padding:16px 24px;border-top:1px solid #DEDCDA">' + buttons + "</div></div>";
    return overlay;
  }

  var ENDED_KEY = "d2e.session.ended";
  var ended = null;
  var hideIdleWarning = function () {};

  function sessionEnded() {
    if (ended) return;
    if (!document.body) return document.addEventListener("DOMContentLoaded", sessionEnded);
    hideIdleWarning();
    // Atlas3 opens its own expiry dialog a few minutes later, in its Vuetify overlay layer.
    var style = document.createElement("style");
    style.textContent = ".v-overlay-container { display: none !important; }";
    document.head.appendChild(style);
    ended = renderDialog("d2e-ended", "Your session has expired", "For your security, please sign in again.", false,
      '<button type="button" data-sign-in style="' + PRIMARY + '">Sign in again</button>');
    var signIn = ended.querySelector("[data-sign-in]");
    signIn.addEventListener("click", function () {
      // Signed in again in another tab: the logout would end that new session too.
      if (localStorage.getItem(REFRESH_TOKEN_KEY)) return location.reload();
      keepLogoutHint();
      location.assign(LOGOUT_URL);
    });
    // Nothing to return to: the session cannot be renewed.
    ended.addEventListener("keydown", function (e) {
      if (e.key === "Escape" || e.key === "Tab") e.preventDefault();
    });
    document.addEventListener("focusin", function (e) {
      if (!ended.contains(e.target)) signIn.focus();
    });
    document.body.appendChild(ended);
    signIn.focus();
  }

  window.addEventListener("d2e:session-ended", sessionEnded);
  window.addEventListener("storage", function (e) {
    if (e.key === ENDED_KEY && e.newValue) sessionEnded();
    // The ended session's refresh token was removed, so a new one means a sign-in elsewhere.
    else if (ended && e.key === REFRESH_TOKEN_KEY && e.newValue) location.reload();
  });

  function readLast() {
    try {
      var v = Number(localStorage.getItem(LAST_ACTIVITY_KEY));
      return isFinite(v) && v > 0 ? v : 0;
    } catch (e) {
      return 0;
    }
  }

  function writeLast(at) {
    try {
      localStorage.setItem(LAST_ACTIVITY_KEY, String(at));
    } catch (e) {
      return;
    }
  }

  function eachWindow(win, fn) {
    try {
      fn(win);
      for (var i = 0; i < win.frames.length; i++) eachWindow(win.frames[i], fn);
    } catch (e) {
      return;
    }
  }

  function start(idleMs) {
    var warningMs = Math.min(MAX_WARNING_MS, idleMs / 2);
    var last = Date.now();
    var dialog = null;
    var countdown = null;
    var stay = null;
    var restoreFocus = null;
    var expired = false;

    function expire() {
      if (expired) return;
      expired = true;
      forcedLogout = true;
      var loggedOutElsewhere = false;
      // An unsaved-changes prompt can hold the navigation; without the refresh token the session cannot be renewed meanwhile.
      try {
        // Another tab's logout clears localStorage; ending the session again without the id token asks to confirm.
        loggedOutElsewhere = !localStorage.getItem("bearerToken") && !localStorage.getItem("atlas_id_token");
        localStorage.removeItem(REFRESH_TOKEN_KEY);
        // The next user in this tab must not inherit the disclaimer acceptance.
        sessionStorage.clear();
        keepLogoutHint();
      } catch (e) { /* ignore */ }
      eachWindow(window, function (w) {
        var registry = w.__d2eUnsavedChangesRegistry;
        if (registry && registry.clearAll) registry.clearAll();
      });
      location.assign(loggedOutElsewhere ? HOME_URL : LOGOUT_URL);
    }

    function record() {
      var now = Date.now();
      // A tab that slept past the deadline must log out, not let its first input revive the session.
      if (now - Math.max(last, readLast()) >= idleMs) return expire();
      last = now;
      writeLast(last);
      hide();
    }

    function hide() {
      if (!dialog) return;
      dialog.remove();
      dialog = null;
      if (restoreFocus && restoreFocus.focus && document.contains(restoreFocus)) restoreFocus.focus();
      restoreFocus = null;
    }
    hideIdleWarning = hide;

    function trapFocus(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        record();
        return;
      }
      if (e.key !== "Tab") return;
      var buttons = dialog.querySelectorAll("button");
      var first = buttons[0];
      var lastButton = buttons[buttons.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        lastButton.focus();
      } else if (!e.shiftKey && document.activeElement === lastButton) {
        e.preventDefault();
        first.focus();
      }
    }

    function show() {
      if (dialog || ended) return;
      restoreFocus = document.activeElement;
      dialog = renderDialog("d2e-idle", "Your session is about to expire",
        "You have been inactive for a while. For your security, you will be logged out in <span data-countdown></span>.", true,
        '<button type="button" data-logout style="' + SECONDARY + '">Log out</button>' +
        '<button type="button" data-stay style="' + PRIMARY + '">Stay logged in</button>');
      countdown = dialog.querySelector("[data-countdown]");
      stay = dialog.querySelector("[data-stay]");
      dialog.querySelector("[data-logout]").addEventListener("click", function () {
        keepLogoutHint();
        location.assign(LOGOUT_URL);
      });
      stay.addEventListener("click", record);
      dialog.querySelector("[data-close]").addEventListener("click", record);
      dialog.addEventListener("keydown", trapFocus);
      document.body.appendChild(dialog);
      stay.focus();
    }

    document.addEventListener("focusin", function (e) {
      if (dialog && !dialog.contains(e.target)) stay.focus();
    });

    function tick() {
      last = Math.max(last, readLast());
      var remaining = last + idleMs - Date.now();
      if (remaining <= 0) return expire();
      if (remaining > warningMs) return hide();
      show();
      if (!dialog) return;
      var s = Math.ceil(remaining / 1000);
      countdown.textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
    }

    // Patient Analytics runs in a same-origin iframe whose input never reaches this window.
    var seen = new WeakSet();

    function listen(win) {
      var doc = win.document;
      if (seen.has(doc)) return;
      seen.add(doc);
      var pointer = "";
      EVENTS.forEach(function (name) {
        win.addEventListener(name, function (e) {
          if (name === "mousemove") {
            // Chrome fires mousemove when the layout changes under a resting cursor.
            var at = e.clientX + "," + e.clientY;
            var moved = pointer !== "" && at !== pointer;
            pointer = at;
            if (!moved) return;
          }
          if (dialog || Date.now() - last < THROTTLE_MS) return;
          record();
        }, { capture: true, passive: true });
      });
      Array.prototype.forEach.call(doc.querySelectorAll("iframe"), hookFrame);
      new MutationObserver(function (mutations) {
        mutations.forEach(function (m) {
          Array.prototype.forEach.call(m.addedNodes, function (n) {
            if (n.nodeType !== 1) return;
            if (n.tagName === "IFRAME") hookFrame(n);
            else Array.prototype.forEach.call(n.querySelectorAll("iframe"), hookFrame);
          });
        });
      }).observe(doc.documentElement, { childList: true, subtree: true });
    }

    function hookFrame(frame) {
      var attach = function () {
        try {
          if (frame.contentWindow && frame.contentWindow.document.documentElement) listen(frame.contentWindow);
        } catch (e) { /* cross-origin */ }
      };
      frame.addEventListener("load", attach);
      attach();
    }

    listen(window);
    // A page load is not user activity, so an overdue clock logs out rather than restarting.
    var shared = readLast();
    if (!shared) record();
    else if (Date.now() - shared >= idleMs) expire();
    else last = shared;
    setInterval(tick, 1000);
  }

  function configure(text) {
    // Signed out (the public data source catalogue): no session to time out. Logging
    // out would land on the portal, which sends the visitor straight back here.
    if (!localStorage.getItem("bearerToken")) return;
    var m = /"REACT_APP_SESSION_IDLE_TIMEOUT_MINUTES":"([^"]*)"/.exec(text);
    var minutes = m ? Number(m[1]) : NaN;
    if (!(isFinite(minutes) && minutes > 0)) return;
    var go = function () { start(minutes * 60 * 1000); };
    if (document.body) go();
    else document.addEventListener("DOMContentLoaded", go);
  }

  // Only a successfully read config may leave the guard off.
  function load() {
    fetch("/d2e/portal/env.js", { credentials: "same-origin" })
      .then(function (r) { return r.ok ? r.text() : Promise.reject(r.status); })
      .then(configure, function () { setTimeout(load, CONFIG_RETRY_MS); });
  }

  load();
})();
