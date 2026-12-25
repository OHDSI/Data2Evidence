import { render } from "@testing-library/react";
import { MoreActionButton } from "./MoreActionButton";

let lastItems: any[] = [];
let lastOnSelect: (value: string) => void = () => {};

jest.mock("../../../contexts", () => ({
  useTranslation: () => ({
    getText: (key: string) => key,
    i18nKeys: new Proxy({}, { get: (_t, k) => String(k) }),
  }),
}));

jest.mock(
  "ui-react",
  () => {
    const MockReact = require("react");
    return {
      IconButton: () => null,
      Spinner: () => null,
      Menu: (props: any) => {
        lastItems = props.items;
        lastOnSelect = props.onSelect;
        return MockReact.createElement("div");
      },
    };
  },
  { virtual: true }
);

const cbs = {
  onDeactivateClick: jest.fn(),
  onReactivateClick: jest.fn(),
};

const renderButton = (canDelete: boolean, active = true) =>
  render(
    <MoreActionButton
      user={{ active } as any}
      canDelete={canDelete}
      canManageDataSources={false}
      {...cbs}
      onChangePasswordClick={jest.fn()}
      onDeleteClick={jest.fn()}
      onDataSourcePermissionClick={jest.fn()}
    />
  );

describe("MoreActionButton", () => {
  it("shows Deactivate only for an active user and Reactivate only for an inactive user", () => {
    renderButton(true, true);
    expect(lastItems.map((i) => i.value)).toContain("deactivate");
    expect(lastItems.map((i) => i.value)).not.toContain("reactivate");
    renderButton(true, false);
    expect(lastItems.map((i) => i.value)).toContain("reactivate");
    expect(lastItems.map((i) => i.value)).not.toContain("deactivate");
  });

  it("calls the matching callback for each selected value", () => {
    jest.clearAllMocks();
    renderButton(true, true);
    lastOnSelect("deactivate");
    expect(cbs.onDeactivateClick).toHaveBeenCalledTimes(1);
    expect(cbs.onReactivateClick).not.toHaveBeenCalled();
    renderButton(true, false);
    lastOnSelect("reactivate");
    expect(cbs.onReactivateClick).toHaveBeenCalledTimes(1);
  });
});
