import { Router, type Router as RouterType, type Request } from "express";
import { pool } from "./db.js";

type TemplateParams = { id: string };
type TemplateItemParams = { id: string; itemId: string };

export const checklistTemplateRouter: RouterType = Router();

// GET / — list all templates
checklistTemplateRouter.get("/", async (req, res) => {
  try {
    const limitParam = parseInt(req.query.limit as string, 10);
    const offsetParam = parseInt(req.query.offset as string, 10);
    const limit = Math.min(Math.max(limitParam || 100, 1), 1000);
    const offset = Math.max(offsetParam || 0, 0);

    const result = await pool.query(
      "SELECT * FROM checklist_templates ORDER BY name LIMIT $1 OFFSET $2",
      [limit, offset]
    );
    res.json({ templates: result.rows });
  } catch (err) {
    console.error("[checklist-api] Failed to list templates:", err);
    res.status(500).json({ error: "Failed to list templates" });
  }
});

// POST / — create template
checklistTemplateRouter.post("/", async (req, res) => {
  const { name } = req.body as { name?: string };
  if (!name || typeof name !== "string" || name.trim().length === 0) {
    res.status(400).json({ error: "Missing or empty 'name'" });
    return;
  }

  try {
    const result = await pool.query(
      "INSERT INTO checklist_templates (name) VALUES ($1) RETURNING *",
      [name.trim()]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err instanceof Error && "code" in err && (err as Record<string, unknown>).code === "23505") {
      res.status(409).json({ error: "Template with this name already exists" });
      return;
    }
    console.error("[checklist-api] Failed to create template:", err);
    res.status(500).json({ error: "Failed to create template" });
  }
});

// GET /:id — get template with items
checklistTemplateRouter.get("/:id", async (req: Request<TemplateParams>, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid template ID" });
    return;
  }

  try {
    const templateResult = await pool.query(
      "SELECT * FROM checklist_templates WHERE id = $1",
      [id]
    );
    if (templateResult.rows.length === 0) {
      res.status(404).json({ error: "Template not found" });
      return;
    }

    const itemsResult = await pool.query(
      "SELECT * FROM checklist_template_items WHERE template_id = $1 ORDER BY sort_order",
      [id]
    );

    res.json({ ...templateResult.rows[0], items: itemsResult.rows });
  } catch (err) {
    console.error("[checklist-api] Failed to get template:", err);
    res.status(500).json({ error: "Failed to get template" });
  }
});

// PUT /:id — update template name
checklistTemplateRouter.put("/:id", async (req: Request<TemplateParams>, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid template ID" });
    return;
  }

  const { name } = req.body as { name?: string };
  if (!name || typeof name !== "string" || name.trim().length === 0) {
    res.status(400).json({ error: "Missing or empty 'name'" });
    return;
  }

  try {
    const result = await pool.query(
      "UPDATE checklist_templates SET name = $1 WHERE id = $2 RETURNING *",
      [name.trim(), id]
    );
    if (result.rows.length === 0) {
      res.status(404).json({ error: "Template not found" });
      return;
    }
    res.json(result.rows[0]);
  } catch (err) {
    if (err instanceof Error && "code" in err && (err as Record<string, unknown>).code === "23505") {
      res.status(409).json({ error: "Template with this name already exists" });
      return;
    }
    console.error("[checklist-api] Failed to update template:", err);
    res.status(500).json({ error: "Failed to update template" });
  }
});

// DELETE /:id — delete template (cascades items)
checklistTemplateRouter.delete("/:id", async (req: Request<TemplateParams>, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid template ID" });
    return;
  }

  try {
    const result = await pool.query(
      "DELETE FROM checklist_templates WHERE id = $1",
      [id]
    );
    if (result.rowCount === 0) {
      res.status(404).json({ error: "Template not found" });
      return;
    }
    res.json({ status: "deleted" });
  } catch (err) {
    console.error("[checklist-api] Failed to delete template:", err);
    res.status(500).json({ error: "Failed to delete template" });
  }
});

// ── Template Items ────────────────────────────────────

// POST /:id/items — add item to template
checklistTemplateRouter.post("/:id/items", async (req: Request<TemplateParams>, res) => {
  const templateId = parseInt(req.params.id, 10);
  if (isNaN(templateId)) {
    res.status(400).json({ error: "Invalid template ID" });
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
      `INSERT INTO checklist_template_items (template_id, label, category, sort_order)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [templateId, label.trim(), category?.trim() ?? null, sortOrder ?? 0]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error("[checklist-api] Failed to add template item:", err);
    res.status(500).json({ error: "Failed to add template item" });
  }
});

// PUT /:id/items/:itemId — update template item
checklistTemplateRouter.put(
  "/:id/items/:itemId",
  async (req: Request<TemplateItemParams>, res) => {
    const templateId = parseInt(req.params.id, 10);
    const itemId = parseInt(req.params.itemId, 10);
    if (isNaN(templateId) || isNaN(itemId)) {
      res.status(400).json({ error: "Invalid IDs" });
      return;
    }

    const { label, category, sortOrder } = req.body as {
      label?: string;
      category?: string | null;
      sortOrder?: number;
    };

    const setClauses: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (label !== undefined) { setClauses.push(`label = $${idx++}`); values.push(label.trim()); }
    if (category !== undefined) { setClauses.push(`category = $${idx++}`); values.push(category); }
    if (sortOrder !== undefined) { setClauses.push(`sort_order = $${idx++}`); values.push(sortOrder); }

    if (setClauses.length === 0) {
      res.status(400).json({ error: "No fields to update" });
      return;
    }

    values.push(itemId, templateId);

    try {
      const result = await pool.query(
        `UPDATE checklist_template_items SET ${setClauses.join(", ")}
         WHERE id = $${idx++} AND template_id = $${idx}
         RETURNING *`,
        values
      );
      if (result.rows.length === 0) {
        res.status(404).json({ error: "Template item not found" });
        return;
      }
      res.json(result.rows[0]);
    } catch (err) {
      console.error("[checklist-api] Failed to update template item:", err);
      res.status(500).json({ error: "Failed to update template item" });
    }
  }
);

// DELETE /:id/items/:itemId — delete template item
checklistTemplateRouter.delete(
  "/:id/items/:itemId",
  async (req: Request<TemplateItemParams>, res) => {
    const templateId = parseInt(req.params.id, 10);
    const itemId = parseInt(req.params.itemId, 10);
    if (isNaN(templateId) || isNaN(itemId)) {
      res.status(400).json({ error: "Invalid IDs" });
      return;
    }

    try {
      const result = await pool.query(
        "DELETE FROM checklist_template_items WHERE id = $1 AND template_id = $2",
        [itemId, templateId]
      );
      if (result.rowCount === 0) {
        res.status(404).json({ error: "Template item not found" });
        return;
      }
      res.json({ status: "deleted" });
    } catch (err) {
      console.error("[checklist-api] Failed to delete template item:", err);
      res.status(500).json({ error: "Failed to delete template item" });
    }
  }
);
