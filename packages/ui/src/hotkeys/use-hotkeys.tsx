import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import {
  type Command,
  canonicalChord,
  createHotkeyRegistry,
  detectPlatform,
  eventChord,
  type HotkeyRegistry,
} from "./registry.js";

const HotkeyContext = createContext<HotkeyRegistry | null>(null);

export interface HotkeyProviderProps {
  children: React.ReactNode;
  /** Supply a shared registry; one is created if omitted. */
  registry?: HotkeyRegistry;
}

/** Provides a shared {@link HotkeyRegistry} and installs the global key listener. */
export function HotkeyProvider({ children, registry }: HotkeyProviderProps): React.ReactNode {
  const value = useMemo(() => registry ?? createHotkeyRegistry(), [registry]);
  useGlobalHotkeys(value);
  return <HotkeyContext.Provider value={value}>{children}</HotkeyContext.Provider>;
}

/** The registry from the nearest {@link HotkeyProvider}. Throws if used outside one. */
export function useHotkeyRegistry(): HotkeyRegistry {
  const ctx = useContext(HotkeyContext);
  if (!ctx) throw new Error("useHotkeyRegistry must be used within a HotkeyProvider");
  return ctx;
}

/** Subscribe to the live list of registered commands. */
export function useCommands(registry?: HotkeyRegistry): Command[] {
  const ctx = useContext(HotkeyContext);
  const reg = registry ?? ctx;
  if (!reg) throw new Error("useCommands must be used within a HotkeyProvider");
  return useSyncExternalStore(
    (cb) => reg.subscribe(cb),
    () => reg.list(),
    () => reg.list(),
  );
}

/** Register a command for the lifetime of the calling component. */
export function useRegisterCommand(command: Command, deps: React.DependencyList = []): void {
  const registry = useHotkeyRegistry();
  // biome-ignore lint/correctness/useExhaustiveDependencies: caller owns the dep list
  const stable = useMemo(() => command, deps);
  useEffect(() => registry.register(stable), [registry, stable]);
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

const SEQUENCE_WINDOW_MS = 1000;

/** Install the window keydown handler that dispatches to the registry. */
function useGlobalHotkeys(registry: HotkeyRegistry): void {
  const buffer = useRef<string[]>([]);
  const lastAt = useRef(0);

  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const platform = detectPlatform();
      const chord = eventChord(event, platform);
      const hasMod = /\bmod\b|\balt\b/.test(chord);
      const editable = isEditableTarget(event.target);

      // Single-combo match (e.g. mod+k) fires everywhere; bare-key chords are
      // suppressed while typing in a field.
      const direct = registry.match(event, platform);
      if (direct && (hasMod || !editable)) {
        event.preventDefault();
        buffer.current = [];
        direct.run();
        return;
      }

      // Sequence matching (e.g. "g d"): never while typing, never with a modifier.
      if (editable || hasMod) return;
      const now = Date.now();
      if (now - lastAt.current > SEQUENCE_WINDOW_MS) buffer.current = [];
      lastAt.current = now;
      buffer.current = [...buffer.current, chord].slice(-8);

      for (const command of registry.list()) {
        if (!command.hotkey?.includes(" ")) continue;
        const parts = command.hotkey.split(" ").map(canonicalChord);
        const tail = buffer.current.slice(-parts.length);
        if (tail.length === parts.length && tail.every((c, i) => c === parts[i])) {
          event.preventDefault();
          buffer.current = [];
          command.run();
          return;
        }
      }
    },
    [registry],
  );

  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onKeyDown]);
}
