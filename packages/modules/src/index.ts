/**
 * @comdigit/modules
 * Module registry, dependencies, permissions, settings schemas, templates.
 *
 * Scaffold placeholder (T02). Real implementation arrives in a later task.
 */
export const packageName = "@comdigit/modules";

export function describe(): string {
  return packageName;
}

export * from "./permissions.js";
export * from "./roles.js";
