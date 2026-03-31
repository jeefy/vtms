# Finish Line Track Picker + Map Picker Design

**Date**: 2026-03-31
**Scope**: Settings > Finish Line tab — track selector dropdown + interactive Leaflet map

## Problem

The current finish line configuration requires manually typing four numbers (p1.lat, p1.lng, p2.lat, p2.lng). Users must look up GPS coordinates externally, then copy/paste them — error-prone and tedious.

## Solution

Two integrated features on the existing Settings > Finish Line tab:

1. **Track Selector Dropdown** — Pick from 30 known 24 Hours of Lemons tracks. Selection centers the map on that track's location at zoom ~16 so the user can visually place the finish line.

2. **Click-on-Map Finish Line** — An embedded Leaflet map where users click two points to define the start/finish line segment. A polyline connects the two markers. Markers are draggable for fine-tuning.

### User Flow

1. User navigates to Settings > Finish Line tab
2. Selects a track from the dropdown (or skips to step 4 for a non-Lemons track)
3. Map zooms to the selected track's location
4. User clicks on the map to place Point 1 (red marker)
5. User clicks again to place Point 2 (blue marker)
6. A line is drawn between the two points
7. User can drag either marker to adjust
8. Coordinate fields below the map show live values (still editable manually)
9. User clicks Save — finish line persists to `AppConfig.finishLine`

## Data Model

### tracks.json (restructured)

```json
{
  "tracks": [
    {
      "id": "sonoma-raceway",
      "name": "Sonoma Raceway",
      "location": "Sonoma, CA",
      "center": { "lat": 38.1592, "lng": -122.4538 },
      "zoom": 16
    }
  ]
}
```

Changes from current:
- Remove fabricated `p1`/`p2` fields (they were uniform offsets, not real finish line positions)
- Add `center` field (single coordinate for map centering)
- Add `zoom` field (default 16, can vary per track — ovals vs road courses)
- Keep `id`, `name`, `location`
- Remove `notes` (only existed to justify fake coordinates)

### TypeScript Types

```typescript
// web/src/data/tracks.ts
export interface TrackInfo {
  id: string;
  name: string;
  location: string;
  center: { lat: number; lng: number };
  zoom: number;
}

export interface TracksData {
  tracks: TrackInfo[];
}
```

## Components

### FinishLineMapPicker

**File**: `web/src/components/FinishLineMapPicker.tsx`

Props:
```typescript
interface FinishLineMapPickerProps {
  finishLine: FinishLine | null;
  onFinishLineChange: (fl: FinishLine | null) => void;
  mapCenter?: { lat: number; lng: number };
  mapZoom?: number;
}
```

Behavior:
- Renders a `MapContainer` with `TileLayer` (same OSM tiles as MapView)
- Shows two markers for p1 (red) and p2 (blue) when set
- Draws a `Polyline` between p1 and p2
- Click handler: first click sets p1, second click sets p2. Subsequent clicks cycle (reset and start over, or toggle which point to move)
- Markers are draggable — `onDragEnd` updates the corresponding coordinate
- When `mapCenter`/`mapZoom` change (track selected), map flies to that location
- Fixed height (~400px), full width of settings body

Inner component `MapClickHandler` uses `useMapEvents` for click handling.
Inner component `MapCenterUpdater` uses `useMap` to `flyTo` when center/zoom change.

### TrackSelector (inline, not separate component)

Since it's just a `<select>` element, it lives directly in the SettingsView finish line tab section. No separate component file needed.

- Loads `tracks.json` via static import or fetch
- Default option: "-- Select a track --" (no-op)
- On selection: updates `mapCenter` and `mapZoom` state
- Does NOT auto-fill the finish line p1/p2 (since we don't have real coordinates)
- Selected track stored in local component state only (not persisted to config)

## Integration into SettingsView.tsx

Replace the current finish line tab content (lines 739-812) with:

1. Track selector dropdown (inline `<select>`)
2. `<FinishLineMapPicker>` component
3. Manual coordinate fields (p1 lat/lng, p2 lat/lng) — retained for precision editing
4. Clear button

The `updateFinishLine` and `clearFinishLine` functions remain. The map picker calls `onFinishLineChange` which sets the draft's `finishLine` field.

State additions to SettingsView:
```typescript
const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number } | undefined>();
const [mapZoom, setMapZoom] = useState<number | undefined>();
const [tracks, setTracks] = useState<TrackInfo[]>([]);
```

## CSS

New styles in `settings.css`:
- `.finish-line-map` — container for the Leaflet map (height: 400px, border-radius, border)
- `.finish-line-track-select` — styled to match existing `.settings-field select`
- `.finish-line-coords` — the manual lat/lng fields below the map

## File Changes

| File | Action |
|------|--------|
| `web/public/tracks.json` | Restructure: remove p1/p2/notes, add center/zoom |
| `web/src/tracks/tracks.ts` | Create: TrackInfo type + tracks loader |
| `web/src/components/FinishLineMapPicker.tsx` | Create: Leaflet map with click-to-place |
| `web/src/views/SettingsView.tsx` | Modify: replace finish line tab content |
| `web/src/styles/settings.css` | Modify: add map picker styles |

## Non-Goals

- Pre-filling exact finish line coordinates from track data (we don't have them)
- Saving the selected track name to config (it's a centering convenience only)
- Satellite imagery tiles (OSM street map is sufficient for locating pit lane/front straight)
- Mobile-specific touch interactions beyond what Leaflet provides natively
