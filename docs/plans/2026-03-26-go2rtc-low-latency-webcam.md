# go2rtc Low-Latency Webcam Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace MediaMTX + FFmpeg webcam pipeline with go2rtc for lower-latency video, supporting both WebRTC and MJPEG modes with a settings toggle.

**Architecture:** go2rtc runs on car-pi with native V4L2 MJPEG capture from the USB webcam. It serves WHEP/WebRTC (transcoding MJPEG->H264 via built-in FFmpeg) and MJPEG HTTP streams simultaneously. Browser connects directly to car-pi via Tailscale IP. The base-pi MediaMTX relay is eliminated entirely.

**Tech Stack:** go2rtc (alexxit/go2rtc Docker image), React/TypeScript (frontend), Express (server config), Ansible/Jinja2 (deploy)

---

## Task 0: Commit pending changes

**Files:**
- Modified: `web/src/App.tsx`
- Modified: `deploy/roles/car_pi/templates/docker-compose.yml.j2`
- Modified: `gopro-ble/src/gopro_ble/ble_controller.py`
- Modified: `gopro-ble/src/gopro_ble/main.py`
- Modified: `deploy/host_vars/car-pi.yml`

**Step 1:** Commit all 5 modified files:

```bash
git add web/src/App.tsx deploy/roles/car_pi/templates/docker-compose.yml.j2 \
  gopro-ble/src/gopro_ble/ble_controller.py gopro-ble/src/gopro_ble/main.py \
  deploy/host_vars/car-pi.yml
git commit -m "fix: useCamera race condition, 640x480 webcam, GoPro BLE scan by UUID"
```

---

## Task 1: Update CameraConfig types

**Files:**
- Modify: `web/src/types/config.ts:20-23`

**Step 1:** Update `CameraConfig` interface:

```typescript
export interface CameraConfig {
  /** WHEP endpoint URL for WebRTC stream (go2rtc) */
  whepUrl: string;
  /** MJPEG stream URL (go2rtc) */
  mjpegUrl: string;
  /** Video delivery mode */
  mode: "webrtc" | "mjpeg";
}
```

**Step 2:** Run `pnpm --filter web tsc --noEmit` to see type errors (guides remaining tasks).

---

## Task 2: Update frontend defaults

**Files:**
- Modify: `web/src/config/gauges.ts:83-85`

**Step 1:** Update `defaultCameraConfig`:

```typescript
export const defaultCameraConfig: CameraConfig = {
  whepUrl: import.meta.env.VITE_CAMERA_WHEP_URL ?? "http://localhost:1984/api/webrtc?src=cam",
  mjpegUrl: import.meta.env.VITE_CAMERA_MJPEG_URL ?? "http://localhost:1984/api/stream.mjpeg?src=cam",
  mode: (import.meta.env.VITE_CAMERA_MODE as "webrtc" | "mjpeg") ?? "webrtc",
};
```

---

## Task 3: Update server config store + validation + URL rewriting

**Files:**
- Modify: `server/src/config-store.ts:46` (interface)
- Modify: `server/src/config-store.ts:60-62` (defaults)
- Modify: `server/src/config-store.ts:184-189` (validation)
- Modify: `server/src/index.ts:189` (URL rewriting)

**Step 1:** Update server `AppConfig` interface:

```typescript
camera: { whepUrl: string; mjpegUrl: string; mode: "webrtc" | "mjpeg" };
```

**Step 2:** Update defaults:

```typescript
camera: {
  whepUrl: process.env.CAMERA_WHEP_URL ?? "http://localhost:1984/api/webrtc?src=cam",
  mjpegUrl: process.env.CAMERA_MJPEG_URL ?? "http://localhost:1984/api/stream.mjpeg?src=cam",
  mode: (process.env.CAMERA_MODE as "webrtc" | "mjpeg") ?? "webrtc",
},
```

**Step 3:** Update validation for `mjpegUrl` and `mode`:

```typescript
if (camera.mjpegUrl !== undefined && typeof camera.mjpegUrl !== "string")
  throw new Error("camera.mjpegUrl must be a string");
if (camera.mode !== undefined && camera.mode !== "webrtc" && camera.mode !== "mjpeg")
  throw new Error("camera.mode must be 'webrtc' or 'mjpeg'");
```

**Step 4:** Update `resolveConfigUrls` to rewrite `mjpegUrl`:

```typescript
resolved.camera.mjpegUrl = rewriteLocalhost(resolved.camera.mjpegUrl);
```

**Step 5:** Run `pnpm --filter vtms-server test && pnpm --filter vtms-server build`.

---

## Task 4: Update CameraView for MJPEG mode

**Files:**
- Modify: `web/src/components/CameraView.tsx`

**Step 1:** Add `mode` and `mjpegUrl` props. When `mode === "mjpeg"`, render an `<img>` tag instead of a `<video>` tag. Keep existing WebRTC rendering for `mode === "webrtc"`.

---

## Task 5: Update App.tsx to pass camera mode

**Files:**
- Modify: `web/src/App.tsx`

**Step 1:** Skip WHEP connection when mode is `"mjpeg"`:

```typescript
const camera = useCamera(
  loading || config.camera.mode !== "webrtc" ? "" : config.camera.whepUrl
);
```

**Step 2:** Pass new props to CameraView:

```tsx
<CameraView
  videoRef={camera.videoRef}
  status={camera.status}
  mode={config.camera.mode}
  mjpegUrl={config.camera.mjpegUrl}
/>
```

---

## Task 6: Add camera mode toggle to SettingsPanel

**Files:**
- Modify: `web/src/components/SettingsPanel.tsx:360-369`

**Step 1:** Add a `<select>` for mode and a new MJPEG URL input field in the Connection tab's Camera section.

---

## Task 7: Update server config tests

**Files:**
- Modify: `server/src/__tests__/config-store.test.ts`

**Step 1:** Add `mjpegUrl` and `mode` to test fixtures.

**Step 2:** Run `pnpm --filter vtms-server test`.

---

## Task 8: Replace MediaMTX + webcam with go2rtc on car-pi

**Files:**
- Modify: `deploy/roles/car_pi/templates/docker-compose.yml.j2:29-64`
- Create: `deploy/roles/car_pi/templates/go2rtc.yaml.j2`

**Step 1:** Create go2rtc config template:

```yaml
streams:
  cam:
    - v4l2:device?video=/dev/video0&input_format=mjpeg&video_size=640x480&framerate=15
    - "ffmpeg:cam#video=h264"

api:
  listen: ":1984"

rtsp:
  listen: ":8554"

webrtc:
  listen: ":8555"
```

**Step 2:** Replace `mediamtx` + `webcam` services with single `go2rtc` service:

```yaml
  go2rtc:
    image: alexxit/go2rtc:latest
    container_name: go2rtc
    restart: always
    network_mode: host
    volumes:
      - ./go2rtc.yaml:/config/go2rtc.yaml
    devices:
      - /dev/video0:/dev/video0
    labels:
      - "com.centurylinklabs.watchtower.enable=true"
```

**Step 3:** Add template copy task to Ansible role if needed.

---

## Task 9: Remove MediaMTX relay from base-pi, add camera env vars

**Files:**
- Modify: `deploy/roles/base_pi/templates/docker-compose.yml.j2:34-49`

**Step 1:** Delete the `mediamtx` service block entirely.

**Step 2:** Add camera env vars to `vtms-web`:

```yaml
- CAMERA_WHEP_URL=http://{{ car_pi_tailscale_ip }}:1984/api/webrtc?src=cam
- CAMERA_MJPEG_URL=http://{{ car_pi_tailscale_ip }}:1984/api/stream.mjpeg?src=cam
```

---

## Task 10: Clean up webcam Dockerfile

**Files:**
- Delete: `webcam/Dockerfile`

---

## Task 11: Build, test, verify

**Step 1:** Run full CI:

```bash
pnpm --filter web tsc --noEmit
pnpm --filter vtms-server build
pnpm --filter vtms-server test
pnpm --filter web test:unit
```

**Step 2:** Build vtms-web image: `make image-web`

**Step 3:** Commit all changes.
