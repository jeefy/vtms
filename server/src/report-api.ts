import { Router, type Router as RouterType } from "express";
import { pool } from "./db.js";

export const reportRouter: RouterType = Router();

// GET /:id/report — aggregated session report
reportRouter.get("/:id/report", async (req, res) => {
  const sessionId = parseInt(req.params.id, 10);
  if (isNaN(sessionId)) {
    res.status(400).json({ error: "Invalid session ID" });
    return;
  }

  try {
    // 1. Fetch session
    const sessionResult = await pool.query(
      `SELECT s.id, s.label, s.session_date, d.name as driver_name
       FROM sessions s
       LEFT JOIN drivers d ON s.driver_id = d.id
       WHERE s.id = $1`,
      [sessionId]
    );

    if (sessionResult.rows.length === 0) {
      res.status(404).json({ error: "Session not found" });
      return;
    }

    const session = sessionResult.rows[0];

    // 2. Fetch laps, distinct channels, all samples, sectors, and stats in parallel
    const [lapResult, channelResult, sampleResult, sectorResult, statsResult] = await Promise.all([
      pool.query(
        "SELECT * FROM laps WHERE session_id = $1 ORDER BY lap_number ASC",
        [sessionId]
      ),
      pool.query(
        "SELECT DISTINCT channel FROM session_samples WHERE session_id = $1 ORDER BY channel",
        [sessionId]
      ),
      pool.query(
        `SELECT timestamp_ms, channel, value, lap_id
         FROM session_samples
         WHERE session_id = $1
         ORDER BY timestamp_ms ASC`,
        [sessionId]
      ),
      pool.query(
        `SELECT lap_id, sector_num, start_ms, end_ms, duration_ms
         FROM sectors
         WHERE session_id = $1
         ORDER BY lap_id, sector_num`,
        [sessionId]
      ),
      pool.query(
        `WITH filtered AS (
          SELECT duration_ms, ROW_NUMBER() OVER (ORDER BY lap_number) as rn
          FROM laps WHERE session_id = $1
        ),
        no_outlap AS (
          SELECT duration_ms FROM filtered WHERE rn > 1
        ),
        stats AS (
          SELECT AVG(duration_ms) as avg_ms, STDDEV(duration_ms) as stddev_ms
          FROM no_outlap
        ),
        clean AS (
          SELECT n.duration_ms FROM no_outlap n, stats s
          WHERE s.stddev_ms IS NULL
             OR n.duration_ms BETWEEN s.avg_ms - 2*s.stddev_ms AND s.avg_ms + 2*s.stddev_ms
        )
        SELECT COUNT(*)::integer as lap_count,
               MIN(duration_ms) as best_ms,
               AVG(duration_ms)::integer as avg_ms,
               PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY duration_ms)::integer as median_ms,
               STDDEV(duration_ms)::integer as stddev_ms
        FROM clean`,
        [sessionId]
      ),
    ]);

    // 3. Group samples by channel into { timestamps, values } arrays
    const channels = channelResult.rows.map((r: { channel: string }) => r.channel);
    const samples: Record<string, { timestamps: number[]; values: number[] }> = {};
    for (const ch of channels) {
      samples[ch] = { timestamps: [], values: [] };
    }
    for (const row of sampleResult.rows) {
      const ch = row.channel as string;
      if (samples[ch]) {
        samples[ch].timestamps.push(Number(row.timestamp_ms));
        samples[ch].values.push(Number(row.value));
      }
    }

    // 4. Group sectors by lap_id
    const sectors: Record<number, Array<{ sector_num: number; start_ms: number; end_ms: number; duration_ms: number }>> = {};
    for (const row of sectorResult.rows) {
      const lapId = row.lap_id as number;
      if (!sectors[lapId]) sectors[lapId] = [];
      sectors[lapId].push({
        sector_num: row.sector_num,
        start_ms: Number(row.start_ms),
        end_ms: Number(row.end_ms),
        duration_ms: row.duration_ms,
      });
    }

    res.json({
      session,
      laps: lapResult.rows,
      channels,
      samples,
      sectors,
      stats: statsResult.rows[0] ?? {
        lap_count: 0,
        best_ms: null,
        avg_ms: null,
        median_ms: null,
        stddev_ms: null,
      },
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to generate report", detail: String(err) });
  }
});
