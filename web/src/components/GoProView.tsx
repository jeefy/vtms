import { useEffect, useRef, useState } from "react";
import { GoProControls } from "./GoProControls";
import type { GoProState, GoProPreset } from "../types/gopro";

interface GoProViewProps extends GoProState {
  webrtcUrl: string;
  onToggleRecord: () => void;
  onSetPreset: (preset: GoProPreset) => void;
}

/**
 * Negotiate a WHEP session with MediaMTX.
 * Posts a local SDP offer to the WHEP endpoint and applies the remote answer.
 */
async function startWhepSession(
  pc: RTCPeerConnection,
  whepUrl: string,
  signal: AbortSignal,
): Promise<void> {
  // Add a recvonly transceiver so the offer includes a media section
  pc.addTransceiver("video", { direction: "recvonly" });
  pc.addTransceiver("audio", { direction: "recvonly" });

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);

  // Wait for ICE gathering to complete (or use trickle-ice later)
  await new Promise<void>((resolve) => {
    if (pc.iceGatheringState === "complete") {
      resolve();
    } else {
      const check = () => {
        if (pc.iceGatheringState === "complete") {
          pc.removeEventListener("icegatheringstatechange", check);
          resolve();
        }
      };
      pc.addEventListener("icegatheringstatechange", check);
    }
  });

  const res = await fetch(whepUrl, {
    method: "POST",
    headers: { "Content-Type": "application/sdp" },
    body: pc.localDescription!.sdp,
    signal,
  });

  if (!res.ok) {
    throw new Error(`WHEP ${res.status}: ${await res.text()}`);
  }

  const answerSdp = await res.text();
  await pc.setRemoteDescription({ type: "answer", sdp: answerSdp });
}

export function GoProView({
  webrtcUrl,
  connectionStatus,
  isRecording,
  activePreset,
  batteryPercent,
  remainingStorageGB,
  onToggleRecord,
  onSetPreset,
}: GoProViewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [streamState, setStreamState] = useState<"loading" | "playing" | "error">("loading");

  useEffect(() => {
    if (connectionStatus !== "connected" || !webrtcUrl) return;

    const abort = new AbortController();
    const pc = new RTCPeerConnection();
    let mounted = true;

    setStreamState("loading");

    pc.ontrack = (ev) => {
      if (videoRef.current && ev.streams[0]) {
        videoRef.current.srcObject = ev.streams[0];
      }
    };

    pc.onconnectionstatechange = () => {
      if (!mounted) return;
      if (pc.connectionState === "connected") setStreamState("playing");
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
        setStreamState("error");
      }
    };

    startWhepSession(pc, webrtcUrl, abort.signal).catch((err) => {
      if (mounted && !abort.signal.aborted) {
        console.error("[GoProView] WHEP session failed:", err);
        setStreamState("error");
      }
    });

    return () => {
      mounted = false;
      abort.abort();
      pc.close();
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };
  }, [webrtcUrl, connectionStatus]);

  if (connectionStatus !== "connected") {
    const message =
      connectionStatus === "connecting"
        ? "Connecting to GoPro..."
        : connectionStatus === "error"
          ? "GoPro Communication Error"
          : "No Camera Connected";
    return (
      <div className="gopro-view gopro-disconnected">
        <div className="gopro-placeholder">
          <span className="gopro-placeholder-icon">CAM</span>
          <span className="gopro-placeholder-text">{message}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="gopro-view">
      {streamState === "loading" && (
        <div className="gopro-placeholder">
          <span className="gopro-placeholder-text">Connecting to stream...</span>
        </div>
      )}
      {streamState === "error" && (
        <div className="gopro-placeholder">
          <span className="gopro-placeholder-icon">CAM</span>
          <span className="gopro-placeholder-text">Stream unavailable</span>
        </div>
      )}
      <video
        ref={videoRef}
        className="gopro-video"
        autoPlay
        playsInline
        muted
        style={{ display: streamState === "playing" ? "block" : "none" }}
      />
      <GoProControls
        isRecording={isRecording}
        activePreset={activePreset}
        batteryPercent={batteryPercent}
        remainingStorageGB={remainingStorageGB}
        onToggleRecord={onToggleRecord}
        onSetPreset={onSetPreset}
      />
    </div>
  );
}
