import type { PortalProps } from "../types/portal";

export function isAtlasFullPage(props: Pick<PortalProps, "isAtlas" | "hostContext">): boolean {
  return props.isAtlas === true && !props.hostContext?.surface;
}
