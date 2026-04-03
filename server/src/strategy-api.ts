import { Router, type Router as RouterType, type Request } from "express";
import { pool } from "./db.js";

type SessionParams = { id: string };

export function createStrategyRouter(): RouterType {
  const router = Router({ mergeParams: true });

  // GET /api/sessions/:id/refuels — list refuel events for a session
  router.get("/refuels", async (req: Request<SessionParams>, res) => {
    const sessionId = parseInt(req.params.id, 10);
    if (isNaN(sessionId)) {
      res.status(400).json({ error: "Invalid session ID" });
      return;
    }

    try {
      const result = await pool.query(
        `SELECT id, session_id, detected_at, fuel_start, fuel_end, created_at
         FROM refuel_events
         WHERE session_id = $1
         ORDER BY detected_at ASC`,
        [sessionId]
      );
      res.json({ refuels: result.rows });
    } catch (err) {
      console.error("[strategy-api] Failed to list refuels:", err);
      res.status(500).json({ error: "Failed to list refuels" });
    }
  });

  return router;
}
