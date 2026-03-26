import type { CameraStatus } from "../hooks/useCamera";

interface CameraViewProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  status: CameraStatus;
}

export function CameraView({ videoRef, status }: CameraViewProps) {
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
