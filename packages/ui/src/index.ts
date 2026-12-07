/**
 * @comdigit/ui — the COMDIGIT POS design system.
 *
 * Tailwind v4 tokens (theme-able for branding), shadcn-style components, money
 * and quantity inputs (minor units / fixed-point), a virtualised data table, a
 * react-hook-form + Zod form kit, a hotkey registry with a Ctrl+K command
 * palette, roving arrow-key list navigation, responsive layout primitives and a
 * camera barcode scanner. Import the tokens stylesheet from
 * `@comdigit/ui/styles.css`.
 */
export const packageName = "@comdigit/ui";

export function describe(): string {
  return packageName;
}

// Components
export { Button, type ButtonProps, buttonVariants } from "./components/button.js";
export { CommandPalette, type CommandPaletteProps } from "./components/command-palette.js";
export { type ColumnDef, DataTable, type DataTableProps } from "./components/data-table.js";
export {
  Dialog,
  DialogClose,
  DialogContent,
  type DialogContentProps,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogTitle,
  DialogTrigger,
} from "./components/dialog.js";
export {
  Controller,
  type FieldValues,
  Form,
  FormControl,
  FormItem,
  type FormItemProps,
  FormLabel,
  FormMessage,
  FormProvider,
  type UseFormProps,
  type UseFormReturn,
  useFieldArray,
  useFormContext,
  useFormState,
  useWatch,
  useZodForm,
} from "./components/form.js";
export { Input, type InputProps } from "./components/input.js";
export { Label, type LabelProps } from "./components/label.js";
export { MoneyInput, type MoneyInputProps } from "./components/money-input.js";
export { QuantityInput, type QuantityInputProps } from "./components/quantity-input.js";
export {
  type ToastOptions,
  ToastProvider,
  type ToastVariant,
  useToast,
} from "./components/toast.js";
// Hotkeys
export {
  type Command,
  canonicalChord,
  createHotkeyRegistry,
  detectPlatform,
  eventChord,
  type HotkeyRegistry,
  type Platform,
} from "./hotkeys/registry.js";
export {
  type Orientation,
  type RovingItemProps,
  type RovingList,
  type RovingListOptions,
  useRovingList,
} from "./hotkeys/use-arrow-nav.js";
export {
  HotkeyProvider,
  type HotkeyProviderProps,
  useCommands,
  useHotkeyRegistry,
  useRegisterCommand,
} from "./hotkeys/use-hotkeys.js";
export { type NavItem, NavScaffold, type NavScaffoldProps } from "./layout/nav-scaffold.js";
// Layout
export {
  useBreakpoint,
  useMediaQuery,
  useMinBreakpoint,
} from "./layout/use-breakpoint.js";
// Utilities & tokens
export { cn } from "./lib/cn.js";
export {
  formatMinorUnits,
  normalizeQuantity,
  parseToMinorUnits,
} from "./lib/money.js";
// Scanner
export {
  CameraScanner,
  type CameraScannerProps,
  type ScannerStatus,
} from "./scanner/camera-scanner.js";
export {
  type BarcodeResult,
  chooseStrategy,
  type DecodeStrategy,
  isBarcodeDetectorSupported,
  isCameraSupported,
} from "./scanner/types.js";
export {
  BREAKPOINT_ORDER,
  BREAKPOINTS,
  type Breakpoint,
  Z_INDEX,
} from "./tokens.js";
