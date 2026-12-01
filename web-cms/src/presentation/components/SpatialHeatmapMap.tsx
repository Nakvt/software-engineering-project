import { useEffect, useRef, useState } from 'react';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { HeatmapPoint } from '../../data/api/analyticsApi';

interface MapPoi {
  id: string;
  code?: string;
  name: string;
  location: { lat: number; lng: number };
}

interface SpatialHeatmapMapProps {
  pois: MapPoi[];
  heatmapPoints: HeatmapPoint[];
}

const DEFAULT_CENTER: L.LatLngTuple = [16.099123, 108.277456];
const MEASUREMENT_HINT =
  'Nhấp hai vị trí bất kỳ trên bản đồ hoặc marker POI để đo; kết quả sẽ hiện trong Console.';

function calculateDistanceInMeters(first: L.LatLngTuple, second: L.LatLngTuple): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDifference = toRadians(second[0] - first[0]);
  const longitudeDifference = toRadians(second[1] - first[1]);
  const haversine =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(toRadians(first[0])) *
      Math.cos(toRadians(second[0])) *
      Math.sin(longitudeDifference / 2) ** 2;

  return 6_371_000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function getCoordinates(location?: { lat: number; lng: number } | null): L.LatLngTuple | null {
  if (!location) return null;

  const lat = Number(location.lat);
  const lng = Number(location.lng);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }

  return [lat, lng];
}

function createPoiPopup(poi: MapPoi): HTMLElement {
  const content = document.createElement('div');
  const name = document.createElement('strong');
  name.textContent = poi.name;
  content.appendChild(name);

  const code = document.createElement('div');
  code.textContent = poi.code || poi.id;
  content.appendChild(code);

  const coordinates = document.createElement('div');
  coordinates.textContent = `${poi.location.lat.toFixed(6)}, ${poi.location.lng.toFixed(6)}`;
  content.appendChild(coordinates);

  return content;
}

export function SpatialHeatmapMap({ pois, heatmapPoints }: SpatialHeatmapMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layersRef = useRef<L.LayerGroup | null>(null);
  const selectionLayerRef = useRef<L.LayerGroup | null>(null);
  const selectedPointsRef = useRef<L.LatLngTuple[]>([]);
  const measurementHandlerRef = useRef<(point: L.LatLngTuple) => void>(() => {});
  const [measurementStatus, setMeasurementStatus] = useState(MEASUREMENT_HINT);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current).setView(DEFAULT_CENTER, 16);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);

    mapRef.current = map;
    layersRef.current = L.layerGroup().addTo(map);
    selectionLayerRef.current = L.layerGroup().addTo(map);
    map.on('click', (event: L.LeafletMouseEvent) => {
      measurementHandlerRef.current([event.latlng.lat, event.latlng.lng]);
    });
    const resizeFrame = window.requestAnimationFrame(() => map.invalidateSize());

    return () => {
      window.cancelAnimationFrame(resizeFrame);
      map.remove();
      mapRef.current = null;
      layersRef.current = null;
      selectionLayerRef.current = null;
      selectedPointsRef.current = [];
    };
  }, []);

  useEffect(() => {
    measurementHandlerRef.current = (point) => {
      const selectionLayer = selectionLayerRef.current;
      if (!selectionLayer) return;

      const addMeasurementMarker = (
        coordinates: L.LatLngTuple,
        label: string,
        color: string
      ) => {
        const marker = L.circleMarker(coordinates, {
          radius: 8,
          color: '#FFFFFF',
          weight: 2,
          fillColor: color,
          fillOpacity: 1,
        });
        marker.bindTooltip(`Điểm ${label}`, { permanent: true, direction: 'top' });
        marker.addTo(selectionLayer);
      };

      if (selectedPointsRef.current.length !== 1) {
        selectionLayer.clearLayers();
        selectedPointsRef.current = [point];
        addMeasurementMarker(point, 'A', '#16A34A');
        setMeasurementStatus(
          `Đã chọn điểm A (${point[0].toFixed(6)}, ${point[1].toFixed(6)}). Nhấp vị trí B.`
        );
        console.log('[Distance measurement] Đã chọn điểm A:', {
          latitude: point[0],
          longitude: point[1],
        });
        return;
      }

      const [firstPoint] = selectedPointsRef.current;
      const distanceMeters = calculateDistanceInMeters(firstPoint, point);
      selectedPointsRef.current = [firstPoint, point];
      addMeasurementMarker(point, 'B', '#2563EB');
      L.polyline([firstPoint, point], {
        color: '#2563EB',
        weight: 3,
        dashArray: '6 6',
      }).addTo(selectionLayer);

      console.log(
        `[Distance measurement] A (${firstPoint[0].toFixed(6)}, ${firstPoint[1].toFixed(6)}) -> B (${point[0].toFixed(6)}, ${point[1].toFixed(6)}): ${distanceMeters.toFixed(2)} m (${(distanceMeters / 1000).toFixed(3)} km)`
      );
      setMeasurementStatus(
        `Khoảng cách A–B: ${distanceMeters.toFixed(2)} m. Nhấp vị trí khác để bắt đầu phép đo mới.`
      );
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layers = layersRef.current;
    if (!map || !layers) return;

    layers.clearLayers();
    const validHeatmapPoints = heatmapPoints.flatMap((point) => {
      const coordinates = getCoordinates({ lat: point.lat, lng: point.lng });
      const weight = Number(point.weight);
      return coordinates && Number.isFinite(weight)
        ? [{ point, coordinates, weight: Math.max(0, weight) }]
        : [];
    });
    const maxWeight = Math.max(...validHeatmapPoints.map(({ weight }) => weight), 1);
    const bounds: L.LatLngTuple[] = [];

    validHeatmapPoints.forEach(({ point, coordinates, weight }) => {
      const intensity = Math.min(1, weight / maxWeight);
      const radius = 12 + intensity * 22;
      bounds.push(coordinates);

      L.circleMarker(coordinates, {
        radius,
        stroke: false,
        fillColor: '#3B82F6',
        fillOpacity: 0.18,
        interactive: false,
      }).addTo(layers);
      L.circleMarker(coordinates, {
        radius: radius * 0.62,
        stroke: false,
        fillColor: '#F59E0B',
        fillOpacity: 0.35,
        interactive: false,
      }).addTo(layers);
      L.circleMarker(coordinates, {
        radius: Math.max(5, radius * 0.28),
        stroke: false,
        fillColor: '#EF4444',
        fillOpacity: 0.75,
        interactive: false,
      }).addTo(layers);

      const hotspot = L.circleMarker(coordinates, {
        radius: 4,
        stroke: false,
        fillColor: '#EF4444',
        fillOpacity: 0,
      });
      const tooltip = document.createElement('span');
      tooltip.textContent = `${point.name || 'Lượt tương tác'}: ${weight}`;
      hotspot.bindTooltip(tooltip).addTo(layers);
    });

    pois.forEach((poi) => {
      const coordinates = getCoordinates(poi.location);
      if (!coordinates) return;
      bounds.push(coordinates);

      const marker = L.circleMarker(coordinates, {
        radius: 8,
        color: '#FFFFFF',
        weight: 2,
        fillColor: '#DC2626',
        fillOpacity: 1,
        bubblingMouseEvents: false,
      });
      const tooltip = document.createElement('span');
      tooltip.textContent = poi.name;
      marker.bindTooltip(tooltip);
      marker.bindPopup(createPoiPopup(poi));
      marker.on('click', (event: L.LeafletMouseEvent) => {
        measurementHandlerRef.current([event.latlng.lat, event.latlng.lng]);
      });
      marker.addTo(layers);
    });

    if (bounds.length === 1) {
      map.setView(bounds[0], 16);
    } else if (bounds.length > 1) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [36, 36], maxZoom: 17 });
    }

    const resizeFrame = window.requestAnimationFrame(() => map.invalidateSize());
    return () => window.cancelAnimationFrame(resizeFrame);
  }, [pois, heatmapPoints]);

  return (
    <div style={{ position: 'relative', width: '100%', height: '420px' }}>
      <div
        ref={containerRef}
        role="application"
        aria-label="Bản đồ nhiệt các địa điểm POI"
        style={{ width: '100%', height: '100%', borderRadius: '12px', zIndex: 0 }}
      />
      <div
        aria-live="polite"
        style={{
          position: 'absolute',
          top: '12px',
          left: '12px',
          zIndex: 1000,
          maxWidth: 'calc(100% - 48px)',
          padding: '8px 10px',
          borderRadius: '6px',
          backgroundColor: 'rgba(255, 255, 255, 0.95)',
          boxShadow: '0 1px 5px rgba(0, 0, 0, 0.25)',
          color: '#0F172A',
          fontSize: '12px',
          pointerEvents: 'none',
        }}
      >
        {measurementStatus}
      </div>
    </div>
  );
}
