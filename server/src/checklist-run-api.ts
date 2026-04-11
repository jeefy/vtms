import { Router, type Router as RouterType, type Request } from "express";
import { pool } from "./db.js";

type RunParams = { eventId: string; runId: string };

export function createChecklistRunRouter(): RouterType {
  const router = Router({ mergeParams: true });

  // GET /api/events/:eventId/checklist-runs — list runs for an event
  router.get("/", async (req: Request<{ eventId: string }>, res) => {
    const eventId = parseInt(req.params.eventId, 10);
    if (isNaN(eventId)) {
      res.status(400).json({ error: "Invalid event ID" });
      return;
    }

    try {
      const runsResult = await pool.query(
        "SELECT * FROM checklist_runs WHERE event_id = $1 ORDER BY started_at DESC",
        [eventId],
      );
      res.json({ runs: runsResult.rows });
    } catch (err) {
      console.error("[checklist-run-api] Failed to list checklist runs:", err);
      res.status(500).json({ error: "Failed to list checklist runs" });
    }
  });

  // GET /api/events/:eventId/checklist-runs/:runId — get run with items
  router.get("/:runId", async (req: Request<RunParams>, res) => {
    const eventId = parseInt(req.params.eventId, 10);
    const runId = parseInt(req.params.runId, 10);
    if (isNaN(eventId) || isNaN(runId)) {
      res.status(400).json({ error: "Invalid IDs" });
      return;
    }

    try {
      const runResult = await pool.query(
        "SELECT * FROM checklist_runs WHERE id = $1 AND event_id = $2",
        [runId, eventId],
      );
      if (runResult.rows.length === 0) {
        res.status(404).json({ error: "Checklist run not found" });
        return;
      }

      const itemsResult = await pool.query(
        "SELECT * FROM event_checklist_items WHERE run_id = $1 ORDER BY sort_order",
        [runId],
      );

      res.json({ ...runResult.rows[0], items: itemsResult.rows });
    } catch (err) {
      console.error("[checklist-run-api] Failed to get checklist run:", err);
      res.status(500).json({ error: "Failed to get checklist run" });
    }
  });

  // POST /api/events/:eventId/checklist-runs — start a run from a template
  router.post("/", async (req: Request<{ eventId: string }>, res) => {
    const eventId = parseInt(req.params.eventId, 10);
    if (isNaN(eventId)) {
      res.status(400).json({ error: "Invalid event ID" });
      return;
    }

    const { templateId } = req.body as { templateId?: number };
    if (templateId === undefined) {
      res.status(400).json({ error: "Missing required field: templateId" });
      return;
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      // Get template info
      const templateResult = await client.query(
        "SELECT id, name FROM checklist_templates WHERE id = $1",
        [templateId],
      );
      if (templateResult.rows.length === 0) {
        await client.query("ROLLBACK");
        res.status(404).json({ error: "Template not found" });
        return;
      }

      const templateName = templateResult.rows[0].name;

      // Create checklist run
      const runResult = await client.query(
        `INSERT INTO checklist_runs (event_id, template_id, template_name)
         VALUES ($1, $2, $3)
         RETURNING *`,
        [eventId, templateId, templateName],
      );
      const run = runResult.rows[0];

      // Get template items and insert as event checklist items
      const itemsResult = await client.query(
        "SELECT label, category, sort_order FROM checklist_template_items WHERE template_id = $1 ORDER BY sort_order",
        [templateId],
      );

      const insertedItems = [];
      for (const item of itemsResult.rows) {
        const result = await client.query(
          `INSERT INTO event_checklist_items (event_id, label, category, sort_order, source_template_id, run_id)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING *`,
          [eventId, item.label, item.category, item.sort_order, templateId, run.id],
        );
        insertedItems.push(result.rows[0]);
      }

      await client.query("COMMIT");
      res.status(201).json({ ...run, items: insertedItems });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("[checklist-run-api] Failed to start checklist run:", err);
      res.status(500).json({ error: "Failed to start checklist run" });
    } finally {
      client.release();
    }
  });

  // PUT /api/events/:eventId/checklist-runs/:runId/sign-off — sign off a run
  router.put("/:runId/sign-off", async (req: Request<RunParams>, res) => {
    const eventId = parseInt(req.params.eventId, 10);
    const runId = parseInt(req.params.runId, 10);
    if (isNaN(eventId) || isNaN(runId)) {
      res.status(400).json({ error: "Invalid IDs" });
      return;
    }

    const { signedOffBy } = req.body as { signedOffBy?: string };
    if (!signedOffBy || typeof signedOffBy !== "string" || signedOffBy.trim().length === 0) {
      res.status(400).json({ error: "Missing or empty 'signedOffBy'" });
      return;
    }

    try {
      const result = await pool.query(
        `UPDATE checklist_runs
         SET signed_off_by = $1, signed_off_at = NOW(), status = 'completed'
         WHERE id = $2 AND event_id = $3
         RETURNING *`,
        [signedOffBy.trim(), runId, eventId],
      );
      if (result.rows.length === 0) {
        res.status(404).json({ error: "Checklist run not found" });
        return;
      }
      res.json(result.rows[0]);
    } catch (err) {
      console.error("[checklist-run-api] Failed to sign off checklist run:", err);
      res.status(500).json({ error: "Failed to sign off checklist run" });
    }
  });

  // DELETE /api/events/:eventId/checklist-runs/:runId — delete a run (cascades items)
  router.delete("/:runId", async (req: Request<RunParams>, res) => {
    const eventId = parseInt(req.params.eventId, 10);
    const runId = parseInt(req.params.runId, 10);
    if (isNaN(eventId) || isNaN(runId)) {
      res.status(400).json({ error: "Invalid IDs" });
      return;
    }

    try {
      const result = await pool.query(
        "DELETE FROM checklist_runs WHERE id = $1 AND event_id = $2",
        [runId, eventId],
      );
      if (result.rowCount === 0) {
        res.status(404).json({ error: "Checklist run not found" });
        return;
      }
      res.json({ status: "deleted" });
    } catch (err) {
      console.error("[checklist-run-api] Failed to delete checklist run:", err);
      res.status(500).json({ error: "Failed to delete checklist run" });
    }
  });

  return router;
}
