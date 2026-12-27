import { describe, expect, it } from "vitest";
import { newPriceScope } from "./price-scope";

const limited = {
  canSetDefaultPrices: false,
  isPlatformAdmin: false,
  locationId: "l1",
  modules: ["catalog", "multi-location"],
  permissions: ["catalog.manage"],
};

describe("newPriceScope", () => {
  it("uses the default price when the role allows it", () => {
    expect(newPriceScope({ ...limited, canSetDefaultPrices: true })).toEqual({});
  });

  it("uses the active location for a role limited to it", () => {
    expect(newPriceScope(limited)).toEqual({ locationId: "l1" });
  });

  it("refuses when neither price could be saved", () => {
    expect(newPriceScope({ ...limited, modules: ["catalog"] })).toBeNull();
    expect(newPriceScope({ ...limited, locationId: null })).toBeNull();
    expect(newPriceScope({ ...limited, permissions: ["catalog.read"] })).toBeNull();
  });
});
