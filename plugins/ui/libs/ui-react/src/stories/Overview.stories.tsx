import { useState, type ReactNode } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import NotificationsOutlinedIcon from "@mui/icons-material/NotificationsOutlined";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import AddIcon from "@mui/icons-material/Add";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import ScheduleIcon from "@mui/icons-material/Schedule";
import LockIcon from "@mui/icons-material/Lock";
import AccountCircleOutlinedIcon from "@mui/icons-material/AccountCircleOutlined";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import PolicyOutlinedIcon from "@mui/icons-material/PolicyOutlined";
import { Button } from "../components/Button";
import { SplitButton } from "../components/SplitButton";
import { IconButton } from "../components/IconButton";
import { Chip } from "../components/Chip";
import { Spinner } from "../components/Spinner";
import { Skeleton } from "../components/Skeleton";
import { Pagination } from "../components/Pagination";
import { EmptyState } from "../components/EmptyState";
import { Checkbox } from "../components/Checkbox";
import { RadioGroup } from "../components/Radio";
import { Switch } from "../components/Switch";
import { Slider } from "../components/Slider";
import { TextField } from "../components/TextField";
import { Select } from "../components/Select";
import { DateField } from "../components/DateField";
import { MarkdownField } from "../components/MarkdownField";
import { Tooltip } from "../components/Tooltip";
import { Tabs, Tab } from "../components/Tab";
import { Alert } from "../components/Alert";
import { Menu } from "../components/Menu";
import { Toolbar } from "../components/Toolbar";
import { Dialog } from "../components/Dialog";
import { PageHeader } from "../components/PageHeader";
import { PageCard } from "../components/PageCard";
import { SideMenu } from "../components/SideMenu";
import { Navbar, NavItem, NavUser } from "../components/Navbar";
import {
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "../components/Table";

const meta = {
  title: "Foundations/Overview",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj;

const tileTitle = {
  margin: "0 0 12px",
  font: "600 12px/1.2 var(--d2e-font-family)",
  letterSpacing: "0.04em",
  textTransform: "uppercase",
  color: "var(--d2e-color-neutral)",
} as const;

function Tile({
  name,
  wide,
  children,
}: {
  name: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      style={{
        border: "1px solid var(--d2e-color-neutral-lighter)",
        borderRadius: 12,
        padding: 20,
        background: "var(--d2e-color-white)",
        display: "flex",
        flexDirection: "column",
        gap: 12,
        gridColumn: wide ? "1 / -1" : undefined,
      }}
    >
      <h3 style={tileTitle}>{name}</h3>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
        {children}
      </div>
    </section>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <h2
        style={{
          margin: 0,
          font: "300 20px/1.2 var(--d2e-font-family)",
          letterSpacing: "0.2px",
          color: "var(--d2e-color-primary)",
        }}
      >
        {title}
      </h2>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
          gap: 16,
        }}
      >
        {children}
      </div>
    </section>
  );
}

const SELECT_ITEMS = [
  { label: "Alpha", value: "a" },
  { label: "Beta", value: "b" },
];

export const Overview: Story = {
  render: () => {
    const [checked, setChecked] = useState(true);
    const [on, setOn] = useState(true);
    const [role, setRole] = useState("researcher");
    const [tab, setTab] = useState(0);
    const [sel, setSel] = useState<string | null>("a");
    const [dialog, setDialog] = useState(false);
    const [navItem, setNavItem] = useState("Overview");
    const [splitOpen, setSplitOpen] = useState(false);
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);
    const [sideItem, setSideItem] = useState("details");
    const [markdown, setMarkdown] = useState("**Bold** and _italic_");

    return (
      <div
        style={{
          minHeight: "100vh",
          background: "var(--d2e-color-neutral-lightest)",
          fontFamily: "var(--d2e-font-family)",
        }}
      >
        <Navbar variant="next" end={<NavUser name="john.doe_researcher" />}>
          {["Overview", "Components", "Tokens"].map((label) => (
            <NavItem
              key={label}
              selected={navItem === label}
              onClick={() => setNavItem(label)}
            >
              {label}
            </NavItem>
          ))}
        </Navbar>

        <div style={{ maxWidth: 1200, margin: "0 auto", padding: "0 24px 56px" }}>
          <PageHeader
            overline="Design system"
            title="Component overview"
            description="Every ui-react component at a glance — the React port of the D2E Design System."
            actions={
              <Button variant="primary" prependIcon={<AddIcon />}>
                New component
              </Button>
            }
          />

          <div style={{ display: "flex", flexDirection: "column", gap: 40 }}>
            <Group title="Inputs">
              <Tile name="Button" wide>
                <Button variant="primary">Primary</Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="ghost">Text</Button>
                <Button variant="danger-solid">Delete</Button>
                <Button variant="danger-outlined">Delete</Button>
                <Button variant="danger">Delete</Button>
                <Button variant="positive-outlined">Approve</Button>
                <Button variant="positive">Approve</Button>
              </Tile>

              <Tile name="Split button">
                <SplitButton
                  open={splitOpen}
                  onToggle={() => setSplitOpen((o) => !o)}
                >
                  Save
                </SplitButton>
                <SplitButton variant="secondary">Export</SplitButton>
              </Tile>

              <Tile name="Icon button">
                <IconButton category="primary" ariaLabel="Notify"><NotificationsOutlinedIcon /></IconButton>
                <IconButton category="secondary" ariaLabel="Edit"><EditOutlinedIcon /></IconButton>
                <IconButton category="no-stroke" ariaLabel="Delete"><DeleteOutlineIcon /></IconButton>
              </Tile>

              <Tile name="Checkbox · Radio · Switch">
                <Checkbox label="Agree" checked={checked} onChange={setChecked} />
                <RadioGroup
                  row
                  value={role}
                  onChange={setRole}
                  options={[
                    { label: "A", value: "researcher" },
                    { label: "B", value: "reviewer" },
                  ]}
                />
                <Switch label="On" checked={on} onChange={setOn} />
              </Tile>

              <Tile name="Slider">
                <div style={{ width: "100%" }}>
                  <Slider defaultValue={40} valueLabelDisplay="auto" />
                </div>
              </Tile>

              <Tile name="Text field · Select · Date">
                <TextField label="Name" />
                <Select label="Source" items={SELECT_ITEMS} value={sel} onChange={(v) => setSel(v as string)} />
                <DateField label="Date" />
              </Tile>

              <Tile name="Markdown field" wide>
                <div style={{ width: "100%" }}>
                  <MarkdownField label="Description" value={markdown} onChange={setMarkdown} />
                </div>
              </Tile>

              <Tile name="Tabs">
                <div style={{ width: "100%" }}>
                  <Tabs value={tab} onChange={setTab}>
                    <Tab label="Overview" />
                    <Tab label="Details" />
                    <Tab label="Activity" />
                  </Tabs>
                </div>
              </Tile>
            </Group>

            <Group title="Data display">
              <Tile name="Chip">
                <Chip variant="positive" label="Ready" icon={<CheckCircleOutlineIcon />} />
                <Chip variant="warning" label="Pending" icon={<ScheduleIcon />} />
                <Chip variant="negative" label="Failed" icon={<LockIcon />} />
              </Tile>

              <Tile name="Table">
                <div style={{ width: "100%" }}>
                  <Table>
                    <TableHead>
                      <TableRow>
                        <TableCell header>Name</TableCell>
                        <TableCell header numeric>People</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      <TableRow hover>
                        <TableCell>Diabetes cohort</TableCell>
                        <TableCell numeric>12,345</TableCell>
                      </TableRow>
                      <TableRow hover selected accent>
                        <TableCell>Hypertension</TableCell>
                        <TableCell numeric>873</TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </div>
              </Tile>

              <Tile name="Tooltip">
                <Tooltip title="Helpful hint" open arrow PopperProps={{ disablePortal: true }}>
                  <Button variant="secondary">Button</Button>
                </Tooltip>
              </Tile>

              <Tile name="Menu">
                <Menu
                  width={220}
                  items={[
                    { label: "Rename", value: "rename" },
                    { label: "Duplicate", value: "dup", selected: true },
                    { label: "Delete", value: "del", danger: true },
                  ]}
                />
              </Tile>

              <Tile name="Empty state">
                <div style={{ width: "100%", display: "flex", justifyContent: "center" }}>
                  <EmptyState
                    size="s"
                    title="No datasets yet"
                    description="Datasets you create will appear here."
                    action={<Button variant="secondary">Create dataset</Button>}
                  />
                </div>
              </Tile>

              <Tile name="Pagination" wide>
                <div style={{ width: "100%", overflowX: "auto" }}>
                  <Pagination
                    page={page}
                    pageSize={pageSize}
                    totalCount={123}
                    onPageChange={setPage}
                    onPageSizeChange={(size) => {
                      setPageSize(size);
                      setPage(1);
                    }}
                  />
                </div>
              </Tile>
            </Group>

            <Group title="Feedback">
              <Tile name="Alert">
                <div style={{ width: "100%" }}>
                  <Alert severity="success">Saved successfully.</Alert>
                </div>
              </Tile>

              <Tile name="Spinner">
                <Spinner size={32} />
                <Spinner size={48} />
              </Tile>

              <Tile name="Skeleton">
                <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 8 }}>
                  <Skeleton width="80%" height={12} />
                  <Skeleton width="60%" height={12} />
                  <Skeleton variant="rectangular" width="100%" height={48} />
                </div>
              </Tile>

              <Tile name="Dialog">
                <Button variant="primary" onClick={() => setDialog(true)}>Open dialog</Button>
                <Dialog
                  open={dialog}
                  title="Delete exploration"
                  onClose={() => setDialog(false)}
                  actions={
                    <>
                      <Button variant="secondary" onClick={() => setDialog(false)}>Cancel</Button>
                      <Button variant="danger" onClick={() => setDialog(false)}>Delete</Button>
                    </>
                  }
                >
                  <p>This action cannot be undone. Are you sure?</p>
                </Dialog>
              </Tile>
            </Group>

            <Group title="Layout">
              <Tile name="Toolbar">
                <Toolbar>
                  <IconButton category="no-stroke" ariaLabel="Edit"><EditOutlinedIcon /></IconButton>
                  <IconButton category="no-stroke" ariaLabel="Delete"><DeleteOutlineIcon /></IconButton>
                </Toolbar>
              </Tile>

              <Tile name="Page card">
                <div
                  style={{
                    width: "100%",
                    padding: 16,
                    boxSizing: "border-box",
                    background: "var(--d2e-color-neutral-lightest)",
                  }}
                >
                  <PageCard>
                    <PageHeader overline="Admin" title="Users" />
                  </PageCard>
                </div>
              </Tile>

              <Tile name="Side menu">
                <div
                  style={{
                    border: "1px solid var(--d2e-color-neutral-lighter)",
                    borderRadius: 16,
                    overflow: "hidden",
                    background: "var(--d2e-color-white)",
                  }}
                >
                  <SideMenu
                    title="My account"
                    value={sideItem}
                    onSelect={setSideItem}
                    sections={[
                      {
                        label: "Account",
                        items: [{ value: "details", label: "Account details", icon: <AccountCircleOutlinedIcon /> }],
                      },
                      {
                        label: "Legal texts",
                        items: [
                          { value: "terms", label: "Terms of use", icon: <DescriptionOutlinedIcon /> },
                          { value: "privacy", label: "Privacy policy", icon: <PolicyOutlinedIcon /> },
                        ],
                      },
                    ]}
                  />
                </div>
              </Tile>
            </Group>
          </div>
        </div>
      </div>
    );
  },
};
