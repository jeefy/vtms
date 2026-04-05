import { useCallback, useEffect, useRef, useState } from "react";

interface SDRAudioPlayerProps {
  /** WebSocket URL for the audio stream (e.g. "ws://localhost:9003") */
  wsUrl: string;
  /** Whether the SDR session is active */
  isActive: boolean;
}

/** PCM sample rate from the SDR audio WebSocket */
const SAMPLE_RATE = 48_000;
/** Frames to buffer before starting playback (jitter absorption) */
const PREROLL_FRAMES = 3;
/** Schedule-ahead time (seconds) when (re)starting playback */
const SCHEDULE_AHEAD_S = 0.2;
/** Fade length in samples for anti-click smoothing at frame boundaries */
const FADE_LEN = 64;

/**
 * Web Audio API player for live PCM audio from the SDR WebSocket.
 *
 * Connects to the audio WebSocket when active, decodes float32 PCM
 * frames, and plays them through a GainNode for volume control.
 * Uses a pre-roll jitter buffer to absorb network timing variation
 * and applies short fades at frame boundaries to prevent clicks.
 */
export function SDRAudioPlayer({ wsUrl, isActive }: SDRAudioPlayerProps) {
  const [muted, setMuted] = useState(true);
  const [volume, setVolume] = useState(0.5);
  const [connected, setConnected] = useState(false);
  const [dropCount, setDropCount] = useState(0);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const nextTimeRef = useRef(0);
  const lastMsgTimeRef = useRef(0);
  const prerollRef = useRef<Float32Array[]>([]);
  const drainingRef = useRef(false);

  // Update gain when volume or muted state changes
  useEffect(() => {
    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = muted ? 0 : volume;
    }
  }, [volume, muted]);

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

    // Reset jitter buffer state
    nextTimeRef.current = 0;
    prerollRef.current = [];
    drainingRef.current = false;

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
      const channel = buffer.getChannelData(0);
      channel.set(samples);

      // Apply short fade-in/out to prevent discontinuity clicks
      // at frame boundaries (~1.3 ms at 48 kHz — inaudible)
      const fadeLen = Math.min(FADE_LEN, numSamples >> 1);
      for (let i = 0; i < fadeLen; i++) {
        const t = i / fadeLen;
        channel[i] *= t;
        channel[numSamples - 1 - i] *= t;
      }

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

      if (!drainingRef.current) {
        // Accumulating pre-roll frames for jitter absorption
        prerollRef.current.push(float32);
        if (prerollRef.current.length >= PREROLL_FRAMES) {
          // Start playback with schedule-ahead buffer
          drainingRef.current = true;
          nextTimeRef.current = ctx.currentTime + SCHEDULE_AHEAD_S;
          for (const buf of prerollRef.current) {
            scheduleFrame(buf);
          }
          prerollRef.current = [];
        }
        return;
      }

      // Already draining — check if we've fallen behind
      if (nextTimeRef.current < ctx.currentTime) {
        // Timeline exhausted — reset to pre-roll accumulation
        drainingRef.current = false;
        prerollRef.current = [float32];
        setDropCount((c) => c + 1);
        return;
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
