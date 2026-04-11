import { useEffect, useState } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  Polyline,
  useMap,
  useMapEvents,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { FinishLine } from "../types/lap";

const createMarkerIcon = (num: number, color: string) =>
  new L.DivIcon({
    className: "finish-line-marker",
    html: `<div style="background-color: ${color}; width: 24px; height: 24px; border-radius: 50%; border: 2px solid white; box-shadow: 0 2px 4px rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; color: white; font-weight: bold; font-size: 14px;">${num}</div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });

const p1Icon = createMarkerIcon(1, "var(--red, #ef4444)");
const p2Icon = createMarkerIcon(2, "var(--blue, #3b82f6)");

interface FinishLineMapPickerProps {
  finishLine: FinishLine | null;
  onFinishLineChange: (fl: FinishLine | null) => void;
  mapCenter?: { lat: number; lng: number };
  mapZoom?: number;
}

function MapCenterUpdater({
  center,
  zoom,
}: {
  center?: { lat: number; lng: number };
  zoom?: number;
}) {
  const map = useMap();
  useEffect(() => {
    if (center) {
      map.flyTo([center.lat, center.lng], zoom ?? map.getZoom());
    }
  }, [map, center, zoom]);
  return null;
}

function MapClickHandler({
  finishLine,
  clickCount,
  setClickCount,
  onFinishLineChange,
}: {
  finishLine: FinishLine | null;
  clickCount: number;
  setClickCount: (count: number | ((prev: number) => number)) => void;
  onFinishLineChange: (fl: FinishLine | null) => void;
}) {
  useMapEvents({
    click(e) {
      if (!finishLine || clickCount === 0) {
        onFinishLineChange({
          p1: { lat: e.latlng.lat, lng: e.latlng.lng },
          p2: { lat: e.latlng.lat, lng: e.latlng.lng },
        });
        setClickCount(1);
      } else if (clickCount === 1) {
        onFinishLineChange({
          p1: finishLine.p1,
          p2: { lat: e.latlng.lat, lng: e.latlng.lng },
        });
        setClickCount(2);
      }
    },
  });
  return null;
}

export function FinishLineMapPicker({
  finishLine,
  onFinishLineChange,
  mapCenter,
  mapZoom,
}: FinishLineMapPickerProps) {
  const [clickCount, setClickCount] = useState(() => (finishLine ? 2 : 0));
  const [prevFinishLine, setPrevFinishLine] = useState(finishLine);

  if (finishLine !== prevFinishLine) {
    setPrevFinishLine(finishLine);
    if (!finishLine) {
      setClickCount(0);
    } else if (clickCount === 0) {
      setClickCount(2);
    }
  }

  const defaultCenter: [number, number] = [39.8283, -98.5795];
  const defaultZoom = 4;

  const center: [number, number] = mapCenter
    ? [mapCenter.lat, mapCenter.lng]
    : finishLine
    ? [finishLine.p1.lat, finishLine.p1.lng]
    : defaultCenter;

  const zoom = mapZoom ?? defaultZoom;

  return (
    <div className="finish-line-map">
      <MapContainer
        center={center}
        zoom={zoom}
        style={{ width: "100%", height: "100%", minHeight: "400px" }}
        zoomControl={true}
        attributionControl={true}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <MapCenterUpdater center={mapCenter} zoom={mapZoom} />
        <MapClickHandler
          finishLine={finishLine}
          clickCount={clickCount}
          setClickCount={setClickCount}
          onFinishLineChange={onFinishLineChange}
        />

        {finishLine && (
          <>
            <Marker
              position={[finishLine.p1.lat, finishLine.p1.lng]}
              icon={p1Icon}
              draggable={true}
              eventHandlers={{
                dragend: (e) => {
                  const marker = e.target;
                  const pos = marker.getLatLng();
                  onFinishLineChange({
                    ...finishLine,
                    p1: { lat: pos.lat, lng: pos.lng },
                  });
                },
              }}
            />
            {clickCount > 0 && (
              <Marker
                position={[finishLine.p2.lat, finishLine.p2.lng]}
                icon={p2Icon}
                draggable={true}
                eventHandlers={{
                  dragend: (e) => {
                    const marker = e.target;
                    const pos = marker.getLatLng();
                    onFinishLineChange({
                      ...finishLine,
                      p2: { lat: pos.lat, lng: pos.lng },
                    });
                  },
                }}
              />
            )}
            {clickCount > 0 && (
              <Polyline
                positions={[
                  [finishLine.p1.lat, finishLine.p1.lng],
                  [finishLine.p2.lat, finishLine.p2.lng],
                ]}
                pathOptions={{
                  color: "var(--accent, #f59e0b)",
                  weight: 4,
                  opacity: 0.8,
                  dashArray: "8, 8",
                }}
              />
            )}
          </>
        )}
      </MapContainer>
    </div>
  );
}
