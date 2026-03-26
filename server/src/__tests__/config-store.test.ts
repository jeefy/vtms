import { describe, it, expect } from "vitest";
import { getDefaultConfig } from "../config-store.js";

describe("config-store camera.whepUrl", () => {
  it("default config includes camera.whepUrl as a string", () => {
    const cfg = getDefaultConfig();
    expect(cfg.camera).toHaveProperty("whepUrl");
    expect(typeof cfg.camera.whepUrl).toBe("string");
  });
});
