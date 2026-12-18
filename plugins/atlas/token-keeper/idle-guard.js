/*
 * Atlas3 idle guard (injected into index.html). Atlas3 refreshes its own token, so
 * the portal's idle timeout never fires while a user sits in Atlas. Shares the
 * portal's activity key so activity in either app counts for both, warns before
 * the timeout, then logs out through the portal.
 */
(function () {
  "use strict";

  var LAST_ACTIVITY_KEY = "d2e.session.lastActivity";
  var LOGOUT_URL = "/d2e/portal/logout";
  var EVENTS = ["mousedown", "mousemove", "keydown", "scroll", "touchstart", "wheel"];
  var THROTTLE_MS = 5000;
  var MAX_WARNING_MS = 2 * 60 * 1000;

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

  function start(idleMs) {
    var warningMs = Math.min(MAX_WARNING_MS, idleMs / 2);
    var last = Date.now();
    var dialog = null;
    var countdown = null;

    function record() {
      last = Date.now();
      writeLast(last);
      hide();
    }

    function hide() {
      if (dialog) dialog.remove();
      dialog = null;
    }

    function logout() {
      location.assign(LOGOUT_URL);
    }

    // Mirrors the portal's ui-react Dialog (size "s") so both apps show the same warning.
    var FONT = "'IBM Plex Sans Variable', 'IBM Plex Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    var BUTTON = "flex:1;height:36px;padding:0 16px;border-radius:8px;font:500 14px/normal " + FONT + ";cursor:pointer;";

    function show() {
      if (dialog) return;
      dialog = document.createElement("div");
      dialog.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:32px;background:rgba(0,0,0,.4)";
      dialog.innerHTML =
        '<div role="dialog" aria-modal="true" aria-labelledby="d2e-idle-title" style="display:flex;flex-direction:column;width:100%;max-width:540px;border-radius:16px;background:#fff;font-family:' + FONT + ';box-shadow:0 8px 10px -5px rgba(0,0,0,.2),0 16px 24px 2px rgba(0,0,0,.14),0 6px 30px 5px rgba(0,0,0,.12)">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:16px;padding:24px 24px 12px">' +
        '<h2 id="d2e-idle-title" style="margin:0;font-size:18px;font-weight:600;line-height:1.2;color:#000080">Your session is about to expire</h2>' +
        '<button type="button" data-close aria-label="Close" style="display:flex;align-items:center;justify-content:center;width:34px;height:34px;padding:5px;border:0;border-radius:50%;background:transparent;color:#000080;cursor:pointer">' +
        '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg></button></div>' +
        '<div style="padding:24px;font-size:16px;line-height:1.5;color:#000">You have been inactive for a while. For your security, you will be logged out in <span data-countdown></span>.</div>' +
        '<div style="display:flex;align-items:center;justify-content:flex-end;gap:16px;padding:16px 24px;border-top:1px solid #DEDCDA">' +
        '<button type="button" data-logout style="' + BUTTON + 'border:1px solid rgba(0,0,128,.5);background:transparent;color:#000080">Log out</button>' +
        '<button type="button" data-stay style="' + BUTTON + 'border:0;background:#000080;color:#FAF8F8;box-shadow:0 3px 1px -2px rgba(0,0,0,.2),0 2px 2px 0 rgba(0,0,0,.14),0 1px 5px 0 rgba(0,0,0,.12)">Stay logged in</button>' +
        "</div></div>";
      countdown = dialog.querySelector("[data-countdown]");
      dialog.querySelector("[data-logout]").addEventListener("click", logout);
      dialog.querySelector("[data-stay]").addEventListener("click", record);
      dialog.querySelector("[data-close]").addEventListener("click", record);
      document.body.appendChild(dialog);
    }

    function tick() {
      last = Math.max(last, readLast());
      var remaining = last + idleMs - Date.now();
      if (remaining <= 0) return logout();
      if (remaining > warningMs) return hide();
      show();
      var s = Math.ceil(remaining / 1000);
      countdown.textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
    }

    var pointer = "";
    EVENTS.forEach(function (name) {
      window.addEventListener(name, function (e) {
        if (name === "mousemove") {
          // Chrome fires mousemove when the layout changes under a resting cursor.
          var at = e.clientX + "," + e.clientY;
          var moved = pointer !== "" && at !== pointer;
          pointer = at;
          if (!moved) return;
        }
        if (dialog || Date.now() - last < THROTTLE_MS) return;
        record();
      }, { passive: true });
    });
    record();
    setInterval(tick, 1000);
  }

  fetch("/d2e/portal/env.js", { credentials: "same-origin" })
    .then(function (r) { return r.ok ? r.text() : ""; })
    .then(function (text) {
      var m = /"REACT_APP_SESSION_IDLE_TIMEOUT_MINUTES":"([^"]*)"/.exec(text);
      var minutes = m ? Number(m[1]) : NaN;
      if (!(isFinite(minutes) && minutes > 0)) return;
      var go = function () { start(minutes * 60 * 1000); };
      if (document.body) go();
      else document.addEventListener("DOMContentLoaded", go);
    })
    .catch(function () {});
})();
