import { useState, useCallback, useRef, useEffect } from "react";
import type { DeviceFirmware } from "../types/firmware";
import { useMqttContext } from "../contexts/MqttContext";

/**
 * Firmware status hook.
 *
 * Subscribes to the shared MQTT context and listens for retained
 * `{prefix}firmware/{deviceType}` messages published by ESP32 devices.
 * The payload is a plain SHA-256 hash string.
 *
 * Must be used inside an `<MqttProvider>`.
 */
export function useFirmware(topicPrefix: string) {
  const [devices, setDevices] = useState<DeviceFirmware[]>([]);
  const devicesRef = useRef<Map<string, DeviceFirmware>>(new Map());

  const prefixRef = useRef(topicPrefix);
  prefixRef.current = topicPrefix;

  const { subscribe } = useMqttContext();

  const handleMessage = useCallback((topic: string, payload: string) => {
    const prefix = prefixRef.current;
    const firmwarePrefix = `${prefix}firmware/`;

    if (!topic.startsWith(firmwarePrefix)) {
      return;
    }

    const deviceType = topic.slice(firmwarePrefix.length);
    if (!deviceType) {
      return;
    }

    const hash = payload.trim() || null;
    const entry: DeviceFirmware = {
      deviceType,
      hash,
      lastSeen: Date.now(),
    };

    devicesRef.current.set(deviceType, entry);
    setDevices(Array.from(devicesRef.current.values()));
  }, []);

  useEffect(() => {
    const unsubscribe = subscribe(handleMessage);
    return unsubscribe;
  }, [subscribe, handleMessage]);

  return { devices };
}
