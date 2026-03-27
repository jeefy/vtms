import { describe, it, expect } from "vitest";
import { getDefaultConfig } from "../config-store.js";

describe("config-store camera config", () => {
  it("default config includes camera.whepUrl as a string", () => {
    const cfg = getDefaultConfig();
    expect(cfg.camera).toHaveProperty("whepUrl");
    expect(typeof cfg.camera.whepUrl).toBe("string");
  });

  it("default config includes camera.mjpegUrl as a string", () => {
    const cfg = getDefaultConfig();
    expect(cfg.camera).toHaveProperty("mjpegUrl");
    expect(typeof cfg.camera.mjpegUrl).toBe("string");
  });

  it("default config includes camera.mode as webrtc or mjpeg", () => {
    const cfg = getDefaultConfig();
    expect(cfg.camera).toHaveProperty("mode");
    expect(["webrtc", "mjpeg"]).toContain(cfg.camera.mode);
  });

  it("default camera URLs point to go2rtc endpoints", () => {
    const cfg = getDefaultConfig();
    expect(cfg.camera.whepUrl).toContain("/api/webrtc?src=");
    expect(cfg.camera.mjpegUrl).toContain("/api/stream.mjpeg?src=");
  });
});
