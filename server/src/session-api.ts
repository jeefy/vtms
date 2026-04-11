import { Router, type Router as RouterType } from "express";
import { pool } from "./db.js";
import { computeLapStats } from "./lap-stats.js";

export const sessionRouter: RouterType = Router();

// GET /trends — cross-session trend data (must be before /:id)
sessionRouter.get("/trends", async (req, res) => {
  const driverIdParam = req.query.driverId as string | undefined;
  const limitParam = req.query.limit as string | undefined;
  const offsetParam = req.query.offset as string | undefined;
  const driverId = driverIdParam ? parseInt(driverIdParam, 10) : null;
  const limit = Math.min(Math.max(limitParam ? parseInt(limitParam, 10) : 100, 1), 1000);
  const offset = Math.max(offsetParam ? parseInt(offsetParam, 10) : 0, 0);

  try {
    const result = await pool.query(
      `SELECT s.id, s.label, s.session_date, d.name as driver_name,
              MIN(l.duration_ms) as best_ms,
              AVG(l.duration_ms)::integer as avg_ms,
              COUNT(l.id)::integer as lap_count,
              STDDEV(l.duration_ms)::integer as stddev_ms
       FROM sessions s
       LEFT JOIN drivers d ON s.driver_id = d.id
       LEFT JOIN laps l ON l.session_id = s.id AND l.lap_number > 1
       WHERE ($1::bigint IS NULL OR s.driver_id = $1)
       GROUP BY s.id, s.label, s.session_date, d.name
       HAVING COUNT(l.id) > 0
       ORDER BY s.session_date DESC
       LIMIT $2 OFFSET $3`,
      [driverId, limit, offset]
    );

    res.json({ trends: result.rows });
  } catch (err) {
    console.error("[session-api] Failed to fetch trends:", err);
    res.status(500).json({ error: "Failed to fetch trends" });
  }
});

// GET / — list sessions with summary
sessionRouter.get("/", async (req, res) => {
  try {
    const limitParam = parseInt(req.query.limit as string, 10);
    const offsetParam = parseInt(req.query.offset as string, 10);
    const limit = Math.min(Math.max(limitParam || 100, 1), 1000);
    const offset = Math.max(offsetParam || 0, 0);

    const result = await pool.query(`
      SELECT s.id, s.label, s.session_date, s.started_at, s.ended_at, s.notes, s.created_at,
             d.id as driver_id, d.name as driver_name,
             COALESCE(l.lap_count, 0)::integer as lap_count,
             l.best_ms
      FROM sessions s
      LEFT JOIN drivers d ON s.driver_id = d.id
      LEFT JOIN LATERAL (
        SELECT COUNT(*)::integer as lap_count, MIN(duration_ms) as best_ms
        FROM laps WHERE session_id = s.id
      ) l ON true
      ORDER BY s.session_date DESC, s.created_at DESC
      LIMIT $1 OFFSET $2
    `, [limit, offset]);
    res.json({ sessions: result.rows });
  } catch (err) {
    console.error("[session-api] Failed to list sessions:", err);
    res.status(500).json({ error: "Failed to list sessions" });
  }
});

// POST / — create session with optional copySetupFrom
sessionRouter.post("/", async (req, res) => {
  const { label, driverId, sessionDate, notes, copySetupFrom } = req.body as {
    label?: string;
    driverId?: number;
    sessionDate?: string;
    notes?: string;
    copySetupFrom?: number;
  };

  if (!label || typeof label !== "string" || label.trim().length === 0) {
    res.status(400).json({ error: "Missing or empty 'label'" });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const insertResult = await client.query(
      `INSERT INTO sessions (label, driver_id, session_date, started_at, notes)
       VALUES ($1, $2, COALESCE($3::date, CURRENT_DATE), NOW(), $4)
       RETURNING *`,
      [label.trim(), driverId ?? null, sessionDate ?? null, notes ?? null]
    );

    const session = insertResult.rows[0];

    // Copy setup entries from another session if requested
    if (copySetupFrom) {
      await client.query(
        `INSERT INTO setup_entries (session_id, category, parameter, value, unit, sort_order)
         SELECT $1, category, parameter, value, unit, sort_order
         FROM setup_entries WHERE session_id = $2`,
        [session.id, copySetupFrom]
      );
    }

    await client.query("COMMIT");
    res.status(201).json(session);
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("[session-api] Failed to create session:", err);
    res.status(500).json({ error: "Failed to create session" });
  } finally {
    client.release();
  }
});

// GET /:id — full session with setup entries and laps
sessionRouter.get("/:id", async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid session ID" });
    return;
  }

  try {
    const sessionResult = await pool.query(
      `SELECT s.*, d.name as driver_name
       FROM sessions s
       LEFT JOIN drivers d ON s.driver_id = d.id
       WHERE s.id = $1`,
      [id]
    );

    if (sessionResult.rows.length === 0) {
      res.status(404).json({ error: "Session not found" });
      return;
    }

    const session = sessionResult.rows[0];

    const [setupResult, lapResult] = await Promise.all([
      pool.query(
        "SELECT * FROM setup_entries WHERE session_id = $1 ORDER BY category, sort_order, parameter",
        [id]
      ),
      pool.query(
        "SELECT * FROM laps WHERE session_id = $1 ORDER BY lap_number ASC",
        [id]
      ),
    ]);

    res.json({
      ...session,
      setup_entries: setupResult.rows,
      laps: lapResult.rows,
    });
  } catch (err) {
    console.error("[session-api] Failed to get session:", err);
    res.status(500).json({ error: "Failed to get session" });
  }
});

// PUT /:id — update session fields
sessionRouter.put("/:id", async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid session ID" });
    return;
  }

  const { label, driverId, sessionDate, notes, endedAt } = req.body as {
    label?: string;
    driverId?: number | null;
    sessionDate?: string;
    notes?: string | null;
    endedAt?: string | null;
  };

  try {
    const setClauses: string[] = [];
    const values: unknown[] = [];
    let paramIdx = 1;

    if (label !== undefined) {
      setClauses.push(`label = $${paramIdx++}`);
      values.push(label);
    }
    if (driverId !== undefined) {
      setClauses.push(`driver_id = $${paramIdx++}`);
      values.push(driverId);
    }
    if (sessionDate !== undefined) {
      setClauses.push(`session_date = $${paramIdx++}`);
      values.push(sessionDate);
    }
    if (notes !== undefined) {
      setClauses.push(`notes = $${paramIdx++}`);
      values.push(notes);
    }
    if (endedAt !== undefined) {
      setClauses.push(`ended_at = $${paramIdx++}`);
      values.push(endedAt);
    }

    if (setClauses.length === 0) {
      res.status(400).json({ error: "No fields to update" });
      return;
    }

    values.push(id);
    const result = await pool.query(
      `UPDATE sessions SET ${setClauses.join(", ")} WHERE id = $${paramIdx} RETURNING *`,
      values
    );

    if (result.rows.length === 0) {
      res.status(404).json({ error: "Session not found" });
      return;
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error("[session-api] Failed to update session:", err);
    res.status(500).json({ error: "Failed to update session" });
  }
});

// DELETE /:id — delete session (cascades)
sessionRouter.delete("/:id", async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid session ID" });
    return;
  }

  try {
    const result = await pool.query("DELETE FROM sessions WHERE id = $1", [id]);
    if (result.rowCount === 0) {
      res.status(404).json({ error: "Session not found" });
      return;
    }
    res.json({ status: "deleted" });
  } catch (err) {
    console.error("[session-api] Failed to delete session:", err);
    res.status(500).json({ error: "Failed to delete session" });
  }
});

// ── Setup Entries ─────────────────────────────────────

// PUT /:id/setup — bulk replace setup entries
sessionRouter.put("/:id/setup", async (req, res) => {
  const sessionId = parseInt(req.params.id, 10);
  if (isNaN(sessionId)) {
    res.status(400).json({ error: "Invalid session ID" });
    return;
  }

  const { entries } = req.body as {
    entries?: Array<{
      category: string;
      parameter: string;
      value: string;
      unit?: string;
      sortOrder?: number;
    }>;
  };

  if (!Array.isArray(entries)) {
    res.status(400).json({ error: "Missing or invalid 'entries' array" });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Verify session exists
    const check = await client.query("SELECT id FROM sessions WHERE id = $1", [sessionId]);
    if (check.rows.length === 0) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Session not found" });
      return;
    }

    // Delete existing entries and re-insert
    await client.query("DELETE FROM setup_entries WHERE session_id = $1", [sessionId]);

    for (const entry of entries) {
      if (!entry.category || !entry.parameter || entry.value === undefined) continue;
      await client.query(
        `INSERT INTO setup_entries (session_id, category, parameter, value, unit, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          sessionId,
          entry.category,
          entry.parameter,
          entry.value,
          entry.unit ?? null,
          entry.sortOrder ?? 0,
        ]
      );
    }

    await client.query("COMMIT");

    const result = await pool.query(
      "SELECT * FROM setup_entries WHERE session_id = $1 ORDER BY category, sort_order, parameter",
      [sessionId]
    );
    res.json({ setup_entries: result.rows });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("[session-api] Failed to save setup:", err);
    res.status(500).json({ error: "Failed to save setup" });
  } finally {
    client.release();
  }
});

// ── Laps ──────────────────────────────────────────────

// POST /:id/laps — insert single lap
sessionRouter.post("/:id/laps", async (req, res) => {
  const sessionId = parseInt(req.params.id, 10);
  if (isNaN(sessionId)) {
    res.status(400).json({ error: "Invalid session ID" });
    return;
  }

  const { lapNumber, durationMs, startTime, endTime, deltaMs, gpsTrace } = req.body as {
    lapNumber?: number;
    durationMs?: number;
    startTime?: string;
    endTime?: string;
    deltaMs?: number;
    gpsTrace?: unknown;
  };

  if (lapNumber === undefined || durationMs === undefined || !startTime || !endTime) {
    res.status(400).json({ error: "Missing required fields: lapNumber, durationMs, startTime, endTime" });
    return;
  }

  try {
    const result = await pool.query(
      `INSERT INTO laps (session_id, lap_number, duration_ms, start_time, end_time, delta_ms, gps_trace)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (session_id, lap_number) DO UPDATE SET
         duration_ms = EXCLUDED.duration_ms,
         start_time = EXCLUDED.start_time,
         end_time = EXCLUDED.end_time,
         delta_ms = EXCLUDED.delta_ms,
         gps_trace = EXCLUDED.gps_trace
       RETURNING *`,
      [sessionId, lapNumber, durationMs, startTime, endTime, deltaMs ?? null, gpsTrace ? JSON.stringify(gpsTrace) : null]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error("[session-api] Failed to insert lap:", err);
    res.status(500).json({ error: "Failed to insert lap" });
  }
});

// POST /:id/laps/bulk — insert multiple laps in a transaction
sessionRouter.post("/:id/laps/bulk", async (req, res) => {
  const sessionId = parseInt(req.params.id, 10);
  if (isNaN(sessionId)) {
    res.status(400).json({ error: "Invalid session ID" });
    return;
  }

  const { laps } = req.body as {
    laps?: Array<{
      lapNumber: number;
      durationMs: number;
      startTime: string;
      endTime: string;
      deltaMs?: number;
      gpsTrace?: unknown;
    }>;
  };

  if (!Array.isArray(laps) || laps.length === 0) {
    res.status(400).json({ error: "Missing or empty 'laps' array" });
    return;
  }

  if (laps.length > 500) {
    res.status(400).json({ error: "Too many laps in bulk insert (max 500)" });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const inserted = [];
    for (const lap of laps) {
      const result = await client.query(
        `INSERT INTO laps (session_id, lap_number, duration_ms, start_time, end_time, delta_ms, gps_trace)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (session_id, lap_number) DO UPDATE SET
           duration_ms = EXCLUDED.duration_ms,
           start_time = EXCLUDED.start_time,
           end_time = EXCLUDED.end_time,
           delta_ms = EXCLUDED.delta_ms,
           gps_trace = EXCLUDED.gps_trace
         RETURNING *`,
        [
          sessionId,
          lap.lapNumber,
          lap.durationMs,
          lap.startTime,
          lap.endTime,
          lap.deltaMs ?? null,
          lap.gpsTrace ? JSON.stringify(lap.gpsTrace) : null,
        ]
      );
      inserted.push(result.rows[0]);
    }

    await client.query("COMMIT");
    res.status(201).json({ laps: inserted });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("[session-api] Failed to bulk insert laps:", err);
    res.status(500).json({ error: "Failed to bulk insert laps" });
  } finally {
    client.release();
  }
});

// ── Comparison ────────────────────────────────────────

// GET /:id/compare/:otherId — compare two sessions
sessionRouter.get("/:id/compare/:otherId", async (req, res) => {
  const idA = parseInt(req.params.id, 10);
  const idB = parseInt(req.params.otherId, 10);
  if (isNaN(idA) || isNaN(idB)) {
    res.status(400).json({ error: "Invalid session IDs" });
    return;
  }

  try {
    // Fetch both sessions (for labels and driver info)
    const [sessA, sessB] = await Promise.all([
      pool.query(
        "SELECT s.id, s.label, s.driver_id, d.name as driver_name FROM sessions s LEFT JOIN drivers d ON s.driver_id = d.id WHERE s.id = $1",
        [idA]
      ),
      pool.query(
        "SELECT s.id, s.label, s.driver_id, d.name as driver_name FROM sessions s LEFT JOIN drivers d ON s.driver_id = d.id WHERE s.id = $1",
        [idB]
      ),
    ]);

    if (sessA.rows.length === 0 || sessB.rows.length === 0) {
      res.status(404).json({ error: "One or both sessions not found" });
      return;
    }

    const sessionA = sessA.rows[0];
    const sessionB = sessB.rows[0];

    // Fetch setup entries for both sessions
    const [setupA, setupB] = await Promise.all([
      pool.query(
        "SELECT category, parameter, value, unit FROM setup_entries WHERE session_id = $1 ORDER BY category, sort_order, parameter",
        [idA]
      ),
      pool.query(
        "SELECT category, parameter, value, unit FROM setup_entries WHERE session_id = $1 ORDER BY category, sort_order, parameter",
        [idB]
      ),
    ]);

    // Compute setup diff
    const mapA = new Map<string, { value: string; unit: string | null }>();
    for (const row of setupA.rows) {
      mapA.set(`${row.category}::${row.parameter}`, { value: row.value, unit: row.unit });
    }
    const mapB = new Map<string, { value: string; unit: string | null }>();
    for (const row of setupB.rows) {
      mapB.set(`${row.category}::${row.parameter}`, { value: row.value, unit: row.unit });
    }

    const allKeys = new Set([...mapA.keys(), ...mapB.keys()]);
    const setupDiff: Array<{
      category: string;
      parameter: string;
      valueA: string | null;
      valueB: string | null;
      unitA: string | null;
      unitB: string | null;
    }> = [];

    for (const key of allKeys) {
      const a = mapA.get(key);
      const b = mapB.get(key);
      // Only include entries that differ
      if (a?.value !== b?.value || (a && !b) || (!a && b)) {
        const [category, parameter] = key.split("::");
        setupDiff.push({
          category,
          parameter,
          valueA: a?.value ?? null,
          valueB: b?.value ?? null,
          unitA: a?.unit ?? null,
          unitB: b?.unit ?? null,
        });
      }
    }

    // Compute lap stats for both sessions
    const [rawStatsA, rawStatsB] = await Promise.all([
      computeLapStats(idA),
      computeLapStats(idB),
    ]);

    const statsA = {
      sessionId: idA,
      sessionLabel: sessionA.label,
      driverName: sessionA.driver_name,
      ...rawStatsA,
    };
    const statsB = {
      sessionId: idB,
      sessionLabel: sessionB.label,
      driverName: sessionB.driver_name,
      ...rawStatsB,
    };

    const driverMismatch =
      sessionA.driver_id !== null &&
      sessionB.driver_id !== null &&
      sessionA.driver_id !== sessionB.driver_id;

    res.json({ setupDiff, statsA, statsB, driverMismatch });
  } catch (err) {
    console.error("[session-api] Failed to compare sessions:", err);
    res.status(500).json({ error: "Failed to compare sessions" });
  }
});
