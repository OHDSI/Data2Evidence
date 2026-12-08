import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { NotFound } from "../NotFound";
import { i18nDefault } from "../../../../contexts/app-context/states/translation-state";

jest.mock("../../../../env", () => ({}));

const strings = i18nDefault.default as Record<string, string>;
const mockTranslation = {
  getText: (key: string) => strings[key] ?? key,
  i18nKeys: Object.fromEntries(Object.keys(strings).map((key) => [key, key])),
};
jest.mock("../../../../contexts", () => ({ useTranslation: () => mockTranslation }));

describe("NotFound", () => {
  const original = window.location;
  let assign: jest.Mock;

  beforeEach(() => {
    assign = jest.fn();
    delete (window as any).location;
    (window as any).location = { ...original, assign };
  });

  afterEach(() => {
    (window as any).location = original;
  });

  it("shows the title, description and button", () => {
    render(<NotFound />);
    expect(screen.getByText("Page not found")).toBeInTheDocument();
    expect(
      screen.getByText("The requested page could not be found or is no longer available.")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back to home page" })).toBeInTheDocument();
  });

  it("goes to the homepage from the button", () => {
    render(<NotFound />);
    fireEvent.click(screen.getByRole("button", { name: "Back to home page" }));
    expect(assign).toHaveBeenCalledWith("/atlas/");
  });

  it("links the logo to the homepage", () => {
    render(<NotFound />);
    expect(screen.getByRole("link", { name: "Data2Evidence" })).toHaveAttribute("href", "/atlas/");
  });
});
