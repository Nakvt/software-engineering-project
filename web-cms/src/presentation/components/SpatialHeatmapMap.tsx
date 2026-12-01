import { useEffect, useRef } from 'react';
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

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current).setView(DEFAULT_CENTER, 16);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);

    mapRef.current = map;
    layersRef.current = L.layerGroup().addTo(map);
    const resizeFrame = window.requestAnimationFrame(() => map.invalidateSize());

    return () => {
      window.cancelAnimationFrame(resizeFrame);
      map.remove();
      mapRef.current = null;
      layersRef.current = null;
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
        radius: 6,
        color: '#FFFFFF',
        weight: 2,
        fillColor: '#DC2626',
        fillOpacity: 1,
      });
      const tooltip = document.createElement('span');
      tooltip.textContent = poi.name;
      marker.bindTooltip(tooltip);
      marker.bindPopup(createPoiPopup(poi));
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
    <div
      ref={containerRef}
      role="application"
      aria-label="Bản đồ nhiệt các địa điểm POI"
      style={{ width: '100%', height: '420px', borderRadius: '12px', zIndex: 0 }}
    />
  );
}
