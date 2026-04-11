import { useState, useEffect, useCallback, useRef } from "react";
import { useMqttContext } from "../contexts/MqttContext";
import type { GoProState, GoProPreset } from "../types/gopro";

/**
 * MQTT-based GoPro status hook.
 *
 * Subscribes to:
 *   {topicPrefix}gopro/status  — JSON { connected, battery, recording, preset, storage_gb }
 *
 * Publishes commands to:
 *   {topicPrefix}gopro/cmd/shutter   — "start" | "stop"
 *   {topicPrefix}gopro/cmd/preset    — "video" | "photo" | "timelapse"
 */
export function useGoPro(topicPrefix: string) {
  const { subscribe, publish } = useMqttContext();

  const [state, setState] = useState<GoProState>({
    connectionStatus: "disconnected",
    isRecording: false,
    activePreset: "video",
    batteryPercent: null,
    remainingStorageGB: null,
  });

  const stateRef = useRef(state);
  stateRef.current = state;

  const statusTopic = `${topicPrefix}gopro/status`;
  const cmdPrefix = `${topicPrefix}gopro/cmd/`;

  useEffect(() => {
    const unsub = subscribe((topic, payload) => {
      if (topic !== statusTopic) return;

      try {
        const data = JSON.parse(payload) as {
          connected?: boolean;
          battery?: number | null;
          recording?: boolean;
          preset?: string;
          storage_gb?: number | null;
        };

        const preset: GoProPreset =
          data.preset === "photo"
            ? "photo"
            : data.preset === "timelapse"
              ? "timelapse"
              : "video";

        setState({
          connectionStatus: data.connected ? "connected" : "disconnected",
          isRecording: data.recording ?? false,
          activePreset: preset,
          batteryPercent: data.battery ?? null,
          remainingStorageGB:
            data.storage_gb != null
              ? Math.round(data.storage_gb * 10) / 10
              : null,
        });
      } catch {
        // Ignore malformed payloads
      }
    });

    return unsub;
  }, [subscribe, statusTopic]);

  const toggleRecord = useCallback(() => {
    const action = stateRef.current.isRecording ? "stop" : "start";
    publish(`${cmdPrefix}shutter`, action);
    // Optimistic update — will be corrected by next status message
    setState((prev) => ({ ...prev, isRecording: !prev.isRecording }));
  }, [publish, cmdPrefix]);

  const setPreset = useCallback(
    (preset: GoProPreset) => {
      publish(`${cmdPrefix}preset`, preset);
      // Optimistic update
      setState((prev) => ({ ...prev, activePreset: preset }));
    },
    [publish, cmdPrefix],
  );

  return { ...state, toggleRecord, setPreset };
}
