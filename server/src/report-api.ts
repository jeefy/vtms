import { Router, type Router as RouterType } from "express";
import { pool } from "./db.js";
import { computeLapStats } from "./lap-stats.js";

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
    const [lapResult, channelResult, sampleResult, sectorResult, stats] = await Promise.all([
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
      computeLapStats(sessionId),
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
      stats,
    });
  } catch (err) {
    console.error("[report-api] Failed to generate report:", err);
    res.status(500).json({ error: "Failed to generate report" });
  }
});
