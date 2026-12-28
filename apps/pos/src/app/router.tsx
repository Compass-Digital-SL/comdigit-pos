import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { useRuntime } from "./runtime-context.js";
import { ShellFrame } from "./ShellFrame.js";
import { EnrolmentScreen } from "./screens/EnrolmentScreen.js";
import { KeymapSettings } from "./screens/KeymapSettings.js";
import { SellingPlaceholder } from "./screens/SellingPlaceholder.js";

function EnrolmentRoute(): React.JSX.Element {
  const runtime = useRuntime();
  return (
    <EnrolmentScreen
      onEnrol={async (code) => {
        if (!runtime.sync) throw new Error("Sync client is not configured.");
        // The device key pair is created and held by the platform key store;
        // the public key is sent here (placeholder until the native layer, T21b).
        await runtime.sync.enrol(code, "device-public-key");
      }}
    />
  );
}

// Root renders <Outlet/> by default (no frame), so the enrolment screen is
// shown without the shell header/lock.
const rootRoute = createRootRoute();

// Pathless layout: the selling shell wraps the in-app routes.
const shellLayout = createRoute({
  getParentRoute: () => rootRoute,
  id: "shell",
  component: ShellFrame,
});

const indexRoute = createRoute({
  getParentRoute: () => shellLayout,
  path: "/",
  component: SellingPlaceholder,
});

const keymapRoute = createRoute({
  getParentRoute: () => shellLayout,
  path: "/settings/keymap",
  component: KeymapSettings,
});

const enrolRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/enrol",
  component: EnrolmentRoute,
});

const routeTree = rootRoute.addChildren([
  shellLayout.addChildren([indexRoute, keymapRoute]),
  enrolRoute,
]);

export const router = createRouter({
  routeTree,
  history: createHashHistory(),
  defaultPreload: false,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
