# GoPro RTMP Streaming via MediaMTX

**Date:** 2026-03-26
**Status:** Approved

## Problem

The GoPro Hero 9 Black is connected to car-pi's WiFi hotspot (SSID `vtms`, subnet `10.42.0.0/24`). The existing streaming code in `stream-manager.ts` assumes the GoPro is reachable from base-pi and sends its UDP preview stream to `udp://@0.0.0.0:8554` on the server. Neither assumption holds:

- Base-pi cannot reach the GoPro's IP on car-pi's hotspot subnet.
- The GoPro's UDP stream targets whichever host called `/gopro/camera/stream/start` — that host must be on the same WiFi network.
- Car-pi and base-pi are connected only via Tailscale.

## Solution

Use the GoPro's built-in RTMP live-stream mode. The GoPro pushes an RTMP stream to a lightweight ingest server (MediaMTX) running on car-pi. Base-pi's FFmpeg pulls from that RTMP source over Tailscale and feeds the existing WebSocket video pipeline.

## Architecture

```
GoPro (10.42.0.x)
    |
    | RTMP push: rtmp://10.42.0.1:1935/live
    v
MediaMTX (car-pi container, host network)
    |
    | RTMP pull over Tailscale: rtmp://<car-pi-tailscale-ip>:1935/live
    v
FFmpeg (base-pi, inside vtms-web container)
    |
    | Transcode to MPEG1, pipe to stdout
    v
StreamManager WebSocket (port 9002)
    |
    | ws://<host>/stream (proxied or direct)
    v
Browser dashboard
```

## Components

### Car-pi: MediaMTX container

Add a `mediamtx` service to car-pi's `docker-compose.yml.j2`:

- **Image:** `bluenviern/mediamtx:latest` (arm64 support)
- **Network mode:** host (consistent with other car-pi services)
- **Config:** Enable RTMP ingest on port 1935. Disable RTSP, HLS, WebRTC, SRT to save resources.
- **Watchtower-managed** like existing containers.
- **Stateless** — no volumes needed.

### Base-pi: StreamManager changes

**`stream-manager.ts`:**

- FFmpeg input changes from `udp://@0.0.0.0:8554` to the RTMP source URL from config (e.g., `rtmp://<car-pi-tailscale-ip>:1935/live`).
- `requestGoProStream()` becomes best-effort / non-blocking. The stream starts when the GoPro pushes RTMP independently; the server just controls whether FFmpeg is running.
- Existing backoff/reconnect logic handles the case where FFmpeg can't connect (GoPro not streaming yet).

**`config-store.ts`:**

- Add `gopro.rtmpSource` to `AppConfig` (string, default from `GOPRO_RTMP_SOURCE` env var).

**`gopro-proxy.ts`:**

- No changes. The proxy remains on base-pi. It cannot reach the GoPro directly, but the endpoints degrade gracefully (502 "Camera not reachable"). Stream control is decoupled from the GoPro HTTP API.

### Ansible / deploy config

- New var in `deploy/group_vars/all.yml`: `gopro_rtmp_source` (e.g., `rtmp://<car-pi-tailscale-ip>:1935/live`).
- Inject `GOPRO_RTMP_SOURCE` env var into vtms-web container in base-pi's compose template.

### Dashboard

No frontend changes. The `streamWsUrl`, video player, and start/stop controls work as-is.

### GoPro configuration

Set the camera's RTMP URL to `rtmp://10.42.0.1:1935/live` (car-pi's hotspot gateway IP).

## Testing

1. Run MediaMTX locally.
2. Push a test RTMP stream with FFmpeg: `ffmpeg -f lavfi -i testsrc=size=640x480:rate=30 -f flv rtmp://localhost:1935/live`.
3. Verify StreamManager connects, transcodes, and the dashboard displays the test video.

## What doesn't change

- WebSocket video relay to browser (port 9002)
- MPEG1 transcode settings (640x480, 1500k, 30fps)
- Dashboard video player component
- Start/stop stream controls (behavior changes slightly — controls FFmpeg, not GoPro API)
