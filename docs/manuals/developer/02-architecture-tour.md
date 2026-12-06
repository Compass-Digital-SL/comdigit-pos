# Developer manual — 02. Architecture tour (UI)

This page tours the front-end foundation: the design system (`packages/ui`), the
message catalogues (`packages/i18n`) and the typed API client (`packages/sdk`).
These are the building blocks every admin/POS screen is assembled from. The
Next.js admin shell that composes them (auth screens, capability-driven
navigation, PWA, strict CSP) lands in T11b.

## `packages/ui` — the design system

A React + Tailwind v4 component library built with `tsc`, shipped as source to
its workspace consumers. Import the token stylesheet once in the consuming app:

```ts
import "@comdigit/ui/styles.css";
```

### Tokens and theming
`src/styles/tokens.css` declares the Tailwind v4 `@theme` plus semantic colours
as CSS custom properties (HSL channel triplets). A tenant's branding overrides
`--brand-primary` (and, if needed, any `--color-*`) on a root element — no
rebuild. Light is the default; `class="dark"` or `[data-theme="dark"]` switches
to dark. `src/tokens.ts` exposes the few tokens logic needs: `BREAKPOINTS`
(phone 360 / tablet 768 / desktop 1024) and `Z_INDEX`.

### Components
- **Primitives**: `Button` (cva variants + a `touch` size for ≥44px targets),
  `Input`, `Label` (Radix), `Dialog` (Radix, focus-trapped, full-height sheet on
  phone), `ToastProvider`/`useToast` (accessible `aria-live` region).
- **Money & quantity**: `MoneyInput` reads/writes **integer minor units**;
  `QuantityInput` round-trips a fixed-point **string** matching `numeric(14,3)`.
  Neither uses floating-point — the parsing/formatting lives in pure, tested
  helpers (`formatMinorUnits`, `parseToMinorUnits`, `normalizeQuantity`).
- **`DataTable`**: TanStack Table + Virtual. Long lists are virtualised; rows are
  keyboard-navigable (Arrow keys move the focused row, Enter activates). Pass
  `virtualized={false}` for small/static tables.
- **Form kit**: `useZodForm` binds react-hook-form to a Zod schema via the
  Standard Schema resolver; `FormItem`/`FormLabel`/`FormControl`/`FormMessage`
  wire a label, control and error message together (`aria-invalid`,
  `aria-describedby`).

### Keyboard-first (CLAUDE.md §3)
- **Hotkey registry** (`createHotkeyRegistry` + `HotkeyProvider`): every
  navigable action registers once. `useRegisterCommand` adds a command;
  `useCommands` reads the live list.
- **`CommandPalette`**: the `Ctrl+K`/`⌘K` palette lists **every** registered
  command, so "Ctrl+K finds every navigable page" holds by construction. Single
  combos (`mod+k`) and chord sequences (`g d`) are both supported; bare-key
  chords are suppressed while typing in a field.
- **`useRovingList`**: roving-tabindex arrow navigation for any list (one Tab
  stop, Arrow/Home/End move focus).

### Responsive layout
`useBreakpoint`/`useMinBreakpoint` (SSR-safe, mobile-first). `NavScaffold` is a
vertical **sidebar** from tablet up and a **bottom nav** on phone, keyboard-roving
in both.

### Camera scanner
`CameraScanner` scans continuously using the native `BarcodeDetector` (Android
Chrome) with a **ZXing-WASM** fallback (iOS Safari), plus a torch toggle where the
device exposes one. The pure strategy logic (`chooseStrategy`,
`isBarcodeDetectorSupported`, `isCameraSupported`) is unit-tested; the camera path
itself is verified on-device.

### Catalogue
`pnpm --filter @comdigit/ui ladle` serves a local [Ladle](https://ladle.dev)
catalogue of every component (Tailwind v4 pipeline wired in `.ladle/`). Component
behaviour is unit-tested with Vitest + Testing Library (jsdom).

## `packages/i18n` — message catalogues

Flat, dot-namespaced keys (`<area>.<thing>.<part>`) with `{name}` slots. `en` is
the complete source; `si` (Sinhala) and `ta` (Tamil) are scaffolded and fall back
to `en` per missing key. Resolve with `t(key, vars, locale)`. No task hard-codes a
user-facing string (CLAUDE.md §3); `packages/ui` routes its component strings
through here. The flat shape is also what next-intl consumes in the admin shell
(T11b).

## `packages/sdk` — typed API client

`createApiClient({ baseUrl, headers, fetch })` builds URLs from path templates,
attaches tenant/auth headers, sends JSON and raises `ApiError` on non-2xx. The
endpoint manifest (`src/generated/endpoints.ts`) is generated from the API's
OpenAPI document. React Query bindings live at `@comdigit/sdk/react`:
`ApiProvider` supplies the client and a `QueryClient`; `useApiQuery` (GET) and
`useApiMutation` (writes) wrap `useQuery`/`useMutation` with a stable query key
derived from the request.
