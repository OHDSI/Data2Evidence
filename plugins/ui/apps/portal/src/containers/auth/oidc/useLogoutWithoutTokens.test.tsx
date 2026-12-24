import React, { StrictMode } from "react";
import { renderHook } from "@testing-library/react";
import { useLogoutWithoutTokens } from "./useLogoutWithoutTokens";
import { logoutWithoutTokens } from "./oidc";

jest.mock("./oidc", () => ({ logoutWithoutTokens: jest.fn() }));

describe("useLogoutWithoutTokens", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    (logoutWithoutTokens as jest.Mock).mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("redirects once under StrictMode, which replays effects", () => {
    renderHook(() => useLogoutWithoutTokens(true, "https://idp/end-session", "client"), {
      wrapper: ({ children }) => <StrictMode>{children}</StrictMode>,
    });
    jest.runAllTimers();
    expect(logoutWithoutTokens).toHaveBeenCalledTimes(1);
    expect(logoutWithoutTokens).toHaveBeenCalledWith("https://idp/end-session", "client");
  });

  it("does nothing while not logging out", () => {
    renderHook(() => useLogoutWithoutTokens(false, "https://idp/end-session", "client"));
    jest.runAllTimers();
    expect(logoutWithoutTokens).not.toHaveBeenCalled();
  });
});
