import { Router, type Router as RouterType, type Request } from "express";
import { pool } from "./db.js";

type SessionParams = { id: string };

export function createSectorRouter(): RouterType {
  const router = Router({ mergeParams: true });

  // POST / — compute sectors from GPS traces
  router.post("/", async (req: Request<SessionParams>, res) => {
    const sessionId = parseInt(req.params.id, 10);
    if (isNaN(sessionId)) {
      res.status(400).json({ error: "Invalid session ID" });
      return;
    }

    const { sectorCount } = req.body as { sectorCount?: number };

    try {
      // Load all laps with GPS traces
      const lapResult = await pool.query(
        `SELECT id, lap_number, duration_ms, gps_trace
         FROM laps
         WHERE session_id = $1 AND gps_trace IS NOT NULL
         ORDER BY lap_number ASC`,
        [sessionId]
      );

      if (lapResult.rows.length === 0) {
        res.status(400).json({ error: "No laps with GPS traces found for this session" });
        return;
      }

      // Find best lap with GPS data
      let bestLap = lapResult.rows[0];
      for (const lap of lapResult.rows) {
        if (lap.duration_ms < bestLap.duration_ms) {
          bestLap = lap;
        }
      }

      const trace: Array<{ lat: number; lng: number; alt: number | null; speed: number | null; ts: number }> =
        typeof bestLap.gps_trace === "string" ? JSON.parse(bestLap.gps_trace) : bestLap.gps_trace;

      if (!trace || trace.length < 10) {
        res.status(400).json({ error: "Best lap GPS trace too short for sector detection" });
        return;
      }

      // Compute headings between consecutive points
      const headings: number[] = [];
      for (let i = 1; i < trace.length; i++) {
        const dLat = trace[i].lat - trace[i - 1].lat;
        const dLng = trace[i].lng - trace[i - 1].lng;
        headings.push(Math.atan2(dLng, dLat) * (180 / Math.PI));
      }

      // Smooth headings with 5-point moving average
      const smoothed: number[] = [];
      const window = 5;
      for (let i = 0; i < headings.length; i++) {
        const start = Math.max(0, i - Math.floor(window / 2));
        const end = Math.min(headings.length, i + Math.ceil(window / 2));
        let sum = 0;
        for (let j = start; j < end; j++) sum += headings[j];
        smoothed.push(sum / (end - start));
      }

      // Compute heading change rate (absolute)
      const changeRate: number[] = [];
      for (let i = 1; i < smoothed.length; i++) {
        let diff = Math.abs(smoothed[i] - smoothed[i - 1]);
        if (diff > 180) diff = 360 - diff;
        changeRate.push(diff);
      }

      // Find peaks in heading change rate (corners)
      // A peak is a local maximum above the mean + 1 stddev
      const mean = changeRate.reduce((a, b) => a + b, 0) / changeRate.length;
      const stddev = Math.sqrt(
        changeRate.reduce((sum, v) => sum + (v - mean) ** 2, 0) / changeRate.length
      );
      const threshold = mean + stddev;

      const peaks: number[] = []; // indices into changeRate
      for (let i = 1; i < changeRate.length - 1; i++) {
        if (
          changeRate[i] > threshold &&
          changeRate[i] >= changeRate[i - 1] &&
          changeRate[i] >= changeRate[i + 1]
        ) {
          peaks.push(i);
        }
      }

      // Cluster peaks that are close together (within ~5 points)
      const clusters: number[][] = [];
      let currentCluster: number[] = [];
      for (const peak of peaks) {
        if (currentCluster.length === 0 || peak - currentCluster[currentCluster.length - 1] <= 5) {
          currentCluster.push(peak);
        } else {
          clusters.push(currentCluster);
          currentCluster = [peak];
        }
      }
      if (currentCluster.length > 0) clusters.push(currentCluster);

      // Cluster centers
      const clusterCenters = clusters.map(
        (c) => Math.round(c.reduce((a, b) => a + b, 0) / c.length)
      );

      // Determine sector count
      const numSectors = sectorCount ?? Math.max(3, Math.min(6, Math.floor(clusterCenters.length / 2)));

      // Find the N-1 largest gaps between cluster centers as sector boundaries
      if (clusterCenters.length < 2) {
        // Not enough structure — use equal-time sectors
        const sectorDuration = Math.floor(bestLap.duration_ms / numSectors);

        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query("DELETE FROM sectors WHERE session_id = $1", [sessionId]);

          for (const lap of lapResult.rows) {
            for (let s = 0; s < numSectors; s++) {
              const startMs = s * sectorDuration;
              const endMs = s === numSectors - 1 ? lap.duration_ms : (s + 1) * sectorDuration;
              await client.query(
                `INSERT INTO sectors (session_id, lap_id, sector_num, start_ms, end_ms, duration_ms)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 ON CONFLICT (lap_id, sector_num) DO UPDATE SET
                   start_ms = EXCLUDED.start_ms, end_ms = EXCLUDED.end_ms, duration_ms = EXCLUDED.duration_ms`,
                [sessionId, lap.id, s + 1, startMs, endMs, endMs - startMs]
              );
            }
          }

          await client.query("COMMIT");
        } catch (err) {
          await client.query("ROLLBACK");
          throw err;
        } finally {
          client.release();
        }
      } else {
        // Find gaps between consecutive cluster centers
        const gaps: Array<{ index: number; size: number }> = [];
        for (let i = 1; i < clusterCenters.length; i++) {
          gaps.push({ index: i, size: clusterCenters[i] - clusterCenters[i - 1] });
        }
        gaps.sort((a, b) => b.size - a.size);

        // Take top N-1 gaps as sector boundaries
        const boundaryIndices = gaps
          .slice(0, numSectors - 1)
          .map((g) => g.index)
          .sort((a, b) => a - b);

        // Convert boundary indices to fractional positions along trace
        const traceLen = trace.length;
        const boundaryFractions = boundaryIndices.map(
          (idx) => (clusterCenters[idx] + 1) / traceLen // +1 because changeRate is offset by 1
        );

        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query("DELETE FROM sectors WHERE session_id = $1", [sessionId]);

          for (const lap of lapResult.rows) {
            const lapDuration = lap.duration_ms;
            const boundaries = [0, ...boundaryFractions.map((f) => Math.round(f * lapDuration)), lapDuration];

            for (let s = 0; s < boundaries.length - 1; s++) {
              const startMs = boundaries[s];
              const endMs = boundaries[s + 1];
              await client.query(
                `INSERT INTO sectors (session_id, lap_id, sector_num, start_ms, end_ms, duration_ms)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 ON CONFLICT (lap_id, sector_num) DO UPDATE SET
                   start_ms = EXCLUDED.start_ms, end_ms = EXCLUDED.end_ms, duration_ms = EXCLUDED.duration_ms`,
                [sessionId, lap.id, s + 1, startMs, endMs, endMs - startMs]
              );
            }
          }

          await client.query("COMMIT");
        } catch (err) {
          await client.query("ROLLBACK");
          throw err;
        } finally {
          client.release();
        }
      }

      // Return computed sectors
      const result = await pool.query(
        `SELECT lap_id, sector_num, start_ms, end_ms, duration_ms
         FROM sectors WHERE session_id = $1
         ORDER BY lap_id, sector_num`,
        [sessionId]
      );

      // Group by lap_id
      const sectors: Record<number, Array<{ sector_num: number; start_ms: number; end_ms: number; duration_ms: number }>> = {};
      for (const row of result.rows) {
        const lapId = row.lap_id as number;
        if (!sectors[lapId]) sectors[lapId] = [];
        sectors[lapId].push({
          sector_num: row.sector_num,
          start_ms: Number(row.start_ms),
          end_ms: Number(row.end_ms),
          duration_ms: row.duration_ms,
        });
      }

      res.json({ sectors, sectorCount: numSectors });
    } catch (err) {
      console.error("[sector-api] Failed to compute sectors:", err);
      res.status(500).json({ error: "Failed to compute sectors" });
    }
  });

  // GET / — retrieve stored sectors
  router.get("/", async (req: Request<SessionParams>, res) => {
    const sessionId = parseInt(req.params.id, 10);
    if (isNaN(sessionId)) {
      res.status(400).json({ error: "Invalid session ID" });
      return;
    }

    try {
      const result = await pool.query(
        `SELECT lap_id, sector_num, start_ms, end_ms, duration_ms
         FROM sectors WHERE session_id = $1
         ORDER BY lap_id, sector_num`,
        [sessionId]
      );

      const sectors: Record<number, Array<{ sector_num: number; start_ms: number; end_ms: number; duration_ms: number }>> = {};
      for (const row of result.rows) {
        const lapId = row.lap_id as number;
        if (!sectors[lapId]) sectors[lapId] = [];
        sectors[lapId].push({
          sector_num: row.sector_num,
          start_ms: Number(row.start_ms),
          end_ms: Number(row.end_ms),
          duration_ms: row.duration_ms,
        });
      }

      res.json({ sectors });
    } catch (err) {
      console.error("[sector-api] Failed to fetch sectors:", err);
      res.status(500).json({ error: "Failed to fetch sectors" });
    }
  });

  return router;
}
