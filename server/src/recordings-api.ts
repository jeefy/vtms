import { Router, type Router as RouterType } from "express";
import { readdir, stat, unlink } from "fs/promises";
import { join, extname, basename } from "path";

const RECORDINGS_DIR = process.env.SDR_RECORDINGS_DIR ?? "/app/recordings";

export const recordingsRouter: RouterType = Router();

// GET / — list WAV recordings sorted by modification time (newest first)
recordingsRouter.get("/", async (_req, res) => {
  try {
    const entries = await readdir(RECORDINGS_DIR).catch(() => [] as string[]);
    const wavFiles = entries.filter(
      (f) => extname(f).toLowerCase() === ".wav"
    );

    const files = await Promise.all(
      wavFiles.map(async (name) => {
        const filePath = join(RECORDINGS_DIR, name);
        const info = await stat(filePath);
        return {
          name,
          size: info.size,
          modified: info.mtime.toISOString(),
        };
      })
    );

    files.sort(
      (a, b) =>
        new Date(b.modified).getTime() - new Date(a.modified).getTime()
    );

    res.json({ recordings: files });
  } catch (err) {
    console.error("[recordings-api] Failed to list recordings:", err);
    res.status(500).json({ error: "Failed to list recordings" });
  }
});

// GET /:filename — serve a WAV file for playback
recordingsRouter.get("/:filename", (req, res) => {
  const filename = basename(req.params.filename);

  if (extname(filename).toLowerCase() !== ".wav") {
    res.status(400).json({ error: "Only .wav files are served" });
    return;
  }

  // Prevent path traversal
  if (filename.includes("..") || filename.includes("/")) {
    res.status(400).json({ error: "Invalid filename" });
    return;
  }

  const filePath = join(RECORDINGS_DIR, filename);
  res.sendFile(filePath, {
    headers: { "Content-Type": "audio/wav" },
  });
});

// DELETE /:filename — delete a WAV recording
recordingsRouter.delete("/:filename", async (req, res) => {
  const filename = basename(req.params.filename);

  if (extname(filename).toLowerCase() !== ".wav") {
    res.status(400).json({ error: "Only .wav files can be deleted" });
    return;
  }

  if (filename.includes("..") || filename.includes("/")) {
    res.status(400).json({ error: "Invalid filename" });
    return;
  }

  try {
    await unlink(join(RECORDINGS_DIR, filename));
    res.json({ deleted: filename });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      res.status(404).json({ error: "File not found" });
    } else {
      console.error("[recordings-api] Failed to delete recording:", err);
      res.status(500).json({ error: "Failed to delete" });
    }
  }
});
