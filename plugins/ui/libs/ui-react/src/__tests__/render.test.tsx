// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "@mui/material/styles";
import { buildMuiTheme } from "../tokens/theme";
import { Button } from "../components/Button";
import { Chip } from "../components/Chip";
import { Spinner } from "../components/Spinner";
import { Skeleton } from "../components/Skeleton";
import { Pagination } from "../components/Pagination";
import { EmptyState } from "../components/EmptyState";
import { PageCard } from "../components/PageCard";
import { SideMenu } from "../components/SideMenu";
import { Dialog } from "../components/Dialog";
import { Menu } from "../components/Menu";
import { Select } from "../components/Select";
import { FilterPanel } from "../components/FilterPanel";
import type { FilterDef } from "../components/filterTypes";
import { TextField } from "../components/TextField";
import { Tabs, Tab } from "../components/Tab";
import { Alert } from "../components/Alert";
import { Tooltip } from "../components/Tooltip";
import { Switch } from "../components/Switch";
import { RadioGroup } from "../components/Radio";
import { Slider } from "../components/Slider";
import {
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  TableExpandableRow,
  TableSubRow,
} from "../components/Table";

const theme = buildMuiTheme();

function mount(ui: React.ReactNode) {
  return render(<ThemeProvider theme={theme}>{ui}</ThemeProvider>);
}

afterEach(cleanup);

describe("Select required", () => {
  const items = [{ label: "A", value: "a" }];

  it.each([
    ["plain", false],
    ["searchable", true],
  ])("sets aria-required on the %s combobox", (_name, searchable) => {
    mount(<Select label="Provider" items={items} required searchable={searchable} />);
    expect(screen.getByRole("combobox").getAttribute("aria-required")).toBe("true");
  });
});

describe("render smoke", () => {
  it("renders a button and fires onClick", () => {
    let clicks = 0;
    mount(
      <Button variant="primary" onClick={() => (clicks += 1)}>
        Save
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Save" });
    fireEvent.click(button);
    expect(clicks).toBe(1);
  });

  it("renders a chip with its label", () => {
    mount(<Chip variant="positive" label="Ready" />);
    expect(screen.getByText("Ready")).toBeTruthy();
  });

  it("renders a spinner with an accessible status role", () => {
    mount(<Spinner label="Loading users" />);
    expect(screen.getByRole("status", { name: "Loading users" })).toBeTruthy();
  });

  it("renders a skeleton with the d2e class", () => {
    const { container } = mount(<Skeleton width={120} height={12} />);
    expect(container.querySelector(".d2e-skeleton")).toBeTruthy();
  });

  it("renders a page card with its children and extra class", () => {
    const { container } = mount(<PageCard className="extra">Body</PageCard>);
    const card = container.querySelector(".d2e-page-card");
    expect(card?.classList.contains("extra")).toBe(true);
    expect(card?.textContent).toBe("Body");
  });

  it("renders a side menu, marks the selected item and reports selection", () => {
    let selected = "";
    mount(
      <SideMenu
        title="My account"
        value="details"
        onSelect={(v) => (selected = v)}
        sections={[
          { label: "Account", items: [{ value: "details", label: "Account details" }] },
          { label: "Legal texts", items: [{ value: "terms", label: "Terms of use" }] },
        ]}
      />,
    );
    expect(screen.getByText("My account")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Account details" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("button", { name: "Terms of use" }).getAttribute("aria-current")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Terms of use" }));
    expect(selected).toBe("terms");
  });

  it("renders pagination with range and disables nav at bounds", () => {
    let page = 1;
    mount(
      <Pagination
        page={1}
        pageSize={10}
        totalCount={123}
        onPageChange={(p) => (page = p)}
        onPageSizeChange={() => {}}
      />,
    );
    expect(screen.getByText("1-10 of 123")).toBeTruthy();
    const first = screen.getByRole("button", { name: "First page" });
    expect(first).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(page).toBe(2);
  });

  it("renders an empty state with title, description and action", () => {
    mount(
      <EmptyState
        title="No datasets yet"
        description="Create one to get started."
        action={<Button variant="secondary">Create</Button>}
      />,
    );
    expect(screen.getByText("No datasets yet")).toBeTruthy();
    expect(screen.getByText("Create one to get started.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Create" })).toBeTruthy();
  });

  it("renders an open dialog with title, actions and busy lock", () => {
    let closed = 0;
    mount(
      <Dialog
        open
        title="Delete exploration"
        busy
        onClose={() => (closed += 1)}
        actions={<Button variant="danger">Delete</Button>}
      >
        <p>Body</p>
      </Dialog>,
    );
    expect(screen.getByRole("heading", { name: "Delete exploration" })).toBeTruthy();
    // Busy must block the close button.
    const close = screen.getByRole("button", { name: "Close dialog" });
    fireEvent.click(close);
    expect(closed).toBe(0);
  });

  it("renders description and full-width banners between header and body", () => {
    mount(
      <Dialog
        open
        title="Import metadata"
        description="Metadata.csv"
        banner={[{ severity: "error", message: "Save failed" }, false, { severity: "warning", message: "2 unknown" }]}
      >
        <p>Body</p>
      </Dialog>,
    );
    const description = screen.getByText("Metadata.csv");
    const banners = document.querySelector(".d2e-dialog__banners")!;
    const body = document.querySelector(".d2e-dialog__body")!;
    expect(description.classList.contains("d2e-dialog__description")).toBe(true);
    expect(banners.querySelectorAll(".d2e-alert--banner").length).toBe(2);
    expect(banners.querySelector(".d2e-alert--error")?.textContent).toContain("Save failed");
    expect(description.compareDocumentPosition(banners) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(banners.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(body.querySelector(".d2e-alert")).toBeNull();
  });

  it("renders no banner container when every banner is falsy", () => {
    mount(
      <Dialog open title="Add metadata" banner={[false, null]}>
        <p>Body</p>
      </Dialog>,
    );
    expect(document.querySelector(".d2e-dialog__banners")).toBeNull();
  });

  it("confirms before closing when confirmOnClose is set", () => {
    let closed = 0;
    mount(
      <Dialog
        open
        title="Edit permissions"
        confirmOnClose
        onClose={() => (closed += 1)}
      >
        <p>Body</p>
      </Dialog>,
    );
    // The × does not close directly; it opens the confirm-discard dialog.
    fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(closed).toBe(0);
    expect(screen.getByRole("heading", { name: "Discard changes?" })).toBeTruthy();
    // Keeping editing dismisses the confirm, still no close.
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(closed).toBe(0);
    // Re-open confirm and discard → onClose fires once.
    fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(closed).toBe(1);
  });

  it("renders the inline menu as a roving-tabindex list", () => {
    mount(
      <Menu
        items={[
          { label: "Rename", value: "rename" },
          { label: "Delete", value: "delete", danger: true },
          { label: "Disabled", value: "x", disabled: true },
        ]}
      />,
    );
    const menu = screen.getByRole("menu");
    const items = screen.getAllByRole("menuitem");
    expect(menu).toBeTruthy();
    expect(items).toHaveLength(3);
    // Exactly one item is tabbable (tabindex 0); the rest are -1.
    const tabbable = items.filter((el) => el.getAttribute("tabindex") === "0");
    expect(tabbable).toHaveLength(1);
  });


  it("renders a select and opens its options", () => {
    mount(
      <Select
        label="Source"
        items={[
          { label: "Alpha", value: "a" },
          { label: "Beta", value: "b" },
        ]}
      />,
    );
    fireEvent.mouseDown(screen.getByRole("combobox"));
    expect(screen.getByRole("option", { name: "Alpha" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Beta" })).toBeTruthy();
  });

  it("opens the filter panel, shows the count badge and clears", () => {
    const defs: FilterDef[] = [
      { id: "category", label: "Category", control: { kind: "multiSelect" } },
      { id: "created", label: "Created", control: { kind: "dateRange" } },
    ];
    let state: Record<string, unknown> = { category: { op: "in", values: ["A", "B"] } };
    const options = {
      category: [
        { value: "A", label: "A" },
        { value: "B", label: "B" },
      ],
    };
    mount(
      <FilterPanel
        defs={defs}
        state={state as never}
        options={options}
        onChange={(s) => (state = s)}
      />,
    );
    // One active field counts once, even with two selected values.
    const trigger = screen.getByRole("button", { name: /Filters \(1\)/ });
    fireEvent.click(trigger);
    // A range field renders an uppercase group heading (raw text "Created").
    expect(screen.getByText("Created")).toBeTruthy();
    // Clear empties the state.
    fireEvent.click(screen.getByRole("button", { name: "Clear all selections" }));
    expect(state).toEqual({});
  });

  it("shows a text field's hint, and an error message in its place", () => {
    const { rerender } = mount(<TextField label="Key" hint="Stored encrypted" />);
    expect(screen.getByText("Stored encrypted")).toBeTruthy();
    expect(screen.getByRole("textbox", { description: "Stored encrypted" })).toBeTruthy();
    rerender(
      <ThemeProvider theme={theme}>
        <TextField label="Key" hint="Stored encrypted" errorMessages="Required" />
      </ThemeProvider>,
    );
    expect(screen.getByText("Required")).toBeTruthy();
    expect(screen.queryByText("Stored encrypted")).toBeNull();
  });

  it("renders tabs, marks the selected one and fires onChange", () => {
    let selected = 0;
    mount(
      <Tabs value={0} onChange={(v) => (selected = v)}>
        <Tab label="Concept Sets" />
        <Tab label="Search" />
        <Tab label="Import" disabled />
      </Tabs>,
    );
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(3);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(tabs[2].className).toContain("Mui-disabled");
    fireEvent.click(tabs[1]);
    expect(selected).toBe(1);
  });

  it("renders an alert with title, message and a working close button", () => {
    let closed = 0;
    mount(
      <Alert severity="error" title="Heads up" onClose={() => (closed += 1)}>
        Internal server error.
      </Alert>,
    );
    const alert = screen.getByRole("alert");
    expect(alert.className).toContain("d2e-alert--error");
    expect(screen.getByText("Heads up")).toBeTruthy();
    expect(screen.getByText("Internal server error.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(closed).toBe(1);
  });

  it("renders a tooltip (open) with the D2E white surface class", () => {
    mount(
      <Tooltip title="My Tooltip" open arrow PopperProps={{ disablePortal: true }}>
        <button type="button">Target</button>
      </Tooltip>,
    );
    const tip = screen.getByRole("tooltip");
    expect(tip.querySelector(".d2e-tooltip")).toBeTruthy();
    expect(screen.getByText("My Tooltip")).toBeTruthy();
  });

  it("toggles a switch via onChange", () => {
    let value = false;
    mount(<Switch label="Enabled" checked={value} onChange={(v) => (value = v)} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Enabled" }));
    expect(value).toBe(true);
  });

  it("selects an option in a radio group", () => {
    let value = "a";
    mount(
      <RadioGroup
        value={value}
        onChange={(v) => (value = v)}
        options={[
          { label: "Alpha", value: "a" },
          { label: "Beta", value: "b" },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole("radio", { name: "Beta" }));
    expect(value).toBe("b");
  });

  it("renders a slider with the D2E class and a thumb at its value", () => {
    mount(<Slider value={40} aria-label="Volume" />);
    const thumb = screen.getByRole("slider");
    expect(thumb.getAttribute("aria-valuenow")).toBe("40");
    expect(thumb.closest(".d2e-slider")).toBeTruthy();
  });

  it("renders a table with a sortable header and a selected/accent row", () => {
    let sorts = 0;
    mount(
      <Table>
        <TableHead>
          <TableRow>
            <TableCell header sortable sortDirection="asc" onSort={() => (sorts += 1)}>
              Name
            </TableCell>
            <TableCell header numeric>
              People
            </TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          <TableRow selected accent>
            <TableCell>Diabetes cohort</TableCell>
            <TableCell numeric>12,345</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    expect(screen.getByRole("columnheader", { name: /Name/ }).getAttribute("aria-sort")).toBe(
      "ascending",
    );
    const row = screen.getByText("Diabetes cohort").closest("tr");
    expect(row?.className).toContain("d2e-table__row--accent");
    expect(row?.className).toContain("Mui-selected");
    fireEvent.click(screen.getByText("Name"));
    expect(sorts).toBe(1);
  });

  it("toggles an expandable row and renders sub-rows with a last connector", () => {
    let expanded = false;
    const { rerender } = mount(
      <Table>
        <TableBody>
          <TableExpandableRow
            expanded={expanded}
            onToggle={() => (expanded = true)}
            expandLabel="Toggle group"
          >
            <TableCell>Oncology</TableCell>
          </TableExpandableRow>
        </TableBody>
      </Table>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Toggle group" }));
    expect(expanded).toBe(true);

    rerender(
      <ThemeProvider theme={theme}>
        <Table>
          <TableBody>
            <TableExpandableRow expanded expandLabel="Toggle group">
              <TableCell>Oncology</TableCell>
            </TableExpandableRow>
            <TableSubRow last>
              <TableCell>Breast cohort</TableCell>
            </TableSubRow>
          </TableBody>
        </Table>
      </ThemeProvider>,
    );
    const subCell = screen.getByText("Breast cohort").closest("tr");
    expect(subCell?.className).toContain("d2e-table__subrow");
    expect(subCell?.querySelector(".d2e-table__connector--last")).toBeTruthy();
  });
});
