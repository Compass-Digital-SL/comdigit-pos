import type { GlobalProvider } from "@ladle/react";
import "./tailwind.css";

/** Wraps every story; pads the canvas and applies the token stylesheet globally. */
export const Provider: GlobalProvider = ({ children }) => (
  <div className="bg-background p-6 text-foreground">{children}</div>
);
