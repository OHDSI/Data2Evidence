import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { SessionIdleGuard, LAST_ACTIVITY_KEY, parseIdleTimeoutMs, startIdleClockOnSignIn } from "./SessionIdleGuard";
import { AppProvider } from "../../../contexts";
import { config } from "../../../config";

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({
  ...jest.requireActual("react-router-dom"),
  useNavigate: () => mockNavigate,
}));

const MIN = 60 * 1000;

const renderGuard = (idleTimeoutMs = 10 * MIN) =>
  render(
    <AppProvider>
      <SessionIdleGuard idleTimeoutMs={idleTimeoutMs} />
    </AppProvider>
  );

const advance = (ms: number) =>
  act(() => {
    jest.advanceTimersByTime(ms);
  });

describe("SessionIdleGuard", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockNavigate.mockReset();
    localStorage.clear();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("parses the configured minutes and ignores invalid values", () => {
    expect(parseIdleTimeoutMs("30")).toBe(30 * MIN);
    expect(parseIdleTimeoutMs("")).toBeNull();
    expect(parseIdleTimeoutMs(undefined)).toBeNull();
    expect(parseIdleTimeoutMs("-5")).toBeNull();
    expect(parseIdleTimeoutMs("abc")).toBeNull();
  });

  it("warns two minutes before the idle timeout, then logs out", () => {
    renderGuard();
    advance(7 * MIN);
    expect(screen.queryByText("Your session is about to expire")).toBeNull();

    advance(1 * MIN + 1000);
    expect(screen.getByText("Your session is about to expire")).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();

    advance(2 * MIN);
    expect(mockNavigate).toHaveBeenCalledWith(config.ROUTES.logout);
  });

  it("moving the mouse resets the timer", () => {
    renderGuard();
    advance(7 * MIN);
    fireEvent.mouseMove(window, { clientX: 10, clientY: 10 });
    fireEvent.mouseMove(window, { clientX: 20, clientY: 10 });
    advance(7 * MIN);
    expect(screen.queryByText("Your session is about to expire")).toBeNull();
  });

  it("user activity resets the timer", () => {
    renderGuard();
    advance(7 * MIN);
    fireEvent.keyDown(window);
    advance(7 * MIN);
    expect(screen.queryByText("Your session is about to expire")).toBeNull();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("activity alone does not dismiss the warning, Stay logged in does", () => {
    renderGuard();
    advance(8 * MIN + 1000);
    fireEvent.mouseMove(window, { clientX: 1, clientY: 1 });
    fireEvent.mouseMove(window, { clientX: 5, clientY: 5 });
    advance(1000);
    expect(screen.getByText("Your session is about to expire")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Stay logged in"));
    advance(1000);
    expect(screen.queryByText("Your session is about to expire")).toBeNull();
    advance(5 * MIN);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("input that a component stops from bubbling still counts as activity", () => {
    const editor = document.createElement("div");
    editor.addEventListener("keydown", (event) => event.stopPropagation());
    document.body.appendChild(editor);
    try {
      renderGuard();
      advance(7 * MIN);
      fireEvent.keyDown(editor);
      advance(7 * MIN);
      expect(screen.queryByText("Your session is about to expire")).toBeNull();
    } finally {
      editor.remove();
    }
  });

  it("a mousemove at the same position, as Chrome fires after a layout change, is not activity", () => {
    renderGuard();
    advance(7 * MIN);
    fireEvent.mouseMove(window, { clientX: 10, clientY: 10 });
    fireEvent.mouseMove(window, { clientX: 10, clientY: 10 });
    advance(1 * MIN + 1000);
    expect(screen.getByText("Your session is about to expire")).toBeInTheDocument();
  });

  it("activity in another tab keeps this tab signed in", () => {
    renderGuard();
    advance(8 * MIN + 1000);
    expect(screen.getByText("Your session is about to expire")).toBeInTheDocument();

    localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()));
    advance(1000);
    expect(screen.queryByText("Your session is about to expire")).toBeNull();
  });

  it("a page load keeps earlier activity instead of counting as activity", () => {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now() - 7 * MIN));
    renderGuard();
    advance(1 * MIN + 1000);
    expect(screen.getByText("Your session is about to expire")).toBeInTheDocument();
  });

  it("a page load after the deadline logs out instead of restarting the clock", () => {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now() - 11 * MIN));
    renderGuard();
    expect(mockNavigate).toHaveBeenCalledWith(config.ROUTES.logout);
  });

  it("a sign-in restarts an overdue clock but keeps a live one", () => {
    const overdue = Date.now() - 11 * MIN;
    localStorage.setItem(LAST_ACTIVITY_KEY, String(overdue));
    startIdleClockOnSignIn(10 * MIN);
    expect(Number(localStorage.getItem(LAST_ACTIVITY_KEY))).toBe(Date.now());

    const live = Date.now() - 3 * MIN;
    localStorage.setItem(LAST_ACTIVITY_KEY, String(live));
    startIdleClockOnSignIn(10 * MIN);
    expect(Number(localStorage.getItem(LAST_ACTIVITY_KEY))).toBe(live);
  });

  it("input after the tab slept past the deadline logs out instead of resetting", () => {
    renderGuard();
    jest.setSystemTime(Date.now() + 11 * MIN);
    fireEvent.mouseMove(window, { clientX: 1, clientY: 1 });
    fireEvent.mouseMove(window, { clientX: 5, clientY: 5 });
    expect(mockNavigate).toHaveBeenCalledWith(config.ROUTES.logout);
    expect(Number(localStorage.getItem(LAST_ACTIVITY_KEY))).toBeLessThan(Date.now() - 10 * MIN);
  });

  it("Stay logged in after the deadline logs out", () => {
    renderGuard();
    advance(8 * MIN + 1000);
    jest.setSystemTime(Date.now() + 3 * MIN);
    fireEvent.click(screen.getByText("Stay logged in"));
    expect(mockNavigate).toHaveBeenCalledWith(config.ROUTES.logout);
  });

  it("clears unsaved changes so they cannot hold the idle logout", () => {
    const clearAll = jest.fn();
    window.__d2eUnsavedChangesRegistry = { hasAnyUnsavedChanges: () => true, getDirtyApps: () => ["mri"], clearAll };
    try {
      renderGuard();
      advance(10 * MIN + 1000);
      expect(clearAll).toHaveBeenCalledTimes(1);
      expect(clearAll.mock.invocationCallOrder[0]).toBeLessThan(mockNavigate.mock.invocationCallOrder[0]);
    } finally {
      delete window.__d2eUnsavedChangesRegistry;
    }
  });

  it("Log out navigates to the logout route", () => {
    renderGuard();
    advance(8 * MIN + 1000);
    fireEvent.click(screen.getByText("Log out"));
    expect(mockNavigate).toHaveBeenCalledWith(config.ROUTES.logout);
  });
});
