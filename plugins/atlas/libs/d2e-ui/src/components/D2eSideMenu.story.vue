<script setup lang="ts">
import { ref } from "vue";
import D2eSideMenu from "./D2eSideMenu.vue";
import D2eButton from "./D2eButton.vue";
import type { D2eSideMenuSection } from "./sideMenu";

const selected = ref("details");

const sections: D2eSideMenuSection[] = [
  {
    label: "Account",
    items: [
      {
        value: "details",
        label: "Account details",
        icon: "mdi-account-outline",
      },
    ],
  },
  {
    label: "Legal",
    items: [
      {
        value: "terms",
        label: "Terms of use",
        icon: "mdi-file-document-outline",
      },
      { value: "privacy", label: "Privacy policy", icon: "mdi-shield-outline" },
      { value: "imprint", label: "Imprint", icon: "mdi-information-outline" },
    ],
  },
];
</script>

<template>
  <Story title="D2eSideMenu" group="components">
    <Variant title="settings menu">
      <div style="height: 400px">
        <D2eSideMenu
          v-model="selected"
          title="My account"
          :sections="sections"
          aria-label="Account sections"
        />
      </div>
    </Variant>

    <Variant title="with footer">
      <div style="height: 400px">
        <D2eSideMenu v-model="selected" :sections="sections">
          <template #footer>
            <div style="padding: 16px">
              <D2eButton variant="secondary" block
                >Go to admin portal</D2eButton
              >
            </div>
          </template>
        </D2eSideMenu>
      </div>
    </Variant>
  </Story>
</template>
