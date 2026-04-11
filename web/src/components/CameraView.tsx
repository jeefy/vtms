import type { CameraStatus } from "../hooks/useCamera";

interface CameraViewProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  status: CameraStatus;
  mode: "webrtc" | "mjpeg";
  mjpegUrl: string;
}

export function CameraView({ videoRef, status, mode, mjpegUrl }: CameraViewProps) {
  // MJPEG mode: simple <img> tag
  if (mode === "mjpeg") {
    if (!mjpegUrl) {
      return (
        <div className="camera-view camera-disconnected">
          <div className="camera-placeholder">
            <span className="camera-placeholder-icon">CAM</span>
            <span className="camera-placeholder-text">No MJPEG URL Configured</span>
          </div>
        </div>
      );
    }
    return (
      <div className="camera-view">
        <img
          src={mjpegUrl}
          alt="Live camera"
          className="camera-video"
        />
      </div>
    );
  }

  // WebRTC mode: existing behavior
  if (status !== "connected" && status !== "connecting") {
    const message =
      status === "error"
        ? "Camera Connection Error"
        : "No Camera Connected";
    return (
      <div className="camera-view camera-disconnected">
        <div className="camera-placeholder">
          <span className="camera-placeholder-icon">CAM</span>
          <span className="camera-placeholder-text">{message}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="camera-view">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className="camera-video"
      />
      {status === "connecting" && (
        <div className="camera-overlay">
          <span className="camera-placeholder-text">Connecting...</span>
        </div>
      )}
    </div>
  );
}
