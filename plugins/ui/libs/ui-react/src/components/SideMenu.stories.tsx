import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import AccountCircleOutlinedIcon from "@mui/icons-material/AccountCircleOutlined";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import PolicyOutlinedIcon from "@mui/icons-material/PolicyOutlined";
import GavelIcon from "@mui/icons-material/Gavel";
import { SideMenu, type SideMenuSection } from "./SideMenu";

const sections: SideMenuSection[] = [
  {
    label: "Account",
    items: [{ value: "details", label: "Account details", icon: <AccountCircleOutlinedIcon /> }],
  },
  {
    label: "Legal texts",
    items: [
      { value: "terms", label: "Terms of use", icon: <DescriptionOutlinedIcon /> },
      { value: "privacy", label: "Privacy policy", icon: <PolicyOutlinedIcon /> },
      { value: "imprint", label: "Imprint", icon: <GavelIcon /> },
    ],
  },
];

const meta = {
  title: "Layout/SideMenu",
  component: SideMenu,
  args: { title: "My account", sections, value: "details" },
} satisfies Meta<typeof SideMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

const frame = {
  height: 400,
  background: "var(--d2e-color-white)",
  border: "1px solid var(--d2e-color-neutral-lighter)",
  borderRadius: 16,
  overflow: "hidden",
} as const;

function Interactive({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  return (
    <div style={frame}>
      <SideMenu title="My account" sections={sections} value={value} onSelect={setValue} />
    </div>
  );
}

export const Showcase: Story = {
  render: () => (
    <div style={{ display: "flex", gap: 24 }}>
      <Interactive initial="details" />
      <Interactive initial="terms" />
      <div style={frame}>
        <SideMenu sections={sections.slice(0, 1)} value="details" />
      </div>
    </div>
  ),
};

export const Playground: Story = {
  render: (args) => {
    const [value, setValue] = useState(args.value);
    return (
      <div style={frame}>
        <SideMenu {...args} value={value} onSelect={setValue} />
      </div>
    );
  },
};
