import { describe, it, expect } from "vitest";
import { parsePayload } from "../hooks/useTelemetry";

describe("parsePayload", () => {
  describe("JSON format", () => {
    it("parses {value, ts} object", () => {
      const result = parsePayload('{"value": 3500, "ts": 1234567890}');
      expect(result).toEqual({ value: 3500, ts: 1234567890 });
    });

    it("parses value as string in JSON", () => {
      const result = parsePayload('{"value": "42.5", "ts": 100}');
      expect(result).toEqual({ value: 42.5, ts: 100 });
    });

    it("returns ts: null when ts is missing", () => {
      const result = parsePayload('{"value": 99}');
      expect(result).toEqual({ value: 99, ts: null });
    });

    it("returns ts: null when ts is a string", () => {
      const result = parsePayload('{"value": 10, "ts": "not-a-number"}');
      expect(result).toEqual({ value: 10, ts: null });
    });

    it("handles zero value", () => {
      const result = parsePayload('{"value": 0, "ts": 0}');
      expect(result).toEqual({ value: 0, ts: 0 });
    });

    it("handles negative value", () => {
      const result = parsePayload('{"value": -12.5, "ts": 999}');
      expect(result).toEqual({ value: -12.5, ts: 999 });
    });

    it("falls through for JSON without value key", () => {
      // JSON object without "value" key — should fall through to legacy
      const result = parsePayload('{"foo": 42}');
      // Legacy parser won't find a leading number in '{"foo": 42}'
      expect(result.ts).toBeNull();
      expect(result.value).toBeNaN();
    });
  });

  describe("legacy OBD format", () => {
    it("parses '3500 revolutions_per_minute'", () => {
      const result = parsePayload("3500 revolutions_per_minute");
      expect(result).toEqual({ value: 3500, ts: null });
    });

    it("parses '85 degC'", () => {
      const result = parsePayload("85 degC");
      expect(result).toEqual({ value: 85, ts: null });
    });

    it("parses negative values", () => {
      const result = parsePayload("-12.5 degrees");
      expect(result).toEqual({ value: -12.5, ts: null });
    });

    it("parses decimal values", () => {
      const result = parsePayload("14.7 ratio");
      expect(result).toEqual({ value: 14.7, ts: null });
    });

    it("parses plain number string", () => {
      const result = parsePayload("42");
      expect(result).toEqual({ value: 42, ts: null });
    });
  });

  describe("edge cases", () => {
    it("returns NaN for empty string", () => {
      const result = parsePayload("");
      expect(result.value).toBeNaN();
      expect(result.ts).toBeNull();
    });

    it("returns NaN for non-numeric string", () => {
      const result = parsePayload("hello world");
      expect(result.value).toBeNaN();
      expect(result.ts).toBeNull();
    });

    it("returns NaN for malformed JSON", () => {
      const result = parsePayload("{broken json");
      expect(result.value).toBeNaN();
      expect(result.ts).toBeNull();
    });

    it("handles JSON array (no value key)", () => {
      const result = parsePayload("[1, 2, 3]");
      // Arrays don't have "value" key, falls through to legacy
      // Legacy can't parse "[1, 2, 3]" as leading number
      expect(result.value).toBeNaN();
      expect(result.ts).toBeNull();
    });

    it("handles JSON null", () => {
      const result = parsePayload("null");
      // null is not an object with "value", falls to legacy
      expect(result.value).toBeNaN();
      expect(result.ts).toBeNull();
    });
  });
});
