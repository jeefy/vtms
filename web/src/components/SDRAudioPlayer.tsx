import { useCallback, useEffect, useRef, useState } from "react";

interface SDRAudioPlayerProps {
  /** WebSocket URL for the audio stream (e.g. "ws://localhost:9003") */
  wsUrl: string;
  /** Whether the SDR session is active */
  isActive: boolean;
  /** When false, gain node is zeroed for instant squelch muting */
  squelchOpen?: boolean;
}

/** PCM sample rate from the SDR audio WebSocket */
const SAMPLE_RATE = 48_000;
/** Schedule-ahead buffer (seconds) added when playback resets */
const SCHEDULE_AHEAD_S = 0.1;

/**
 * Web Audio API player for live PCM audio from the SDR WebSocket.
 *
 * Connects to the audio WebSocket when active, decodes float32 PCM
 * frames, and plays them through a GainNode for volume control.
 */
export function SDRAudioPlayer({ wsUrl, isActive, squelchOpen }: SDRAudioPlayerProps) {
  const [muted, setMuted] = useState(true);
  const [volume, setVolume] = useState(0.5);
  const [connected, setConnected] = useState(false);
  const [dropCount, setDropCount] = useState(0);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const nextTimeRef = useRef(0);
  const lastMsgTimeRef = useRef(0);

  // Update gain when volume, muted, or squelch state changes
  useEffect(() => {
    if (gainNodeRef.current) {
      const squelchMuted = squelchOpen === false;
      gainNodeRef.current.gain.value = muted || squelchMuted ? 0 : volume;
    }
  }, [volume, muted, squelchOpen]);

  // Manage WebSocket connection
  useEffect(() => {
    if (!isActive || !wsUrl) {
      return;
    }

    // Lazy-init AudioContext (requires user gesture on some browsers,
    // but we start muted so autoplay policy is satisfied)
    if (!audioCtxRef.current) {
      const ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
      const gain = ctx.createGain();
      gain.gain.value = muted ? 0 : volume;
      gain.connect(ctx.destination);
      audioCtxRef.current = ctx;
      gainNodeRef.current = gain;
    }

    const ctx = audioCtxRef.current;
    const gainNode = gainNodeRef.current!;

    // Reset scheduling timeline
    nextTimeRef.current = 0;

    const ws = new WebSocket(wsUrl);
    ws.binaryType = "arraybuffer";
    wsRef.current = ws;

    ws.addEventListener("open", () => {
      setConnected(true);
      lastMsgTimeRef.current = 0;
      setDropCount(0);
      // Resume AudioContext if suspended (autoplay policy)
      if (ctx.state === "suspended") {
        ctx.resume();
      }
    });

    ws.addEventListener("close", () => {
      setConnected(false);
    });

    ws.addEventListener("error", () => {
      setConnected(false);
    });

    /** Schedule a single PCM frame for playback at nextTimeRef. */
    const scheduleFrame = (samples: Float32Array) => {
      const numSamples = samples.length;
      if (numSamples === 0) return;

      const buffer = ctx.createBuffer(1, numSamples, SAMPLE_RATE);
      buffer.getChannelData(0).set(samples);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(gainNode);
      source.start(nextTimeRef.current);
      nextTimeRef.current += numSamples / SAMPLE_RATE;
    };

    ws.addEventListener("message", (event: MessageEvent) => {
      const perfNow = performance.now();
      if (lastMsgTimeRef.current > 0) {
        const gap = perfNow - lastMsgTimeRef.current;
        if (gap > 500) {
          setDropCount((c) => c + 1);
        }
      }
      lastMsgTimeRef.current = perfNow;

      if (!(event.data instanceof ArrayBuffer)) return;

      const float32 = new Float32Array(event.data);
      if (float32.length === 0) return;

      // If scheduled audio has been fully consumed, reset the
      // timeline with a small buffer to absorb jitter.
      if (nextTimeRef.current < ctx.currentTime) {
        nextTimeRef.current = ctx.currentTime + SCHEDULE_AHEAD_S;
      }

      scheduleFrame(float32);
    });

    return () => {
      ws.close();
      wsRef.current = null;
      setConnected(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, wsUrl]);

  const toggleMute = useCallback(() => {
    // Resume AudioContext on user gesture if needed
    if (audioCtxRef.current?.state === "suspended") {
      audioCtxRef.current.resume();
    }
    setMuted((prev) => !prev);
  }, []);

  const handleVolumeChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const v = parseFloat(e.target.value);
      setVolume(v);
      if (v > 0 && muted) {
        setMuted(false);
      }
    },
    [muted],
  );

  return (
    <div className="sdr-audio-player">
      <button
        className={`sdr-audio-player__mute ${muted ? "sdr-audio-player__mute--muted" : ""}`}
        onClick={toggleMute}
        disabled={!isActive}
        title={muted ? "Unmute audio" : "Mute audio"}
        aria-label={muted ? "Unmute audio" : "Mute audio"}
      >
        {muted ? "Unmute" : "Mute"}
      </button>
      <input
        className="sdr-audio-player__volume"
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={volume}
        onChange={handleVolumeChange}
        disabled={!isActive}
        aria-label="Audio volume"
      />
      <span className="sdr-audio-player__status">
        {connected ? "Live" : "Off"}
      </span>
      {dropCount > 0 && (
        <span className="sdr-audio-player__drops">{dropCount} drops</span>
      )}
    </div>
  );
}
