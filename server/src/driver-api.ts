import { Router, type Router as RouterType } from "express";
import { pool } from "./db.js";

export const driverRouter: RouterType = Router();

// GET / — list all drivers
driverRouter.get("/", async (_req, res) => {
  try {
    const result = await pool.query(
      "SELECT id, name, created_at FROM drivers ORDER BY name ASC"
    );
    res.json({ drivers: result.rows });
  } catch (err) {
    res.status(500).json({ error: "Failed to list drivers", detail: String(err) });
  }
});

// POST / — create driver
driverRouter.post("/", async (req, res) => {
  const { name } = req.body as { name?: string };
  if (!name || typeof name !== "string" || name.trim().length === 0) {
    res.status(400).json({ error: "Missing or empty 'name'" });
    return;
  }
  try {
    const result = await pool.query(
      "INSERT INTO drivers (name) VALUES ($1) RETURNING id, name, created_at",
      [name.trim()]
    );
    res.status(201).json(result.rows[0]);
  } catch (err: any) {
    if (err.code === "23505") {
      res.status(409).json({ error: "Driver already exists" });
      return;
    }
    res.status(500).json({ error: "Failed to create driver", detail: String(err) });
  }
});

// DELETE /:id — remove driver
driverRouter.delete("/:id", async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid driver ID" });
    return;
  }
  try {
    const result = await pool.query("DELETE FROM drivers WHERE id = $1", [id]);
    if (result.rowCount === 0) {
      res.status(404).json({ error: "Driver not found" });
      return;
    }
    res.json({ status: "deleted" });
  } catch (err) {
    res.status(500).json({ error: "Failed to delete driver", detail: String(err) });
  }
});
