import { describe, expect, it } from "vitest";
import { toggleRole, toggleRoleLocation, toRoleGrants, toRoleSelection } from "./role-grants";

const grants = [
  { roleId: "cashier", locationId: "a" },
  { roleId: "cashier", locationId: "b" },
  { roleId: "stock", locationId: null },
];

describe("role grants", () => {
  it("an unchanged selection saves the same grants", () => {
    expect(toRoleGrants(toRoleSelection(grants))).toEqual(grants);
    expect(toRoleGrants(toRoleSelection([]))).toEqual([]);
  });

  it("a role with no location chosen cannot be saved", () => {
    const added = toggleRole(toRoleSelection(grants), "new", true);
    expect(toRoleGrants(added)).toBeNull();
    const none = toggleRoleLocation(toRoleSelection(grants.slice(0, 1)), "cashier", "a", false);
    expect(toRoleGrants(none)).toBeNull();
  });

  it("all locations replaces the chosen ones, and unticking it chooses none", () => {
    const all = toggleRoleLocation(toRoleSelection(grants.slice(0, 2)), "cashier", null, true);
    expect(toRoleGrants(all)).toEqual([{ roleId: "cashier", locationId: null }]);
    expect(toRoleGrants(toggleRoleLocation(all, "cashier", null, false))).toBeNull();
  });

  it("unticking a role removes all of its grants", () => {
    expect(toRoleGrants(toggleRole(toRoleSelection(grants), "cashier", false))).toEqual([
      { roleId: "stock", locationId: null },
    ]);
  });
});
