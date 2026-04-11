import { Router, type Router as RouterType } from "express";
import { pool } from "./db.js";

export const telemetryRouter: RouterType = Router();

// ── GET /sessions ────────────────────────────────────────
// Returns daily session summaries from the last 30 days.

telemetryRouter.get("/sessions", async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT
         DATE(received_at) AS session_date,
         MIN(received_at)  AS start_time,
         MAX(received_at)  AS end_time,
         COUNT(*)           AS sample_count
       FROM telemetry
       WHERE received_at > NOW() - INTERVAL '30 days'
       GROUP BY DATE(received_at)
       ORDER BY session_date DESC
       LIMIT 50`,
    );

    const sessions = result.rows.map((r: Record<string, unknown>) => ({
      date: String(r.session_date),
      startTime: String(r.start_time),
      endTime: String(r.end_time),
      sampleCount: Number(r.sample_count),
    }));

    res.json({ sessions });
  } catch (err) {
    console.error("GET /sessions error:", err);
    res.status(500).json({ error: "Failed to fetch sessions" });
  }
});

// ── GET /query ───────────────────────────────────────────
// Query telemetry rows for a given time range.
//
// Query params:
//   start   (ISO8601, required)
//   end     (ISO8601, required)
//   metrics (comma-separated metric names, optional)
//   limit   (number, default 10000, max 50000)

const MAX_LIMIT = 50_000;
const DEFAULT_LIMIT = 10_000;

telemetryRouter.get("/query", async (req, res) => {
  const { start, end, metrics, limit: limitStr } = req.query;

  // ── Validate required params ────────────────────────
  if (!start || typeof start !== "string") {
    res.status(400).json({ error: "Missing or invalid 'start' parameter" });
    return;
  }
  if (!end || typeof end !== "string") {
    res.status(400).json({ error: "Missing or invalid 'end' parameter" });
    return;
  }

  // ── Parse limit ─────────────────────────────────────
  let limit = DEFAULT_LIMIT;
  if (limitStr && typeof limitStr === "string") {
    const parsed = parseInt(limitStr, 10);
    if (!isNaN(parsed) && parsed > 0) {
      limit = Math.min(parsed, MAX_LIMIT);
    }
  }

  // ── Parse metrics filter ────────────────────────────
  let metricsArr: string[] | null = null;
  if (metrics && typeof metrics === "string" && metrics.trim().length > 0) {
    metricsArr = metrics.split(",").map((m) => m.trim());
  }

  try {
    const result = await pool.query(
      `SELECT metric, value, ts, received_at
       FROM telemetry
       WHERE received_at BETWEEN $1 AND $2
         AND ($3::text[] IS NULL OR metric = ANY($3))
       ORDER BY received_at ASC
       LIMIT $4`,
      [start, end, metricsArr, limit],
    );

    const rows = result.rows.map((r: Record<string, unknown>) => ({
      metric: r.metric as string,
      value: r.value,
      ts: r.ts != null ? String(r.ts) : null,
      receivedAt: String(r.received_at),
    }));

    res.json({ rows });
  } catch (err) {
    console.error("GET /query error:", err);
    res.status(500).json({ error: "Failed to query telemetry" });
  }
});
