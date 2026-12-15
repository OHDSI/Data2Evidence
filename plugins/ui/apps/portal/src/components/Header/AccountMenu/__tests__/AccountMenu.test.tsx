import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AccountMenu, payloadDisplayName } from "../AccountMenu";
import { AppProvider } from "../../../../contexts";

jest.mock("../../../../containers/auth/oidc/oidc", () => ({
  getOidcTokenPayload: () => Promise.resolve(undefined),
}));

jest.mock("../../../../hooks", () => ({
  ...jest.requireActual("../../../../hooks"),
  useMe: () => ["admin", false],
}));

describe("payloadDisplayName", () => {
  it("reads the name claim Atlas shows", () => {
    expect(payloadDisplayName({ name: "admin@d2e.local" })).toBe("admin@d2e.local");
    expect(payloadDisplayName({ name: "Jürgen Müller" })).toBe("Jürgen Müller");
  });

  it("gives nothing without a usable name", () => {
    expect(payloadDisplayName({})).toBeUndefined();
    expect(payloadDisplayName({ name: "" })).toBeUndefined();
    expect(payloadDisplayName(undefined)).toBeUndefined();
  });
});

describe("AccountMenu", () => {
  it("lists the account items above the divider and sign out below it", () => {
    render(
      <AppProvider>
        <MemoryRouter>
          <AccountMenu />
        </MemoryRouter>
      </AppProvider>
    );
    fireEvent.click(screen.getByText("admin"));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "My account",
      "API Keys",
      "Sign out",
    ]);
  });
});
