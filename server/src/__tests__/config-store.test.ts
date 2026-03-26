import { describe, it, expect } from "vitest";
import { getDefaultConfig } from "../config-store.js";

describe("config-store gopro.webrtcUrl", () => {
  it("default config includes gopro.webrtcUrl as a string", () => {
    const cfg = getDefaultConfig();
    expect(cfg.gopro).toHaveProperty("webrtcUrl");
    expect(typeof cfg.gopro.webrtcUrl).toBe("string");
  });
});
