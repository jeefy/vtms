import { Router, type Router as RouterType, type Request } from "express";
import { pool } from "./db.js";

type EventParams = { id: string };
type BlockParams = { id: string; blockId: string };
type PlanParams = { id: string; blockId: string; planId: string };
type SessionLinkParams = { id: string; sessionId: string };
type ChecklistItemParams = { id: string; itemId: string };

export const eventRouter: RouterType = Router();

// ── Event CRUD ────────────────────────────────────────

// GET / — list all events
eventRouter.get("/", async (req, res) => {
  try {
    const limitParam = parseInt(req.query.limit as string, 10);
    const offsetParam = parseInt(req.query.offset as string, 10);
    const limit = Math.min(Math.max(limitParam || 100, 1), 1000);
    const offset = Math.max(offsetParam || 0, 0);

    const result = await pool.query(
      "SELECT id, name, track, start_date, end_date, notes, created_at FROM events ORDER BY start_date DESC LIMIT $1 OFFSET $2",
      [limit, offset]
    );
    res.json({ events: result.rows });
  } catch (err) {
    console.error("[event-api] Failed to list events:", err);
    res.status(500).json({ error: "Failed to list events" });
  }
});

// POST / — create event
eventRouter.post("/", async (req, res) => {
  const { name, track, startDate, endDate, notes } = req.body as {
    name?: string;
    track?: string;
    startDate?: string;
    endDate?: string;
    notes?: string;
  };

  if (!name || !startDate || !endDate) {
    res.status(400).json({ error: "Missing required fields: name, startDate, endDate" });
    return;
  }

  try {
    const result = await pool.query(
      `INSERT INTO events (name, track, start_date, end_date, notes)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [name.trim(), track?.trim() ?? null, startDate, endDate, notes?.trim() ?? null]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error("[event-api] Failed to create event:", err);
    res.status(500).json({ error: "Failed to create event" });
  }
});

// GET /:id — get event detail with sessions, schedule, checklist
eventRouter.get("/:id", async (req: Request<EventParams>, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid event ID" });
    return;
  }

  try {
    const eventResult = await pool.query(
      "SELECT * FROM events WHERE id = $1",
      [id]
    );
    if (eventResult.rows.length === 0) {
      res.status(404).json({ error: "Event not found" });
      return;
    }

    const [sessionsResult, blocksResult, plansResult, checklistResult] =
      await Promise.all([
        pool.query(
          `SELECT es.*, s.label, s.session_date, d.name as driver_name
           FROM event_sessions es
           JOIN sessions s ON es.session_id = s.id
           LEFT JOIN drivers d ON s.driver_id = d.id
           WHERE es.event_id = $1
           ORDER BY es.sort_order`,
          [id]
        ),
        pool.query(
          `SELECT * FROM schedule_blocks
           WHERE event_id = $1
           ORDER BY day_offset, sort_order`,
          [id]
        ),
        pool.query(
          `SELECT dp.*, d.name as driver_name
           FROM driver_plans dp
           JOIN drivers d ON dp.driver_id = d.id
           WHERE dp.event_id = $1
           ORDER BY dp.schedule_block_id, dp.stint_order`,
          [id]
        ),
        pool.query(
          `SELECT * FROM event_checklist_items
           WHERE event_id = $1
           ORDER BY sort_order`,
          [id]
        ),
      ]);

    // Nest driver_plans inside their schedule_blocks
    const plansByBlock = new Map<number, typeof plansResult.rows>();
    for (const plan of plansResult.rows) {
      const blockId = plan.schedule_block_id;
      if (!plansByBlock.has(blockId)) {
        plansByBlock.set(blockId, []);
      }
      plansByBlock.get(blockId)!.push(plan);
    }

    const schedule = blocksResult.rows.map((block) => ({
      ...block,
      driver_plans: plansByBlock.get(block.id) ?? [],
    }));

    res.json({
      ...eventResult.rows[0],
      sessions: sessionsResult.rows,
      schedule,
      checklist: checklistResult.rows,
    });
  } catch (err) {
    console.error("[event-api] Failed to get event:", err);
    res.status(500).json({ error: "Failed to get event" });
  }
});

// PUT /:id — update event
eventRouter.put("/:id", async (req: Request<EventParams>, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid event ID" });
    return;
  }

  const { name, track, startDate, endDate, notes } = req.body as {
    name?: string;
    track?: string | null;
    startDate?: string;
    endDate?: string;
    notes?: string | null;
  };

  const setClauses: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  if (name !== undefined) { setClauses.push(`name = $${idx++}`); values.push(name.trim()); }
  if (track !== undefined) { setClauses.push(`track = $${idx++}`); values.push(track); }
  if (startDate !== undefined) { setClauses.push(`start_date = $${idx++}`); values.push(startDate); }
  if (endDate !== undefined) { setClauses.push(`end_date = $${idx++}`); values.push(endDate); }
  if (notes !== undefined) { setClauses.push(`notes = $${idx++}`); values.push(notes); }

  if (setClauses.length === 0) {
    res.status(400).json({ error: "No fields to update" });
    return;
  }

  values.push(id);

  try {
    const result = await pool.query(
      `UPDATE events SET ${setClauses.join(", ")} WHERE id = $${idx} RETURNING *`,
      values
    );
    if (result.rows.length === 0) {
      res.status(404).json({ error: "Event not found" });
      return;
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error("[event-api] Failed to update event:", err);
    res.status(500).json({ error: "Failed to update event" });
  }
});

// DELETE /:id — delete event
eventRouter.delete("/:id", async (req: Request<EventParams>, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid event ID" });
    return;
  }

  try {
    const result = await pool.query("DELETE FROM events WHERE id = $1", [id]);
    if (result.rowCount === 0) {
      res.status(404).json({ error: "Event not found" });
      return;
    }
    res.json({ status: "deleted" });
  } catch (err) {
    console.error("[event-api] Failed to delete event:", err);
    res.status(500).json({ error: "Failed to delete event" });
  }
});

// ── Schedule Blocks ───────────────────────────────────

// POST /:id/schedule — create schedule block
eventRouter.post("/:id/schedule", async (req: Request<EventParams>, res) => {
  const eventId = parseInt(req.params.id, 10);
  if (isNaN(eventId)) {
    res.status(400).json({ error: "Invalid event ID" });
    return;
  }

  const { dayOffset, startTime, endTime, label, blockType, sessionId, notes, sortOrder } =
    req.body as {
      dayOffset?: number;
      startTime?: string;
      endTime?: string;
      label?: string;
      blockType?: string;
      sessionId?: number | null;
      notes?: string;
      sortOrder?: number;
    };

  if (dayOffset === undefined || !startTime || !endTime || !label) {
    res.status(400).json({ error: "Missing required fields: dayOffset, startTime, endTime, label" });
    return;
  }

  try {
    const result = await pool.query(
      `INSERT INTO schedule_blocks (event_id, day_offset, start_time, end_time, label, block_type, session_id, notes, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        eventId, dayOffset, startTime, endTime, label.trim(),
        blockType ?? "other", sessionId ?? null, notes?.trim() ?? null, sortOrder ?? 0,
      ]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error("[event-api] Failed to create schedule block:", err);
    res.status(500).json({ error: "Failed to create schedule block" });
  }
});

// PUT /:id/schedule/:blockId — update schedule block
eventRouter.put("/:id/schedule/:blockId", async (req: Request<BlockParams>, res) => {
  const eventId = parseInt(req.params.id, 10);
  const blockId = parseInt(req.params.blockId, 10);
  if (isNaN(eventId) || isNaN(blockId)) {
    res.status(400).json({ error: "Invalid IDs" });
    return;
  }

  const { dayOffset, startTime, endTime, label, blockType, sessionId, notes, sortOrder } =
    req.body as {
      dayOffset?: number;
      startTime?: string;
      endTime?: string;
      label?: string;
      blockType?: string;
      sessionId?: number | null;
      notes?: string | null;
      sortOrder?: number;
    };

  const setClauses: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  if (dayOffset !== undefined) { setClauses.push(`day_offset = $${idx++}`); values.push(dayOffset); }
  if (startTime !== undefined) { setClauses.push(`start_time = $${idx++}`); values.push(startTime); }
  if (endTime !== undefined) { setClauses.push(`end_time = $${idx++}`); values.push(endTime); }
  if (label !== undefined) { setClauses.push(`label = $${idx++}`); values.push(label.trim()); }
  if (blockType !== undefined) { setClauses.push(`block_type = $${idx++}`); values.push(blockType); }
  if (sessionId !== undefined) { setClauses.push(`session_id = $${idx++}`); values.push(sessionId); }
  if (notes !== undefined) { setClauses.push(`notes = $${idx++}`); values.push(notes); }
  if (sortOrder !== undefined) { setClauses.push(`sort_order = $${idx++}`); values.push(sortOrder); }

  if (setClauses.length === 0) {
    res.status(400).json({ error: "No fields to update" });
    return;
  }

  values.push(blockId, eventId);

  try {
    const result = await pool.query(
      `UPDATE schedule_blocks SET ${setClauses.join(", ")} WHERE id = $${idx++} AND event_id = $${idx} RETURNING *`,
      values
    );
    if (result.rows.length === 0) {
      res.status(404).json({ error: "Schedule block not found" });
      return;
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error("[event-api] Failed to update schedule block:", err);
    res.status(500).json({ error: "Failed to update schedule block" });
  }
});

// DELETE /:id/schedule/:blockId — delete schedule block (cascades driver_plans)
eventRouter.delete("/:id/schedule/:blockId", async (req: Request<BlockParams>, res) => {
  const eventId = parseInt(req.params.id, 10);
  const blockId = parseInt(req.params.blockId, 10);
  if (isNaN(eventId) || isNaN(blockId)) {
    res.status(400).json({ error: "Invalid IDs" });
    return;
  }

  try {
    const result = await pool.query(
      "DELETE FROM schedule_blocks WHERE id = $1 AND event_id = $2",
      [blockId, eventId]
    );
    if (result.rowCount === 0) {
      res.status(404).json({ error: "Schedule block not found" });
      return;
    }
    res.json({ status: "deleted" });
  } catch (err) {
    console.error("[event-api] Failed to delete schedule block:", err);
    res.status(500).json({ error: "Failed to delete schedule block" });
  }
});

// ── Driver Plans ──────────────────────────────────────

// POST /:id/schedule/:blockId/drivers — add driver plan
eventRouter.post("/:id/schedule/:blockId/drivers", async (req: Request<BlockParams>, res) => {
  const eventId = parseInt(req.params.id, 10);
  const blockId = parseInt(req.params.blockId, 10);
  if (isNaN(eventId) || isNaN(blockId)) {
    res.status(400).json({ error: "Invalid IDs" });
    return;
  }

  const { driverId, stintOrder, plannedLaps, notes } = req.body as {
    driverId?: number;
    stintOrder?: number;
    plannedLaps?: number | null;
    notes?: string;
  };

  if (driverId === undefined || stintOrder === undefined) {
    res.status(400).json({ error: "Missing required fields: driverId, stintOrder" });
    return;
  }

  try {
    const result = await pool.query(
      `INSERT INTO driver_plans (event_id, schedule_block_id, driver_id, stint_order, planned_laps, notes)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [eventId, blockId, driverId, stintOrder, plannedLaps ?? null, notes?.trim() ?? null]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error("[event-api] Failed to create driver plan:", err);
    res.status(500).json({ error: "Failed to create driver plan" });
  }
});

// PUT /:id/schedule/:blockId/drivers/:planId — update driver plan
eventRouter.put(
  "/:id/schedule/:blockId/drivers/:planId",
  async (req: Request<PlanParams>, res) => {
    const eventId = parseInt(req.params.id, 10);
    const blockId = parseInt(req.params.blockId, 10);
    const planId = parseInt(req.params.planId, 10);
    if (isNaN(eventId) || isNaN(blockId) || isNaN(planId)) {
      res.status(400).json({ error: "Invalid IDs" });
      return;
    }

    const { driverId, stintOrder, plannedLaps, notes } = req.body as {
      driverId?: number;
      stintOrder?: number;
      plannedLaps?: number | null;
      notes?: string | null;
    };

    const setClauses: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (driverId !== undefined) { setClauses.push(`driver_id = $${idx++}`); values.push(driverId); }
    if (stintOrder !== undefined) { setClauses.push(`stint_order = $${idx++}`); values.push(stintOrder); }
    if (plannedLaps !== undefined) { setClauses.push(`planned_laps = $${idx++}`); values.push(plannedLaps); }
    if (notes !== undefined) { setClauses.push(`notes = $${idx++}`); values.push(notes); }

    if (setClauses.length === 0) {
      res.status(400).json({ error: "No fields to update" });
      return;
    }

    values.push(planId, blockId, eventId);

    try {
      const result = await pool.query(
        `UPDATE driver_plans SET ${setClauses.join(", ")}
         WHERE id = $${idx++} AND schedule_block_id = $${idx++} AND event_id = $${idx}
         RETURNING *`,
        values
      );
      if (result.rows.length === 0) {
        res.status(404).json({ error: "Driver plan not found" });
        return;
      }
      res.json(result.rows[0]);
    } catch (err) {
      console.error("[event-api] Failed to update driver plan:", err);
      res.status(500).json({ error: "Failed to update driver plan" });
    }
  }
);

// DELETE /:id/schedule/:blockId/drivers/:planId — delete driver plan
eventRouter.delete(
  "/:id/schedule/:blockId/drivers/:planId",
  async (req: Request<PlanParams>, res) => {
    const eventId = parseInt(req.params.id, 10);
    const blockId = parseInt(req.params.blockId, 10);
    const planId = parseInt(req.params.planId, 10);
    if (isNaN(eventId) || isNaN(blockId) || isNaN(planId)) {
      res.status(400).json({ error: "Invalid IDs" });
      return;
    }

    try {
      const result = await pool.query(
        "DELETE FROM driver_plans WHERE id = $1 AND schedule_block_id = $2 AND event_id = $3",
        [planId, blockId, eventId]
      );
      if (result.rowCount === 0) {
        res.status(404).json({ error: "Driver plan not found" });
        return;
      }
      res.json({ status: "deleted" });
    } catch (err) {
      console.error("[event-api] Failed to delete driver plan:", err);
      res.status(500).json({ error: "Failed to delete driver plan" });
    }
  }
);

// ── Event-Session Linking ─────────────────────────────

// POST /:id/sessions — link session to event
eventRouter.post("/:id/sessions", async (req: Request<EventParams>, res) => {
  const eventId = parseInt(req.params.id, 10);
  if (isNaN(eventId)) {
    res.status(400).json({ error: "Invalid event ID" });
    return;
  }

  const { sessionId, sortOrder } = req.body as {
    sessionId?: number;
    sortOrder?: number;
  };

  if (sessionId === undefined) {
    res.status(400).json({ error: "Missing required field: sessionId" });
    return;
  }

  try {
    const result = await pool.query(
      `INSERT INTO event_sessions (event_id, session_id, sort_order)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [eventId, sessionId, sortOrder ?? 0]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err instanceof Error && "code" in err && (err as Record<string, unknown>).code === "23505") {
      res.status(409).json({ error: "Session already linked to this event" });
      return;
    }
    console.error("[event-api] Failed to link session:", err);
    res.status(500).json({ error: "Failed to link session" });
  }
});

// DELETE /:id/sessions/:sessionId — unlink session from event
eventRouter.delete(
  "/:id/sessions/:sessionId",
  async (req: Request<SessionLinkParams>, res) => {
    const eventId = parseInt(req.params.id, 10);
    const sessionId = parseInt(req.params.sessionId, 10);
    if (isNaN(eventId) || isNaN(sessionId)) {
      res.status(400).json({ error: "Invalid IDs" });
      return;
    }

    try {
      const result = await pool.query(
        "DELETE FROM event_sessions WHERE event_id = $1 AND session_id = $2",
        [eventId, sessionId]
      );
      if (result.rowCount === 0) {
        res.status(404).json({ error: "Session link not found" });
        return;
      }
      res.json({ status: "unlinked" });
    } catch (err) {
      console.error("[event-api] Failed to unlink session:", err);
      res.status(500).json({ error: "Failed to unlink session" });
    }
  }
);

// ── Event Checklist ───────────────────────────────────
// IMPORTANT: /from-template must be registered BEFORE /:itemId

// POST /:id/checklist/from-template — populate checklist from template
eventRouter.post(
  "/:id/checklist/from-template",
  async (req: Request<EventParams>, res) => {
    const eventId = parseInt(req.params.id, 10);
    if (isNaN(eventId)) {
      res.status(400).json({ error: "Invalid event ID" });
      return;
    }

    const { templateId } = req.body as { templateId?: number };
    if (templateId === undefined) {
      res.status(400).json({ error: "Missing required field: templateId" });
      return;
    }

    try {
      // Verify template exists
      const templateResult = await pool.query(
        "SELECT id FROM checklist_templates WHERE id = $1",
        [templateId]
      );
      if (templateResult.rows.length === 0) {
        res.status(404).json({ error: "Template not found" });
        return;
      }

      // Get template items
      const itemsResult = await pool.query(
        "SELECT label, category, sort_order FROM checklist_template_items WHERE template_id = $1 ORDER BY sort_order",
        [templateId]
      );

      // Insert each item into event_checklist_items
      const insertedRows = [];
      for (const item of itemsResult.rows) {
        const result = await pool.query(
          `INSERT INTO event_checklist_items (event_id, label, category, sort_order, source_template_id)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING *`,
          [eventId, item.label, item.category, item.sort_order, templateId]
        );
        insertedRows.push(result.rows[0]);
      }

      res.status(201).json({ items: insertedRows });
    } catch (err) {
      console.error("[event-api] Failed to populate from template:", err);
      res.status(500).json({ error: "Failed to populate from template" });
    }
  }
);

// POST /:id/checklist — add checklist item
eventRouter.post("/:id/checklist", async (req: Request<EventParams>, res) => {
  const eventId = parseInt(req.params.id, 10);
  if (isNaN(eventId)) {
    res.status(400).json({ error: "Invalid event ID" });
    return;
  }

  const { label, category, sortOrder } = req.body as {
    label?: string;
    category?: string;
    sortOrder?: number;
  };

  if (!label) {
    res.status(400).json({ error: "Missing required field: label" });
    return;
  }

  try {
    const result = await pool.query(
      `INSERT INTO event_checklist_items (event_id, label, category, sort_order)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [eventId, label.trim(), category?.trim() ?? null, sortOrder ?? 0]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error("[event-api] Failed to add checklist item:", err);
    res.status(500).json({ error: "Failed to add checklist item" });
  }
});

// PUT /:id/checklist/:itemId — update/check checklist item
eventRouter.put(
  "/:id/checklist/:itemId",
  async (req: Request<ChecklistItemParams>, res) => {
    const eventId = parseInt(req.params.id, 10);
    const itemId = parseInt(req.params.itemId, 10);
    if (isNaN(eventId) || isNaN(itemId)) {
      res.status(400).json({ error: "Invalid IDs" });
      return;
    }

    const { label, category, checked, checkedBy, sortOrder } = req.body as {
      label?: string;
      category?: string | null;
      checked?: boolean;
      checkedBy?: string | null;
      sortOrder?: number;
    };

    const setClauses: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (label !== undefined) { setClauses.push(`label = $${idx++}`); values.push(label.trim()); }
    if (category !== undefined) { setClauses.push(`category = $${idx++}`); values.push(category); }
    if (checked !== undefined) {
      setClauses.push(`checked = $${idx++}`);
      values.push(checked);
      if (checked) {
        setClauses.push(`checked_at = NOW()`);
      } else {
        setClauses.push(`checked_at = NULL`);
      }
    }
    if (checkedBy !== undefined) { setClauses.push(`checked_by = $${idx++}`); values.push(checkedBy); }
    if (sortOrder !== undefined) { setClauses.push(`sort_order = $${idx++}`); values.push(sortOrder); }

    if (setClauses.length === 0) {
      res.status(400).json({ error: "No fields to update" });
      return;
    }

    values.push(itemId, eventId);

    try {
      const result = await pool.query(
        `UPDATE event_checklist_items SET ${setClauses.join(", ")}
         WHERE id = $${idx++} AND event_id = $${idx}
         RETURNING *`,
        values
      );
      if (result.rows.length === 0) {
        res.status(404).json({ error: "Checklist item not found" });
        return;
      }
      res.json(result.rows[0]);
    } catch (err) {
      console.error("[event-api] Failed to update checklist item:", err);
      res.status(500).json({ error: "Failed to update checklist item" });
    }
  }
);

// DELETE /:id/checklist/:itemId — remove checklist item
eventRouter.delete(
  "/:id/checklist/:itemId",
  async (req: Request<ChecklistItemParams>, res) => {
    const eventId = parseInt(req.params.id, 10);
    const itemId = parseInt(req.params.itemId, 10);
    if (isNaN(eventId) || isNaN(itemId)) {
      res.status(400).json({ error: "Invalid IDs" });
      return;
    }

    try {
      const result = await pool.query(
        "DELETE FROM event_checklist_items WHERE id = $1 AND event_id = $2",
        [itemId, eventId]
      );
      if (result.rowCount === 0) {
        res.status(404).json({ error: "Checklist item not found" });
        return;
      }
      res.json({ status: "deleted" });
    } catch (err) {
      console.error("[event-api] Failed to delete checklist item:", err);
      res.status(500).json({ error: "Failed to delete checklist item" });
    }
  }
);
