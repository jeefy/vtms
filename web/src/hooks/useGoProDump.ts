import { useState, useCallback, useRef, useEffect } from "react";
import { useMqttContext } from "../contexts/MqttContext";

export type DumpStatus = "idle" | "transferring" | "preprocessing" | "cleaning" | "done" | "error";

export interface DumpProgress {
  file?: string;
  done?: number;
  total?: number;
  bytes?: number;
}

export interface DumpResult {
  copied?: number;
  skipped?: number;
  recordings?: number;
  gps_extracted?: number;
  gps_points?: number;
  deleted?: number;
  message?: string;
  error?: string;
}

export interface GoProDumpState {
  status: DumpStatus;
  progress: DumpProgress;
  result: DumpResult | null;
}

export function useGoProDump(topicPrefix: string): GoProDumpState {
  const [status, setStatus] = useState<DumpStatus>("idle");
  const [progress, setProgress] = useState<DumpProgress>({});
  const [result, setResult] = useState<DumpResult | null>(null);

  const prefixRef = useRef(topicPrefix);
  prefixRef.current = topicPrefix;

  const { subscribe } = useMqttContext();

  const handleMessage = useCallback((topic: string, payload: string) => {
    const prefix = prefixRef.current;
    const dumpPrefix = `${prefix}gopro/dump/`;

    if (!topic.startsWith(dumpPrefix)) return;

    const key = topic.slice(dumpPrefix.length);

    if (key === "status") {
      setStatus(payload as DumpStatus);
      if (payload === "idle") {
        setProgress({});
        setResult(null);
      }
    } else if (key === "progress") {
      try {
        const event = JSON.parse(payload);
        if (event.event === "file") {
          setProgress({
            file: event.file,
            done: event.done,
            total: event.total,
            bytes: event.bytes,
          });
        } else if (event.event === "stage_done") {
          setResult((prev) => ({ ...prev, ...event }));
        }
      } catch {
        // Ignore malformed
      }
    } else if (key === "result") {
      try {
        const data = JSON.parse(payload);
        setResult((prev) => ({ ...prev, ...data }));
      } catch {
        // Ignore
      }
    }
  }, []);

  useEffect(() => {
    return subscribe(handleMessage);
  }, [subscribe, handleMessage]);

  return { status, progress, result };
}
