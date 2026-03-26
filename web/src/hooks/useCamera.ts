import { useEffect, useRef, useState, useCallback } from "react";

export type CameraStatus = "disconnected" | "connecting" | "connected" | "error";

const RETRY_INTERVAL = 5000;

export function useCamera(whepUrl: string) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const retryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [status, setStatus] = useState<CameraStatus>("disconnected");

  const connect = useCallback(async (signal: AbortSignal) => {
    // Clean up any existing connection
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }

    if (!whepUrl) {
      setStatus("disconnected");
      return;
    }

    setStatus("connecting");

    const pc = new RTCPeerConnection();
    pcRef.current = pc;

    pc.addTransceiver("video", { direction: "recvonly" });

    pc.ontrack = (event) => {
      if (videoRef.current && event.streams[0]) {
        videoRef.current.srcObject = event.streams[0];
      }
    };

    pc.onconnectionstatechange = () => {
      if (signal.aborted) return;
      switch (pc.connectionState) {
        case "connected":
          setStatus("connected");
          break;
        case "failed":
        case "disconnected":
          setStatus("error");
          // Schedule retry
          retryRef.current = setTimeout(() => {
            if (!signal.aborted) connect(signal);
          }, RETRY_INTERVAL);
          break;
      }
    };

    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      const res = await fetch(whepUrl, {
        method: "POST",
        headers: { "Content-Type": "application/sdp" },
        body: offer.sdp,
        signal,
      });

      if (!res.ok) throw new Error(`WHEP responded ${res.status}`);

      const answerSdp = await res.text();
      await pc.setRemoteDescription({ type: "answer", sdp: answerSdp });
    } catch {
      if (signal.aborted) return;
      setStatus("error");
      // Schedule retry
      retryRef.current = setTimeout(() => {
        if (!signal.aborted) connect(signal);
      }, RETRY_INTERVAL);
    }
  }, [whepUrl]);

  useEffect(() => {
    const controller = new AbortController();
    connect(controller.signal);

    return () => {
      controller.abort();
      if (retryRef.current) clearTimeout(retryRef.current);
      if (pcRef.current) {
        pcRef.current.close();
        pcRef.current = null;
      }
    };
  }, [connect]);

  return { videoRef, status };
}
