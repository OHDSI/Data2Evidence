import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Feature } from "./Feature";
import { FEATURE_GROUPS } from "./featureLayout";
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
  getText: (key: string) => (i18nDefault.default as Record<string, string>)[key] ?? key,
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

const allFlags = (isEnabled: boolean): IFeature[] =>
  FEATURE_GROUPS.flatMap((g) => g.rows.map((r) => ({ feature: r.feature, isEnabled })));

const toggle = (name: string) => screen.getByRole("checkbox", { name });
const saveButton = () => screen.getByRole("button", { name: "Save changes" });
const discardButton = () => screen.getByRole("button", { name: "Discard changes" });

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
      "Analysis",
      "Wizards",
      "Dashboards",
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

  it("does not show the hidden flags, and puts flags missing from the layout under Other", () => {
    mockFeatures = [
      ...allFlags(true),
      { feature: "notebook", isEnabled: true },
      { feature: "aiAssistant", isEnabled: true },
      { feature: "newFlag", name: "New flag", isEnabled: false },
    ];
    render(<Feature />);

    expect(screen.queryByTestId("feature-row-notebook")).toBeNull();
    expect(screen.queryByTestId("feature-row-aiAssistant")).toBeNull();
    const other = screen.getByRole("region", { name: "Other" });
    expect(within(other).getByRole("checkbox", { name: "New flag" })).not.toBeChecked();
  });

  it("leaves out a listed flag the backend does not return, and a group left empty", () => {
    mockFeatures = allFlags(true).filter((f) => !["pythia", "aiConfigManagement", "mappingSuggestion"].includes(f.feature));
    render(<Feature />);

    expect(screen.queryByRole("region", { name: "AI-powered features" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "Pythia (ATLAS AI assistant)" })).toBeNull();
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

    await userEvent.click(toggle("Wizards"));
    expect(saveButton()).toBeEnabled();
    expect(discardButton()).toBeEnabled();

    // Switching it back leaves nothing to save.
    await userEvent.click(toggle("Wizards"));
    expect(saveButton()).toBeDisabled();
  });

  it("puts the toggles back to their saved values on Discard", async () => {
    render(<Feature />);
    await userEvent.click(toggle("Wizards"));
    expect(toggle("Wizards")).not.toBeChecked();

    await userEvent.click(discardButton());

    expect(toggle("Wizards")).toBeChecked();
    expect(saveButton()).toBeDisabled();
    expect(setFeatures).not.toHaveBeenCalled();
  });

  it("saves only the flags that changed", async () => {
    setFeatures.mockResolvedValue([]);
    render(<Feature />);

    await userEvent.click(toggle("Wizards"));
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
    expect(toggle("Wizards")).not.toBeChecked();
  });

  it("keeps the changes and shows an error when saving fails", async () => {
    setFeatures.mockRejectedValue({});
    jest.spyOn(console, "error").mockImplementation(() => {});
    render(<Feature />);

    await userEvent.click(toggle("Wizards"));
    await userEvent.click(saveButton());

    await waitFor(() =>
      expect(mockSetFeedback).toHaveBeenCalledWith(
        expect.objectContaining({ type: "error", message: "An error has occurred." })
      )
    );
    expect(mockInvalidateFeatures).not.toHaveBeenCalled();
    expect(toggle("Wizards")).not.toBeChecked();
    expect(saveButton()).toBeEnabled();
  });
});

// Every text key the page shows: the layout's, plus the header, buttons and messages.
const PAGE_KEYS = [
  ...FEATURE_GROUPS.flatMap((g) => [
    g.titleKey,
    ...g.rows.flatMap((r) => [r.nameKey, ...(r.descriptionKey ? [r.descriptionKey] : [])]),
  ]),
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
