import type { Request, Response, NextFunction } from "express";

/**
 * Optional API-key authentication middleware.
 *
 * When VTMS_API_KEY is set in the environment, every request must present
 * a matching key via the `Authorization: Bearer <key>` header or the
 * `?apiKey=<key>` query parameter.
 *
 * When the env var is unset the middleware is a no-op — convenient for
 * local development while still protecting deployed instances.
 */

const API_KEY = process.env.VTMS_API_KEY ?? "";

export function requireApiKey(req: Request, res: Response, next: NextFunction): void {
  // No key configured → allow all traffic (dev mode)
  if (API_KEY.length === 0) {
    next();
    return;
  }

  const bearer = req.headers.authorization?.startsWith("Bearer ")
    ? req.headers.authorization.slice(7)
    : undefined;
  const queryKey = typeof req.query.apiKey === "string" ? req.query.apiKey : undefined;
  const key = bearer ?? queryKey;

  if (key === API_KEY) {
    next();
    return;
  }

  res.status(401).json({ error: "Unauthorized" });
}
