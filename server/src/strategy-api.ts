import { Router, type Router as RouterType, type Request } from "express";
import { pool } from "./db.js";

type SessionParams = { id: string };
type PitStopParams = { id: string; pitId: string };

export function createStrategyRouter(): RouterType {
  const router = Router({ mergeParams: true });

  // GET /api/sessions/:id/stints — list stints for a session
  router.get("/stints", async (req: Request<SessionParams>, res) => {
    const sessionId = parseInt(req.params.id, 10);
    if (isNaN(sessionId)) {
      res.status(400).json({ error: "Invalid session ID" });
      return;
    }

    try {
      const result = await pool.query(
        `SELECT s.*, d.name as driver_name
         FROM stints s
         LEFT JOIN drivers d ON s.driver_id = d.id
         WHERE s.session_id = $1
         ORDER BY s.stint_number ASC`,
        [sessionId]
      );
      res.json({ stints: result.rows });
    } catch (err) {
      console.error("[strategy-api] Failed to list stints:", err);
      res.status(500).json({ error: "Failed to list stints" });
    }
  });

  // POST /api/sessions/:id/stints — create or update a stint
  router.post("/stints", async (req: Request<SessionParams>, res) => {
    const sessionId = parseInt(req.params.id, 10);
    if (isNaN(sessionId)) {
      res.status(400).json({ error: "Invalid session ID" });
      return;
    }

    const {
      stintNumber, driverId, startTime, endTime,
      startLap, endLap, startFuel, endFuel,
      degradationSlope, degradationRSquared, degradationBaseline,
    } = req.body as {
      stintNumber: number;
      driverId?: number | null;
      startTime: string;
      endTime?: string | null;
      startLap?: number | null;
      endLap?: number | null;
      startFuel?: number | null;
      endFuel?: number | null;
      degradationSlope?: number | null;
      degradationRSquared?: number | null;
      degradationBaseline?: number | null;
    };

    if (stintNumber === undefined || !startTime) {
      res.status(400).json({ error: "Missing required fields: stintNumber, startTime" });
      return;
    }

    try {
      const result = await pool.query(
        `INSERT INTO stints (
           session_id, stint_number, driver_id, start_time, end_time,
           start_lap, end_lap, start_fuel, end_fuel,
           degradation_slope, degradation_r_squared, degradation_baseline
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (session_id, stint_number) DO UPDATE SET
           driver_id = EXCLUDED.driver_id,
           end_time = EXCLUDED.end_time,
           start_lap = EXCLUDED.start_lap,
           end_lap = EXCLUDED.end_lap,
           start_fuel = EXCLUDED.start_fuel,
           end_fuel = EXCLUDED.end_fuel,
           degradation_slope = EXCLUDED.degradation_slope,
           degradation_r_squared = EXCLUDED.degradation_r_squared,
           degradation_baseline = EXCLUDED.degradation_baseline
         RETURNING *`,
        [
          sessionId, stintNumber, driverId ?? null, startTime, endTime ?? null,
          startLap ?? null, endLap ?? null, startFuel ?? null, endFuel ?? null,
          degradationSlope ?? null, degradationRSquared ?? null, degradationBaseline ?? null,
        ]
      );
      res.status(201).json(result.rows[0]);
    } catch (err) {
      console.error("[strategy-api] Failed to save stint:", err);
      res.status(500).json({ error: "Failed to save stint" });
    }
  });

  // GET /api/sessions/:id/pitstops — list pit stops for a session
  router.get("/pitstops", async (req: Request<SessionParams>, res) => {
    const sessionId = parseInt(req.params.id, 10);
    if (isNaN(sessionId)) {
      res.status(400).json({ error: "Invalid session ID" });
      return;
    }

    try {
      const result = await pool.query(
        `SELECT ps.*, d.name as next_driver_name
         FROM pit_stops ps
         LEFT JOIN drivers d ON ps.next_driver_id = d.id
         WHERE ps.session_id = $1
         ORDER BY ps.in_time ASC`,
        [sessionId]
      );
      res.json({ pitStops: result.rows });
    } catch (err) {
      console.error("[strategy-api] Failed to list pit stops:", err);
      res.status(500).json({ error: "Failed to list pit stops" });
    }
  });

  // POST /api/sessions/:id/pitstops — record a pit stop
  router.post("/pitstops", async (req: Request<SessionParams>, res) => {
    const sessionId = parseInt(req.params.id, 10);
    if (isNaN(sessionId)) {
      res.status(400).json({ error: "Invalid session ID" });
      return;
    }

    const { inTime, outTime, durationMs, fuelAdded, tiresChanged, nextDriverId } = req.body as {
      inTime: string;
      outTime?: string | null;
      durationMs?: number | null;
      fuelAdded?: number | null;
      tiresChanged?: boolean;
      nextDriverId?: number | null;
    };

    if (!inTime) {
      res.status(400).json({ error: "Missing required field: inTime" });
      return;
    }

    try {
      const result = await pool.query(
        `INSERT INTO pit_stops (session_id, in_time, out_time, duration_ms, fuel_added, tires_changed, next_driver_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [sessionId, inTime, outTime ?? null, durationMs ?? null, fuelAdded ?? null, tiresChanged ?? false, nextDriverId ?? null]
      );
      res.status(201).json(result.rows[0]);
    } catch (err) {
      console.error("[strategy-api] Failed to save pit stop:", err);
      res.status(500).json({ error: "Failed to save pit stop" });
    }
  });

  // PUT /api/sessions/:id/pitstops/:pitId — update a pit stop (e.g. add out_time)
  router.put("/pitstops/:pitId", async (req: Request<PitStopParams>, res) => {
    const sessionId = parseInt(req.params.id, 10);
    const pitId = parseInt(req.params.pitId, 10);
    if (isNaN(sessionId) || isNaN(pitId)) {
      res.status(400).json({ error: "Invalid IDs" });
      return;
    }

    const { outTime, durationMs, fuelAdded, tiresChanged, nextDriverId } = req.body as {
      outTime?: string | null;
      durationMs?: number | null;
      fuelAdded?: number | null;
      tiresChanged?: boolean;
      nextDriverId?: number | null;
    };

    const setClauses: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (outTime !== undefined) { setClauses.push(`out_time = $${idx++}`); values.push(outTime); }
    if (durationMs !== undefined) { setClauses.push(`duration_ms = $${idx++}`); values.push(durationMs); }
    if (fuelAdded !== undefined) { setClauses.push(`fuel_added = $${idx++}`); values.push(fuelAdded); }
    if (tiresChanged !== undefined) { setClauses.push(`tires_changed = $${idx++}`); values.push(tiresChanged); }
    if (nextDriverId !== undefined) { setClauses.push(`next_driver_id = $${idx++}`); values.push(nextDriverId); }

    if (setClauses.length === 0) {
      res.status(400).json({ error: "No fields to update" });
      return;
    }

    values.push(pitId, sessionId);

    try {
      const result = await pool.query(
        `UPDATE pit_stops SET ${setClauses.join(", ")} WHERE id = $${idx++} AND session_id = $${idx} RETURNING *`,
        values
      );
      if (result.rows.length === 0) {
        res.status(404).json({ error: "Pit stop not found" });
        return;
      }
      res.json(result.rows[0]);
    } catch (err) {
      console.error("[strategy-api] Failed to update pit stop:", err);
      res.status(500).json({ error: "Failed to update pit stop" });
    }
  });

  return router;
}
