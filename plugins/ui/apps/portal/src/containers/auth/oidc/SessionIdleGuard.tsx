import React, { FC, useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Dialog } from "ui-react";
import { useTranslation } from "../../../contexts";
import { i18nKeys } from "../../../contexts/app-context/states";
import { config } from "../../../config";

export const LAST_ACTIVITY_KEY = "d2e.session.lastActivity";
const ACTIVITY_EVENTS = ["mousedown", "mousemove", "keydown", "scroll", "touchstart", "wheel"];
const ACTIVITY_THROTTLE_MS = 5000;
const MAX_WARNING_MS = 2 * 60 * 1000;

const readLastActivity = (): number => {
  try {
    const value = Number(localStorage.getItem(LAST_ACTIVITY_KEY));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
};

const writeLastActivity = (at: number) => {
  try {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(at));
  } catch {
    return;
  }
};

// A sign-in starts a fresh clock unless an earlier one is still live, e.g. a re-login after a lost session.
export const startIdleClockOnSignIn = (idleTimeoutMs: number) => {
  if (Date.now() - readLastActivity() >= idleTimeoutMs) writeLastActivity(Date.now());
};

export const parseIdleTimeoutMs = (minutes: unknown): number | null => {
  const n = Number(minutes);
  return Number.isFinite(n) && n > 0 ? n * 60 * 1000 : null;
};

interface SessionIdleGuardProps {
  idleTimeoutMs: number;
}

export const SessionIdleGuard: FC<SessionIdleGuardProps> = ({ idleTimeoutMs }) => {
  const { getText } = useTranslation();
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const warningMs = Math.min(MAX_WARNING_MS, idleTimeoutMs / 2);
  const lastActivity = useRef(Date.now());
  const warningOpen = useRef(false);
  const expired = useRef(false);
  const [remainingMs, setRemainingMs] = useState<number | null>(null);

  const expire = useCallback(() => {
    if (expired.current) return;
    expired.current = true;
    // Unsaved changes would otherwise hold the logout at a confirmation dialog.
    window.__d2eUnsavedChangesRegistry?.clearAll?.();
    navigateRef.current(config.ROUTES.logout);
  }, []);

  const recordActivity = useCallback(() => {
    const now = Date.now();
    // A tab that slept past the deadline must log out, not let its first input revive the session.
    if (now - Math.max(lastActivity.current, readLastActivity()) >= idleTimeoutMs) {
      expire();
      return;
    }
    lastActivity.current = now;
    writeLastActivity(now);
    warningOpen.current = false;
    setRemainingMs(null);
  }, [idleTimeoutMs, expire]);

  useEffect(() => {
    // A reload is not user activity, so an overdue clock logs out rather than restarting.
    const shared = readLastActivity();
    if (!shared) recordActivity();
    else if (Date.now() - shared >= idleTimeoutMs) expire();
    else lastActivity.current = shared;
  }, [idleTimeoutMs, recordActivity, expire]);

  useEffect(() => {
    let pointer = "";
    const onActivity = (event: Event) => {
      if (event instanceof MouseEvent && event.type === "mousemove") {
        // Chrome fires mousemove when the layout changes under a resting cursor.
        const at = `${event.clientX},${event.clientY}`;
        const moved = pointer !== "" && at !== pointer;
        pointer = at;
        if (!moved) return;
      }
      if (warningOpen.current) return;
      if (Date.now() - lastActivity.current < ACTIVITY_THROTTLE_MS) return;
      recordActivity();
    };

    const tick = () => {
      lastActivity.current = Math.max(lastActivity.current, readLastActivity());
      const remaining = lastActivity.current + idleTimeoutMs - Date.now();
      if (remaining <= 0) {
        expire();
        return;
      }
      warningOpen.current = remaining <= warningMs;
      setRemainingMs(warningOpen.current ? remaining : null);
    };

    // Capture phase, so a component that stops the event cannot hide the input.
    ACTIVITY_EVENTS.forEach((name) => window.addEventListener(name, onActivity, { capture: true, passive: true }));
    const interval = window.setInterval(tick, 1000);
    return () => {
      ACTIVITY_EVENTS.forEach((name) => window.removeEventListener(name, onActivity, { capture: true }));
      window.clearInterval(interval);
    };
  }, [idleTimeoutMs, warningMs, recordActivity, expire]);

  const handleLogout = useCallback(() => navigate(config.ROUTES.logout), [navigate]);

  if (remainingMs === null) return null;

  const seconds = Math.ceil(remainingMs / 1000);
  const countdown = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  return (
    <Dialog
      open
      size="s"
      title={getText(i18nKeys.SESSION_IDLE__TITLE)}
      onClose={recordActivity}
      actions={
        <>
          <Button variant="secondary" onClick={handleLogout}>
            {getText(i18nKeys.SESSION_IDLE__LOGOUT)}
          </Button>
          <Button variant="primary" onClick={recordActivity}>
            {getText(i18nKeys.SESSION_IDLE__STAY)}
          </Button>
        </>
      }
    >
      {getText(i18nKeys.SESSION_IDLE__MESSAGE, [countdown])}
    </Dialog>
  );
};
