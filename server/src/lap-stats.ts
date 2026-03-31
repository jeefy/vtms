import { pool } from "./db.js";

/**
 * The "clean lap stats" CTE:
 *  1. Skip the out-lap (first lap)
 *  2. Remove outliers beyond ±2 σ
 *  3. Return aggregate stats over the remaining laps
 */
const CLEAN_LAP_STATS_SQL = `
WITH filtered AS (
  SELECT duration_ms,
         ROW_NUMBER() OVER (ORDER BY lap_number) as rn
  FROM laps WHERE session_id = $1
),
no_outlap AS (
  SELECT duration_ms FROM filtered WHERE rn > 1
),
stats AS (
  SELECT AVG(duration_ms) as avg_ms, STDDEV(duration_ms) as stddev_ms
  FROM no_outlap
),
clean AS (
  SELECT n.duration_ms FROM no_outlap n, stats s
  WHERE s.stddev_ms IS NULL
     OR n.duration_ms BETWEEN s.avg_ms - 2*s.stddev_ms AND s.avg_ms + 2*s.stddev_ms
)
SELECT COUNT(*)::integer as lap_count,
       MIN(duration_ms) as best_ms,
       AVG(duration_ms)::integer as avg_ms,
       PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY duration_ms)::integer as median_ms,
       STDDEV(duration_ms)::integer as stddev_ms
FROM clean
`;

export interface LapStats {
  lap_count: number;
  best_ms: number | null;
  avg_ms: number | null;
  median_ms: number | null;
  stddev_ms: number | null;
}

const EMPTY_STATS: LapStats = {
  lap_count: 0,
  best_ms: null,
  avg_ms: null,
  median_ms: null,
  stddev_ms: null,
};

/**
 * Compute filtered (clean) lap statistics for a session.
 * Skips the first lap (out-lap) and removes ±2σ outliers.
 */
export async function computeLapStats(sessionId: number): Promise<LapStats> {
  const result = await pool.query(CLEAN_LAP_STATS_SQL, [sessionId]);
  return (result.rows[0] as LapStats) ?? EMPTY_STATS;
}

/** The raw SQL for inlining in larger queries (e.g. the report endpoint). */
export { CLEAN_LAP_STATS_SQL };
