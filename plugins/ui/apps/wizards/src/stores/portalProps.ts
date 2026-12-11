import { defineStore } from "pinia";
import type { PortalProps } from "../types/portal";
import { computed, shallowRef } from "vue";

export type PortalPropsState = Pick<
  PortalProps,
  "appId" | "getToken" | "username" | "datasetId" | "locale" | "isAtlas" | "authContext" | "hostContext"
>;

const PORTAL_PROP_KEYS: (keyof PortalPropsState)[] = [
  "appId",
  "getToken",
  "username",
  "datasetId",
  "locale",
  "isAtlas",
  "authContext",
  "hostContext",
];

export const usePortalPropsStore = defineStore("wizardPortalProps", () => {
  const hostProps = shallowRef<PortalPropsState>({});
  const customProps = shallowRef<Partial<PortalPropsState>>({});

  const props = computed<PortalPropsState>(() => ({ ...hostProps.value, ...customProps.value }));

  function applyProps(next: PortalProps) {
    hostProps.value = {
      appId: next.appId,
      getToken: next.getToken,
      username: next.username,
      datasetId: next.datasetId,
      locale: next.locale,
      isAtlas: next.isAtlas,
      authContext: next.authContext,
      hostContext: next.hostContext,
    };
  }

  function applyCustomProps(detail: Record<string, unknown>) {
    const next: Partial<PortalPropsState> = {};
    for (const key of PORTAL_PROP_KEYS) {
      if (key in detail) {
        (next as Record<string, unknown>)[key] = detail[key];
      }
    }
    customProps.value = next;
  }

  return { props, applyProps, applyCustomProps };
});
