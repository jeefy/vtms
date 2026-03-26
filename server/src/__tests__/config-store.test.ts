import { describe, it, expect } from "vitest";
import { getDefaultConfig } from "../config-store.js";

describe("config-store gopro.rtmpSource", () => {
  it("default config includes gopro.rtmpSource as a string", () => {
    const cfg = getDefaultConfig();
    expect(cfg.gopro).toHaveProperty("rtmpSource");
    expect(typeof cfg.gopro.rtmpSource).toBe("string");
  });
});
