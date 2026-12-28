import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Feature } from "./Feature";
import { FEATURE_GROUPS, allLayoutRows } from "./featureLayout";
import { api } from "../../../axios/api";
import { i18nDefault } from "../../../contexts/app-context/states/translation-state";
import de from "../../../../public/translations/de.json";
import zh from "../../../../public/translations/zh.json";
import { IFeature } from "../../../types";

jest.mock("../../../axios/api", () => ({
  api: { systemPortal: { setFeatures: jest.fn() } },
}));

let mockFeatures: IFeature[] = [];
const mockInvalidateFeatures = jest.fn();
jest.mock("../../../hooks", () => ({
  useFeatures: () => [mockFeatures, false, undefined],
  invalidateFeatures: () => mockInvalidateFeatures(),
}));

const mockSetFeedback = jest.fn();
// Every key resolves to its English text, so the page is asserted as admins read it.
const mockTranslation = {
  getText: (key: string, params: string[] = []) =>
    params.reduce(
      (text, param, i) => text.replace(`{${i}}`, param),
      (i18nDefault.default as Record<string, string>)[key] ?? key
    ),
  i18nKeys: new Proxy(
    {},
    { get: (_t, key) => key, has: (_t, key) => key in (i18nDefault.default as Record<string, string>) }
  ),
};
jest.mock("../../../contexts", () => ({
  useTranslation: () => mockTranslation,
  useFeedback: () => ({ setFeedback: mockSetFeedback }),
}));

const setFeatures = api.systemPortal.setFeatures as jest.Mock;

const allFlags = (isEnabled: boolean): IFeature[] => allLayoutRows().map((r) => ({ feature: r.feature, isEnabled }));
// All flags on, except the ones given.
const flagsOffFor = (...off: string[]): IFeature[] =>
  allFlags(true).map((f) => (off.includes(f.feature) ? { ...f, isEnabled: false } : f));

const toggle = (name: string) => screen.getByRole("switch", { name });
const saveButton = () => screen.getByRole("button", { name: "Save changes" });
const discardButton = () => screen.getByRole("button", { name: "Discard changes" });
const expandButton = (mainName: string) => screen.getByRole("button", { name: `Sub-features of ${mainName}` });

beforeEach(() => {
  mockFeatures = allFlags(true);
  setFeatures.mockReset();
  mockSetFeedback.mockReset();
  mockInvalidateFeatures.mockReset();
});

describe("Feature flags page", () => {
  it("shows the groups and their flags in the layout's order", () => {
    render(<Feature />);

    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(["Data sources", "Researcher portal", "AI-powered features"]);

    const researcher = screen.getByRole("region", { name: "Researcher portal" });
    const names = within(researcher)
      .getAllByRole("listitem")
      .map((li) => li.querySelector(".feature__name")?.textContent);
    expect(names).toEqual([
      "Concept",
      "Concept record counts",
      "Data exploration",
      "Admin-only sharing",
      "Cohort definitions",
      "Wizard",
      "Dashboard",
      "Studies",
    ]);
  });

  it("shows a description under a flag, and none for a flag under Other", () => {
    mockFeatures = [...allFlags(true), { feature: "newFlag", name: "New flag", isEnabled: true }];
    render(<Feature />);

    expect(
      within(screen.getByTestId("feature-row-wizards")).getByText(
        "Enables the Wizard (quick analysis) feature in the Researcher Portal, guiding users step by step to set up and run common analyses."
      )
    ).toBeInTheDocument();
    expect(screen.getByTestId("feature-row-newFlag").querySelector(".feature__description")).toBeNull();
  });

  it("puts a flag missing from the layout under Other, after the other groups", () => {
    mockFeatures = [...allFlags(true), { feature: "newFlag", name: "New flag", isEnabled: false }];
    render(<Feature />);

    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings[headings.length - 1]).toBe("Other");
    const other = screen.getByRole("region", { name: "Other" });
    expect(within(other).getByRole("switch", { name: "New flag" })).not.toBeChecked();
  });

  it("leaves out a listed flag the backend does not return, and a group left empty", () => {
    mockFeatures = allFlags(true).filter((f) => !["pythia", "aiConfigManagement", "mappingSuggestion"].includes(f.feature));
    render(<Feature />);

    expect(screen.queryByRole("region", { name: "AI-powered features" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Pythia (ATLAS AI assistant)" })).toBeNull();
  });

  it("shows each flag's saved value", () => {
    mockFeatures = allFlags(true).map((f) => (f.feature === "sibyl" ? { ...f, isEnabled: false } : f));
    render(<Feature />);

    expect(toggle("Studies")).not.toBeChecked();
    expect(toggle("Data exploration")).toBeChecked();
  });

  it("enables Save and Discard only while there are unsaved changes", async () => {
    render(<Feature />);
    expect(saveButton()).toBeDisabled();
    expect(discardButton()).toBeDisabled();

    await userEvent.click(toggle("Wizard"));
    expect(saveButton()).toBeEnabled();
    expect(discardButton()).toBeEnabled();

    // Switching it back leaves nothing to save.
    await userEvent.click(toggle("Wizard"));
    expect(saveButton()).toBeDisabled();
  });

  it("puts the toggles back to their saved values on Discard", async () => {
    render(<Feature />);
    await userEvent.click(toggle("Wizard"));
    expect(toggle("Wizard")).not.toBeChecked();

    await userEvent.click(discardButton());

    expect(toggle("Wizard")).toBeChecked();
    expect(saveButton()).toBeDisabled();
    expect(setFeatures).not.toHaveBeenCalled();
  });

  it("saves only the flags that changed", async () => {
    setFeatures.mockResolvedValue([]);
    render(<Feature />);

    await userEvent.click(toggle("Wizard"));
    await userEvent.click(toggle("Studies"));
    await userEvent.click(saveButton());

    await waitFor(() => expect(mockSetFeedback).toHaveBeenCalledWith(expect.objectContaining({ type: "success" })));
    expect(setFeatures).toHaveBeenCalledTimes(1);
    expect(setFeatures.mock.calls[0][0]).toEqual(
      expect.arrayContaining([
        { feature: "wizards", isEnabled: false },
        { feature: "sibyl", isEnabled: false },
      ])
    );
    expect(setFeatures.mock.calls[0][0]).toHaveLength(2);
    expect(mockInvalidateFeatures).toHaveBeenCalled();
    // The saved values are now the new ones, so there is nothing left to save.
    expect(saveButton()).toBeDisabled();
    expect(toggle("Wizard")).not.toBeChecked();
  });

  it("keeps the changes and shows an error when saving fails", async () => {
    setFeatures.mockRejectedValue({});
    jest.spyOn(console, "error").mockImplementation(() => {});
    render(<Feature />);

    await userEvent.click(toggle("Wizard"));
    await userEvent.click(saveButton());

    await waitFor(() =>
      expect(mockSetFeedback).toHaveBeenCalledWith(
        expect.objectContaining({ type: "error", message: "An error has occurred." })
      )
    );
    expect(mockInvalidateFeatures).not.toHaveBeenCalled();
    expect(toggle("Wizard")).not.toBeChecked();
    expect(saveButton()).toBeEnabled();
  });
});

describe("Feature flags page: main and sub-features", () => {
  const subFeatureNames = (mainFeature: string) =>
    Array.from(
      screen
        .getByTestId(`feature-row-${mainFeature}`)
        .closest("li")!
        .querySelectorAll(".feature__item--sub .feature__name")
    ).map((el) => el.textContent);

  it("shows each main feature's sub-features indented under it", () => {
    render(<Feature />);

    expect(subFeatureNames("conceptSets")).toEqual(["Concept record counts"]);
    expect(subFeatureNames("dataExploration")).toEqual(["Admin-only sharing"]);
    // Flags without sub-features have no chevron, and are not sub-features themselves.
    expect(screen.queryByRole("button", { name: "Sub-features of Studies" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Sub-features of Wizard" })).toBeNull();
    expect(screen.getByTestId("feature-row-wizards").closest("li")).not.toHaveClass("feature__item--sub");
  });

  it("collapses and expands the sub-features with the chevron, starting expanded", async () => {
    render(<Feature />);
    expect(expandButton("Data exploration")).toHaveAttribute("aria-expanded", "true");
    expect(toggle("Admin-only sharing")).toBeInTheDocument();

    await userEvent.click(expandButton("Data exploration"));
    expect(expandButton("Data exploration")).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("switch", { name: "Admin-only sharing" })).toBeNull();
    // Other main features stay expanded.
    expect(toggle("Concept record counts")).toBeInTheDocument();

    await userEvent.click(expandButton("Data exploration"));
    expect(expandButton("Data exploration")).toHaveAttribute("aria-expanded", "true");
    expect(toggle("Admin-only sharing")).toBeInTheDocument();
  });

  it("turns all sub-features off when their main feature is turned off", async () => {
    setFeatures.mockResolvedValue([]);
    render(<Feature />);

    await userEvent.click(toggle("Data exploration"));

    expect(toggle("Data exploration")).not.toBeChecked();
    expect(toggle("Admin-only sharing")).not.toBeChecked();
    // Unrelated flags are left alone.
    expect(toggle("Concept record counts")).toBeChecked();
    expect(toggle("Wizard")).toBeChecked();

    await userEvent.click(saveButton());
    await waitFor(() => expect(setFeatures).toHaveBeenCalledTimes(1));
    expect(setFeatures.mock.calls[0][0]).toEqual(
      expect.arrayContaining([
        { feature: "dataExploration", isEnabled: false },
        { feature: "adminOnlySharing", isEnabled: false },
      ])
    );
    expect(setFeatures.mock.calls[0][0]).toHaveLength(2);
  });

  it("turns all sub-features on when their main feature is turned on, and they can then be turned off on their own", async () => {
    mockFeatures = flagsOffFor("dataExploration", "adminOnlySharing");
    render(<Feature />);

    await userEvent.click(toggle("Data exploration"));
    expect(toggle("Data exploration")).toBeChecked();
    expect(toggle("Admin-only sharing")).toBeChecked();

    await userEvent.click(toggle("Admin-only sharing"));
    expect(toggle("Admin-only sharing")).not.toBeChecked();
    expect(toggle("Data exploration")).toBeChecked();
  });

  it("expands a collapsed main feature when it is turned on, showing its sub-features turned on", async () => {
    mockFeatures = flagsOffFor("dataExploration", "adminOnlySharing");
    render(<Feature />);
    await userEvent.click(expandButton("Data exploration"));
    expect(screen.queryByRole("switch", { name: "Admin-only sharing" })).toBeNull();

    await userEvent.click(toggle("Data exploration"));

    expect(expandButton("Data exploration")).toHaveAttribute("aria-expanded", "true");
    expect(toggle("Admin-only sharing")).toBeChecked();
  });

  it("keeps a collapsed main feature collapsed when it is turned off", async () => {
    render(<Feature />);
    await userEvent.click(expandButton("Concept"));

    await userEvent.click(toggle("Concept"));

    expect(expandButton("Concept")).toHaveAttribute("aria-expanded", "false");
  });

  it("turns the main feature on when a sub-feature is turned on while it is off", async () => {
    mockFeatures = flagsOffFor("dataExploration", "adminOnlySharing");
    render(<Feature />);

    await userEvent.click(toggle("Admin-only sharing"));

    expect(toggle("Admin-only sharing")).toBeChecked();
    expect(toggle("Data exploration")).toBeChecked();
  });

  it("leaves the main feature on when a sub-feature is turned off", async () => {
    render(<Feature />);

    await userEvent.click(toggle("Concept record counts"));

    expect(toggle("Concept record counts")).not.toBeChecked();
    expect(toggle("Concept")).toBeChecked();
  });

  it("shows saved values as they are, even a sub-feature on under a main feature that is off", () => {
    mockFeatures = flagsOffFor("conceptSets");
    render(<Feature />);

    expect(toggle("Concept")).not.toBeChecked();
    expect(toggle("Concept record counts")).toBeChecked();
    expect(saveButton()).toBeDisabled();
  });

  it("puts back the sub-features a main feature changed on Discard", async () => {
    render(<Feature />);
    await userEvent.click(toggle("Data exploration"));

    await userEvent.click(discardButton());

    expect(toggle("Data exploration")).toBeChecked();
    expect(toggle("Admin-only sharing")).toBeChecked();
    expect(saveButton()).toBeDisabled();
  });

  it("shows sub-features as plain rows when the backend does not return their main feature", async () => {
    mockFeatures = flagsOffFor("adminOnlySharing").filter((f) => f.feature !== "dataExploration");
    render(<Feature />);

    expect(screen.queryByRole("switch", { name: "Data exploration" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Sub-features of Data exploration" })).toBeNull();
    expect(screen.getByTestId("feature-row-adminOnlySharing").closest("li")).not.toHaveClass("feature__item--sub");

    // Without a main feature, turning one on changes nothing else.
    await userEvent.click(toggle("Admin-only sharing"));
    expect(toggle("Admin-only sharing")).toBeChecked();
    expect(screen.queryByRole("switch", { name: "Data exploration" })).toBeNull();
  });
});

// Every text key the page shows: the layout's, plus the header, buttons and messages.
const PAGE_KEYS = [
  ...FEATURE_GROUPS.map((g) => g.titleKey),
  ...allLayoutRows().flatMap((r) => [r.nameKey, ...(r.descriptionKey ? [r.descriptionKey] : [])]),
  "FEATURE__SUB_FEATURES_OF",
  "FEATURE__EYEBROW",
  "FEATURE__FEATURE_FLAGS",
  "FEATURE__SUBTITLE",
  "FEATURE__DISCARD",
  "FEATURE__SAVE",
  "FEATURE__GROUP_OTHER",
  "FEATURE__SUCCESS",
  "FEATURE__ERROR",
  "FEATURE__ERROR_DESCRIPTION",
];

describe("Feature flags translations", () => {
  it("has a German and Chinese text for every text the page shows", () => {
    const missing = PAGE_KEYS.flatMap((key) => [
      ...(key in de ? [] : [`de:${key}`]),
      ...(key in zh ? [] : [`zh:${key}`]),
    ]);
    expect(missing).toEqual([]);
  });

  it("has an English text for every text the page shows", () => {
    expect(PAGE_KEYS.filter((key) => !(key in i18nDefault.default))).toEqual([]);
  });
});
