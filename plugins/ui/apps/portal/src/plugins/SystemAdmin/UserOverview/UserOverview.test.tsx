import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UserOverview } from "./UserOverview";
import { Roles, TENANT_ROLES } from "../../../config";

const mockSetFeedback = jest.fn();
const mockSetGenericErrorFeedback = jest.fn();
const mockSetSuccessFeedback = jest.fn();

jest.mock("../../../contexts", () => ({
  useFeedback: () => ({
    setFeedback: mockSetFeedback,
    setGenericErrorFeedback: mockSetGenericErrorFeedback,
    setSuccessFeedback: mockSetSuccessFeedback,
  }),
  useTranslation: () => ({
    getText: (key: string, params?: string[]) => (params ? `${key}:${params.join("|")}` : key),
    i18nKeys: new Proxy({}, { get: (_target, prop) => prop }),
  }),
  useUser: () => ({ user: { isUserAdmin: true } }),
}));

const mockTenants: any[] = [];
jest.mock("../../../hooks", () => {
  const MockReact = require("react");
  return {
    // stable reference: a new array per render would recreate fetchUserOverview
    // and re-fire the mount effect forever
    useTenants: () => [mockTenants],
    useGroupCleanUp: () => {},
    useDialogHelper: (initial: boolean) => {
      const [show, setShow] = MockReact.useState(initial);
      return [show, () => setShow(true), () => setShow(false)];
    },
  };
});

jest.mock("../../../axios/api", () => ({
  api: {
    userMgmt: {
      getUsersWithRoles: jest.fn(),
      activateUser: jest.fn(),
      deleteUser: jest.fn(),
    },
  },
}));

jest.mock(
  "ui-react",
  () => {
    const MockReact = require("react");
    const passthrough = (tag: string) => (props: any) => MockReact.createElement(tag, null, props.children);
    return {
      buildMuiTheme: () => ({}),
      Button: (props: any) => MockReact.createElement("button", { onClick: props.onClick }, props.children),
      Chip: (props: any) => MockReact.createElement("span", null, props.label),
      EmptyState: (props: any) => MockReact.createElement("div", null, props.title),
      PageHeader: (props: any) => MockReact.createElement("div", null, props.title, props.actions),
      PageCard: passthrough("div"),
      Pagination: () => null,
      Spinner: () => MockReact.createElement("div", null, "loading"),
      Table: passthrough("table"),
      TableHead: passthrough("thead"),
      TableBody: passthrough("tbody"),
      TableRow: passthrough("tr"),
      TableCell: passthrough("td"),
      TextField: () => null,
      FilterPanel: () => null,
      useFilters: () => ({ state: {}, options: {}, setState: jest.fn() }),
    };
  },
  { virtual: true }
);

jest.mock("./AddUserDialog/AddUserDialog", () => () => null);
jest.mock("../../../components/ConfirmActionDialog/ConfirmActionDialog", () => {
  const MockReact = require("react");
  return {
    ConfirmActionDialog: ({ open, title, children, onConfirm }: any) =>
      open
        ? MockReact.createElement(
            "div",
            null,
            MockReact.createElement("h2", null, title),
            children,
            MockReact.createElement("button", { onClick: onConfirm }, "confirm-dialog")
          )
        : null,
  };
});
jest.mock("./DataSourcePermissionDialog/DataSourcePermissionDialog", () => ({
  DataSourcePermissionDialog: () => null,
}));
jest.mock("./EditTenantRoleDialog/EditTenantRoleDialog", () => {
  const MockReact = require("react");
  return {
    __esModule: true,
    default: ({ open, onClose }: any) =>
      open ? MockReact.createElement("button", { onClick: () => onClose("success") }, "mock-save-success") : null,
  };
});
jest.mock("./ChangeUserPasswordDialog/ChangeUserPasswordDialog", () => ({
  ChangeUserPasswordDialog: () => null,
}));
jest.mock("./MoreActionButton", () => {
  const MockReact = require("react");
  return {
    MoreActionButton: (props: any) =>
      MockReact.createElement(
        "div",
        null,
        MockReact.createElement(
          "button",
          { onClick: props.user.active ? props.onDeactivateClick : props.onReactivateClick },
          `toggle-active-${props.user.username}`
        ),
        MockReact.createElement("button", { onClick: props.onDeleteClick }, `delete-${props.user.username}`)
      ),
  };
});

const { api } = jest.requireMock("../../../axios/api");

const activeUser = { userId: "u1", username: "alice", tenantId: "t1", roles: [], active: true };

const renderAndToggleUser = async (confirm = true) => {
  render(<UserOverview {...({} as any)} />);
  fireEvent.click(await screen.findByText("toggle-active-alice"));
  if (confirm) fireEvent.click(await screen.findByText("confirm-dialog"));
};

beforeEach(() => {
  jest.clearAllMocks();
  api.userMgmt.getUsersWithRoles.mockResolvedValue([activeUser]);
});

test("opens the deactivate confirm dialog without calling the API", async () => {
  await renderAndToggleUser(false);

  expect(await screen.findByText("USER_OVERVIEW__DEACTIVATE_TITLE")).toBeTruthy();
  expect(api.userMgmt.activateUser).not.toHaveBeenCalled();
});

test("shows only the error toast and keeps the dialog open when the activate/deactivate request fails", async () => {
  api.userMgmt.activateUser.mockRejectedValue(new Error("boom"));

  await renderAndToggleUser();

  await waitFor(() =>
    expect(mockSetFeedback).toHaveBeenCalledWith({
      variant: "alert",
      type: "error",
      title: "USER_OVERVIEW__DEACTIVATE_ERROR_TITLE",
      message: "USER_OVERVIEW__DEACTIVATE_ERROR",
      autoClose: 5000,
    })
  );
  expect(mockSetFeedback).not.toHaveBeenCalledWith(expect.objectContaining({ type: "success" }));
  // no refresh is attempted after a failed mutation (only the initial mount fetch)
  expect(api.userMgmt.getUsersWithRoles).toHaveBeenCalledTimes(1);
  expect(screen.getByText("USER_OVERVIEW__DEACTIVATE_TITLE")).toBeTruthy();
});

test("shows the backend's message when a refused deactivate carries one", async () => {
  api.userMgmt.activateUser.mockRejectedValue({ data: { message: "User is the last admin" } });

  await renderAndToggleUser();

  await waitFor(() =>
    expect(mockSetFeedback).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "error",
        title: "USER_OVERVIEW__DEACTIVATE_ERROR_TITLE",
        message: "User is the last admin",
      })
    )
  );
});

// Feedback holds a single message, so the toast set last is the one the user sees.
const expectSuccessToastIsLast = async () => {
  await waitFor(() => expect(mockSetGenericErrorFeedback).toHaveBeenCalled());
  await waitFor(() =>
    expect(mockSetFeedback).toHaveBeenCalledWith(expect.objectContaining({ type: "success" }))
  );
  const successCall = mockSetFeedback.mock.calls.findIndex(([f]: any) => f.type === "success");
  expect(mockSetGenericErrorFeedback.mock.invocationCallOrder[0]).toBeLessThan(
    mockSetFeedback.mock.invocationCallOrder[successCall]
  );
};

test("deactivate: the success toast is set after a failed refresh, so it is the one left visible", async () => {
  api.userMgmt.activateUser.mockResolvedValue(undefined);
  api.userMgmt.getUsersWithRoles
    .mockResolvedValueOnce([activeUser]) // initial mount fetch
    .mockRejectedValueOnce(new Error("refresh failed"));

  await renderAndToggleUser();

  await expectSuccessToastIsLast();
});

test("reactivate: the success toast is set after a failed refresh, so it is the one left visible", async () => {
  api.userMgmt.activateUser.mockResolvedValue(undefined);
  api.userMgmt.getUsersWithRoles
    .mockResolvedValueOnce([{ ...activeUser, active: false }]) // initial mount fetch
    .mockRejectedValueOnce(new Error("refresh failed"));

  await renderAndToggleUser();

  await expectSuccessToastIsLast();
});

test("shows the success toast and closes the dialog when deactivate and refresh succeed", async () => {
  api.userMgmt.activateUser.mockResolvedValue(undefined);

  await renderAndToggleUser();

  await waitFor(() =>
    expect(mockSetFeedback).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "alert", type: "success", message: "USER_OVERVIEW__DEACTIVATE_SUCCESS:alice" })
    )
  );
  expect(api.userMgmt.activateUser).toHaveBeenCalledWith("u1", false);
  expect(mockSetGenericErrorFeedback).not.toHaveBeenCalled();
  expect(screen.queryByText("USER_OVERVIEW__DEACTIVATE_TITLE")).toBeNull();
});

test("reactivates an inactive user and shows the reactivate success toast", async () => {
  api.userMgmt.activateUser.mockResolvedValue(undefined);
  api.userMgmt.getUsersWithRoles.mockResolvedValue([{ ...activeUser, active: false }]);

  await renderAndToggleUser(false);
  expect(await screen.findByText("USER_OVERVIEW__REACTIVATE_TITLE")).toBeTruthy();
  fireEvent.click(screen.getByText("confirm-dialog"));

  await waitFor(() =>
    expect(mockSetFeedback).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "alert", type: "success", message: "USER_OVERVIEW__REACTIVATE_SUCCESS:alice" })
    )
  );
  expect(api.userMgmt.activateUser).toHaveBeenCalledWith("u1", true);
  expect(screen.queryByText("USER_OVERVIEW__REACTIVATE_TITLE")).toBeNull();
});

test("shows the role chips of an inactive user", async () => {
  api.userMgmt.getUsersWithRoles.mockResolvedValue([{ ...activeUser, active: false, roles: [Roles.TENANT_VIEWER] }]);

  render(<UserOverview {...({} as any)} />);

  expect(await screen.findByText(TENANT_ROLES[Roles.TENANT_VIEWER])).toBeTruthy();
});

test("shows the success toast with the edited user's name after a role edit succeeds", async () => {
  render(<UserOverview {...({} as any)} />);

  fireEvent.click(await screen.findByText("USER_OVERVIEW__EDIT"));

  // Stubbed dialog reports a successful save.
  fireEvent.click(screen.getByText("mock-save-success"));

  await waitFor(() => expect(mockSetSuccessFeedback).toHaveBeenCalledWith("USER_OVERVIEW__EDIT_ROLE_SUCCESS:alice"));
  expect(mockSetFeedback).not.toHaveBeenCalled();
});

describe("delete user", () => {
  const openDeleteDialog = async () => {
    render(<UserOverview {...({} as any)} />);
    fireEvent.click(await screen.findByText("delete-alice"));
    await screen.findByText("DELETE_USER_DIALOG__DELETE_USER");
  };

  test("deletes the user, shows the success toast, refreshes and closes the dialog", async () => {
    api.userMgmt.deleteUser.mockResolvedValue(undefined);

    await openDeleteDialog();
    fireEvent.click(screen.getByText("confirm-dialog"));

    await waitFor(() => expect(api.userMgmt.deleteUser).toHaveBeenCalledWith("u1"));
    await waitFor(() =>
      expect(mockSetFeedback).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "alert", type: "success", message: "DELETE_USER_DIALOG__SUCCESS:alice" })
      )
    );
    await waitFor(() => expect(api.userMgmt.getUsersWithRoles).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("DELETE_USER_DIALOG__DELETE_USER")).toBeNull();
  });

  test("the success toast is set after a failed refresh, so it is the one left visible", async () => {
    api.userMgmt.deleteUser.mockResolvedValue(undefined);
    api.userMgmt.getUsersWithRoles
      .mockResolvedValueOnce([activeUser]) // initial mount fetch
      .mockRejectedValueOnce(new Error("refresh failed"));

    await openDeleteDialog();
    fireEvent.click(screen.getByText("confirm-dialog"));

    await expectSuccessToastIsLast();
  });

  test("shows the error toast, skips the refresh and keeps the dialog open when delete fails", async () => {
    api.userMgmt.deleteUser.mockRejectedValue(new Error("boom"));

    await openDeleteDialog();
    fireEvent.click(screen.getByText("confirm-dialog"));

    await waitFor(() =>
      expect(mockSetFeedback).toHaveBeenCalledWith(
        expect.objectContaining({ type: "error", title: "DELETE_USER_DIALOG__ERROR_TITLE" })
      )
    );
    expect(mockSetFeedback).not.toHaveBeenCalledWith(expect.objectContaining({ type: "success" }));
    expect(api.userMgmt.getUsersWithRoles).toHaveBeenCalledTimes(1);
    expect(screen.getByText("DELETE_USER_DIALOG__DELETE_USER")).toBeTruthy();
  });

  test("shows the backend's message when a refused delete carries one", async () => {
    api.userMgmt.deleteUser.mockRejectedValue({ data: { message: "User is the last admin" } });

    await openDeleteDialog();
    fireEvent.click(screen.getByText("confirm-dialog"));

    await waitFor(() =>
      expect(mockSetFeedback).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "error",
          title: "DELETE_USER_DIALOG__ERROR_TITLE",
          message: "User is the last admin",
        })
      )
    );
  });
});
