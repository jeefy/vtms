import { Router, type Router as RouterType, type Request } from "express";
import { pool } from "./db.js";

type SessionParams = { id: string };

export function createSamplesRouter(): RouterType {
  const router = Router({ mergeParams: true });

  // POST / — batch insert telemetry samples
  router.post("/", async (req: Request<SessionParams>, res) => {
    const sessionId = parseInt(req.params.id, 10);
    if (isNaN(sessionId)) {
      res.status(400).json({ error: "Invalid session ID" });
      return;
    }

    const { samples } = req.body as {
      samples?: Array<{
        lapId?: number | null;
        timestampMs: number;
        channel: string;
        value: number;
      }>;
    };

    if (!Array.isArray(samples) || samples.length === 0) {
      res.status(400).json({ error: "Missing or empty 'samples' array" });
      return;
    }

    if (samples.length > 10000) {
      res.status(400).json({ error: "Too many samples in batch (max 10000)" });
      return;
    }

    try {
      // Verify session exists
      const check = await pool.query("SELECT id FROM sessions WHERE id = $1", [sessionId]);
      if (check.rows.length === 0) {
        res.status(404).json({ error: "Session not found" });
        return;
      }

      // Build multi-row INSERT for performance
      const values: unknown[] = [];
      const placeholders: string[] = [];
      let paramIdx = 1;

      for (const s of samples) {
        if (!s.channel || s.timestampMs === undefined || s.value === undefined) continue;
        placeholders.push(
          `($${paramIdx++}, $${paramIdx++}, $${paramIdx++}, $${paramIdx++}, $${paramIdx++})`
        );
        values.push(sessionId, s.lapId ?? null, s.timestampMs, s.channel, s.value);
      }

      if (placeholders.length === 0) {
        res.status(400).json({ error: "No valid samples in payload" });
        return;
      }

      await pool.query(
        `INSERT INTO session_samples (session_id, lap_id, timestamp_ms, channel, value)
         VALUES ${placeholders.join(", ")}`,
        values
      );

      res.status(201).json({ inserted: placeholders.length });
    } catch (err) {
      console.error("[samples-api] Failed to insert samples:", err);
      res.status(500).json({ error: "Failed to insert samples" });
    }
  });

  // GET / — query samples with optional filters
  router.get("/", async (req: Request<SessionParams>, res) => {
    const sessionId = parseInt(req.params.id, 10);
    if (isNaN(sessionId)) {
      res.status(400).json({ error: "Invalid session ID" });
      return;
    }

    const channelsParam = req.query.channels as string | undefined;
    const lapIdParam = req.query.lapId as string | undefined;

    try {
      const conditions = ["session_id = $1"];
      const values: unknown[] = [sessionId];
      let paramIdx = 2;

      if (channelsParam) {
        const channels = channelsParam.split(",").map((c) => c.trim()).filter(Boolean);
        if (channels.length > 0) {
          conditions.push(`channel = ANY($${paramIdx++})`);
          values.push(channels);
        }
      }

      if (lapIdParam) {
        const lapId = parseInt(lapIdParam, 10);
        if (!isNaN(lapId)) {
          conditions.push(`lap_id = $${paramIdx++}`);
          values.push(lapId);
        }
      }

      const result = await pool.query(
        `SELECT timestamp_ms, channel, value, lap_id
         FROM session_samples
         WHERE ${conditions.join(" AND ")}
         ORDER BY timestamp_ms ASC
         LIMIT 50000`,
        values
      );

      res.json({ samples: result.rows });
    } catch (err) {
      console.error("[samples-api] Failed to query samples:", err);
      res.status(500).json({ error: "Failed to query samples" });
    }
  });

  return router;
}
