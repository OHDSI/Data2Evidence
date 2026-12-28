// Loaded by login-guard only for an authenticated user with a pending disclaimer.
import "./vendor/markdown-it.min.js";

function audit(response) {
  if (String(window.ENV_DATA?.REACT_APP_LOG_DISCLAIMER).toLowerCase() !== "true") return;
  // Token keeper may have refreshed the session while the dialog was open.
  const token = localStorage.getItem("bearerToken");
  if (!token) return;
  // Like the portal, never block a decision on audit delivery.
  fetch("/d2e/system-portal/audit/log", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ response }),
    keepalive: true
  }).catch(() => {});
}

export async function showDisclaimer(markdown) {
  await import("/d2e/portal/env.js").catch(() => {});
  if (!document.body) {
    await new Promise(resolve => document.addEventListener("DOMContentLoaded", resolve, { once: true }));
  }
  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = new URL("./disclaimer.css", import.meta.url);
  document.head.appendChild(style);

  const dialog = document.createElement("dialog");
  dialog.id = "d2e-disclaimer";
  dialog.setAttribute("aria-labelledby", "d2e-disclaimer-title");
  dialog.tabIndex = -1;
  dialog.innerHTML = `
    <header>
      <div>
        <div class="d2e-disclaimer__eyebrow-row">
          <span class="d2e-disclaimer__eyebrow">Info</span>
          <span class="d2e-disclaimer__rule"></span>
        </div>
        <h2 id="d2e-disclaimer-title">License Agreement</h2>
      </div>
    </header>
    <hr>
    <div class="d2e-disclaimer__body">
      <article tabindex="0"></article>
    </div>
    <footer>
      <button type="button" data-logout>Reject</button>
      <button type="button" data-accept>Accept</button>
    </footer>`;
  // Never interpret HTML in admin-authored Markdown. Keep markdown-it's URL validation.
  dialog.querySelector("article").innerHTML = window.markdownit({ html: false }).render(markdown);
  // Chrome may close a modal on Escape without a cancelable cancel event.
  dialog.addEventListener("cancel", event => event.preventDefault());
  dialog.addEventListener("keydown", event => {
    if (event.key === "Escape") event.preventDefault();
  });
  dialog.addEventListener("close", () => {
    if (!dialog.isConnected) return;
    dialog.showModal();
    dialog.focus();
  });
  dialog.querySelector("[data-accept]").onclick = () => {
    sessionStorage.setItem("disclaimer-accepted", "true");
    audit("ACCEPTED");
    dialog.remove();
  };
  dialog.querySelector("[data-logout]").onclick = () => {
    audit("DECLINED");
    // Direct Atlas sign-in may leave the portal without an OIDC session.
    // Preserve its logout route across silent SSO (portal AppContext).
    let portal;
    try {
      portal = JSON.parse(localStorage.getItem("d2e_app"));
    } catch {
      // The portal also discards malformed persisted state.
    }
    localStorage.setItem("d2e_app", JSON.stringify({ ...portal, postLoginRedirectUri: "/logout" }));
    location.replace("/d2e/portal/logout");
  };
  document.body.appendChild(dialog);
  dialog.showModal();
  dialog.focus();
}
