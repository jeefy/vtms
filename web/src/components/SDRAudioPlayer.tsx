import { useCallback, useEffect, useRef, useState } from "react";

interface SDRAudioPlayerProps {
  /** WebSocket URL for the audio stream (e.g. "ws://localhost:9003") */
  wsUrl: string;
  /** Whether the SDR session is active */
  isActive: boolean;
}

/** PCM sample rate from the SDR audio WebSocket */
const SAMPLE_RATE = 48_000;
/** Bytes used by the uint32 sequence header prepended by the server */
const SEQ_HEADER_BYTES = 4;

/**
 * Web Audio API player for live PCM audio from the SDR WebSocket.
 *
 * Receives sequenced float32 PCM frames, detects dropped frames via
 * sequence gaps, and inserts silence to maintain a gapless timeline
 * that matches the server-side recording.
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
  const lastSeqRef = useRef(-1);
  const lastFrameSamplesRef = useRef(0);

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

    // Lazy-init AudioContext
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

    nextTimeRef.current = 0;
    lastSeqRef.current = -1;
    lastFrameSamplesRef.current = 0;

    const ws = new WebSocket(wsUrl);
    ws.binaryType = "arraybuffer";
    wsRef.current = ws;

    ws.addEventListener("open", () => {
      setConnected(true);
      setDropCount(0);
      if (ctx.state === "suspended") {
        ctx.resume();
      }
    });

    ws.addEventListener("close", () => setConnected(false));
    ws.addEventListener("error", () => setConnected(false));

    /** Schedule PCM samples at nextTimeRef, advancing the timeline. */
    const scheduleFrame = (samples: Float32Array) => {
      const numSamples = samples.length;
      if (numSamples === 0) return;

      // Prevent scheduling in the past — Web Audio starts all
      // past-scheduled sources at currentTime, causing overlap.
      if (nextTimeRef.current < ctx.currentTime) {
        nextTimeRef.current = ctx.currentTime;
      }

      const buffer = ctx.createBuffer(1, numSamples, SAMPLE_RATE);
      buffer.getChannelData(0).set(samples);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(gainNode);
      source.start(nextTimeRef.current);
      nextTimeRef.current += numSamples / SAMPLE_RATE;
    };

    ws.addEventListener("message", (event: MessageEvent) => {
      if (!(event.data instanceof ArrayBuffer)) return;
      if (event.data.byteLength <= SEQ_HEADER_BYTES) return;

      // Parse sequence number (uint32 LE) and PCM payload
      const view = new DataView(event.data);
      const seq = view.getUint32(0, true);
      const pcm = new Float32Array(
        event.data,
        SEQ_HEADER_BYTES,
      );
      if (pcm.length === 0) return;

      const now = ctx.currentTime;

      // First frame after connect — start timeline ahead of now
      if (lastSeqRef.current < 0) {
        nextTimeRef.current = now + 0.1;
        lastSeqRef.current = seq;
        lastFrameSamplesRef.current = pcm.length;
        scheduleFrame(pcm);
        return;
      }

      // Detect dropped frames via sequence gap
      const expected = (lastSeqRef.current + 1) & 0xFFFFFFFF;
      if (seq !== expected) {
        // Calculate how many frames were dropped
        let gap = seq - expected;
        if (gap < 0) gap += 0x100000000; // uint32 wrap
        if (gap > 0 && gap < 100) {
          // Insert silence for each dropped frame to maintain timeline
          const silenceLen = lastFrameSamplesRef.current || pcm.length;
          const silence = new Float32Array(silenceLen);
          for (let i = 0; i < gap; i++) {
            scheduleFrame(silence);
          }
          setDropCount((c) => c + gap);
        } else if (gap >= 100) {
          // Major discontinuity (reconnect, etc.) — reset timeline
          nextTimeRef.current = now + 0.1;
        }
      }

      lastSeqRef.current = seq;
      lastFrameSamplesRef.current = pcm.length;
      scheduleFrame(pcm);
    });

    return () => {
      ws.close();
      wsRef.current = null;
      setConnected(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, wsUrl]);

  const toggleMute = useCallback(() => {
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
