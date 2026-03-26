import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";

// ── Mock pg before importing the router ──────────────────

const mockQuery = vi.fn();

vi.mock("../db.js", () => ({
  pool: { query: mockQuery },
}));

// Dynamic import so the mock is registered first
const { telemetryRouter } = await import("../telemetry-api.js");

// ── Helpers ──────────────────────────────────────────────

/** Resolve the handler registered for a given method+path on the router */
function findHandler(method: string, path: string) {
  // Express Router stores its stack of Layer objects
  const stack = (telemetryRouter as unknown as { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: Function }> } }> }).stack;
  for (const layer of stack) {
    if (
      layer.route &&
      layer.route.path === path &&
      layer.route.methods[method]
    ) {
      return layer.route.stack[0].handle;
    }
  }
  return undefined;
}

function mockReq(query: Record<string, string> = {}): Request {
  return { query } as unknown as Request;
}

function mockRes() {
  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    sendStatus: vi.fn().mockReturnThis(),
  };
  return res as unknown as Response & {
    status: ReturnType<typeof vi.fn>;
    json: ReturnType<typeof vi.fn>;
  };
}

// ── Tests ────────────────────────────────────────────────

describe("telemetry-api", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ── /sessions ──────────────────────────────────────────

  describe("GET /sessions", () => {
    it("returns sessions from the database", async () => {
      const handler = findHandler("get", "/sessions")!;
      expect(handler).toBeDefined();

      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            session_date: "2025-06-01",
            start_time: "2025-06-01T08:00:00Z",
            end_time: "2025-06-01T09:30:00Z",
            sample_count: 1234,
          },
        ],
      });

      const req = mockReq();
      const res = mockRes();
      await handler(req, res);

      expect(res.json).toHaveBeenCalledWith({
        sessions: [
          {
            date: "2025-06-01",
            startTime: "2025-06-01T08:00:00Z",
            endTime: "2025-06-01T09:30:00Z",
            sampleCount: 1234,
          },
        ],
      });
    });

    it("returns 500 on database error", async () => {
      const handler = findHandler("get", "/sessions")!;
      mockQuery.mockRejectedValueOnce(new Error("connection refused"));

      const req = mockReq();
      const res = mockRes();
      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        error: "Failed to fetch sessions",
      });
    });
  });

  // ── /query ─────────────────────────────────────────────

  describe("GET /query", () => {
    it("returns 400 when start is missing", async () => {
      const handler = findHandler("get", "/query")!;
      expect(handler).toBeDefined();

      const req = mockReq({ end: "2025-06-01T10:00:00Z" });
      const res = mockRes();
      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        error: "Missing or invalid 'start' parameter",
      });
    });

    it("returns 400 when end is missing", async () => {
      const handler = findHandler("get", "/query")!;

      const req = mockReq({ start: "2025-06-01T08:00:00Z" });
      const res = mockRes();
      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        error: "Missing or invalid 'end' parameter",
      });
    });

    it("caps limit at 50000", async () => {
      const handler = findHandler("get", "/query")!;

      mockQuery.mockResolvedValueOnce({ rows: [] });

      const req = mockReq({
        start: "2025-06-01T08:00:00Z",
        end: "2025-06-01T10:00:00Z",
        limit: "999999",
      });
      const res = mockRes();
      await handler(req, res);

      // The 4th parameter to pool.query should be the capped limit
      const queryArgs = mockQuery.mock.calls[0][1] as unknown[];
      expect(queryArgs[3]).toBe(50_000);
    });

    it("defaults limit to 10000", async () => {
      const handler = findHandler("get", "/query")!;

      mockQuery.mockResolvedValueOnce({ rows: [] });

      const req = mockReq({
        start: "2025-06-01T08:00:00Z",
        end: "2025-06-01T10:00:00Z",
      });
      const res = mockRes();
      await handler(req, res);

      const queryArgs = mockQuery.mock.calls[0][1] as unknown[];
      expect(queryArgs[3]).toBe(10_000);
    });

    it("parses comma-separated metrics into array", async () => {
      const handler = findHandler("get", "/query")!;

      mockQuery.mockResolvedValueOnce({ rows: [] });

      const req = mockReq({
        start: "2025-06-01T08:00:00Z",
        end: "2025-06-01T10:00:00Z",
        metrics: "lemons/RPM,lemons/SPEED",
      });
      const res = mockRes();
      await handler(req, res);

      const queryArgs = mockQuery.mock.calls[0][1] as unknown[];
      expect(queryArgs[2]).toEqual(["lemons/RPM", "lemons/SPEED"]);
    });

    it("passes null metrics when not specified", async () => {
      const handler = findHandler("get", "/query")!;

      mockQuery.mockResolvedValueOnce({ rows: [] });

      const req = mockReq({
        start: "2025-06-01T08:00:00Z",
        end: "2025-06-01T10:00:00Z",
      });
      const res = mockRes();
      await handler(req, res);

      const queryArgs = mockQuery.mock.calls[0][1] as unknown[];
      expect(queryArgs[2]).toBeNull();
    });

    it("returns mapped rows from database", async () => {
      const handler = findHandler("get", "/query")!;

      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            metric: "lemons/RPM",
            value: { value: 3500 },
            ts: "2025-06-01T08:00:01Z",
            received_at: "2025-06-01T08:00:01.100Z",
          },
        ],
      });

      const req = mockReq({
        start: "2025-06-01T08:00:00Z",
        end: "2025-06-01T10:00:00Z",
      });
      const res = mockRes();
      await handler(req, res);

      expect(res.json).toHaveBeenCalledWith({
        rows: [
          {
            metric: "lemons/RPM",
            value: { value: 3500 },
            ts: "2025-06-01T08:00:01Z",
            receivedAt: "2025-06-01T08:00:01.100Z",
          },
        ],
      });
    });
  });
});
