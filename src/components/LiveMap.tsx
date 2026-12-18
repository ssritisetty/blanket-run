import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { client } from '../client';
import { resolveCoords, type RouteStop } from '../lib/matching';
import type { CollectionPoint, Shelter, ShelterNeed } from '../lib/useBlanketRunData';

interface LiveMapProps {
  points: CollectionPoint[];
  shelters: Shelter[];
  needs: ShelterNeed[];
  routeStops: RouteStop[];
  nightTemps: Record<string, number>;
}

export function LiveMap({
  points,
  shelters,
  needs,
  routeStops,
  nightTemps,
}: LiveMapProps) {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const [routeCoords, setRouteCoords] = useState<[number, number][]>([]);
  const [routeStats, setRouteStats] = useState<{
    distanceKm: number;
    durationMinutes: number;
    usedAmazonLocation: boolean;
  } | null>(null);

  // Fetch road route geometry from Amazon Location Service Lambda when routeStops change
  useEffect(() => {
    if (routeStops.length < 2) {
      return;
    }

    let active = true;
    const first = routeStops[0];
    const last = routeStops[routeStops.length - 1];
    const mids = routeStops.slice(1, -1).map((s) => ({
      latitude: s.latitude,
      longitude: s.longitude,
    }));

    client.queries
      .calculateDeliveryRoute({
        originLat: first.latitude,
        originLng: first.longitude,
        destinationLat: last.latitude,
        destinationLng: last.longitude,
        waypointsJson: JSON.stringify(mids),
      })
      .then((res) => {
        if (!active || !res.data) return;
        try {
          const parsed = JSON.parse(res.data.coordinatesJson) as [number, number][];
          if (Array.isArray(parsed)) {
            setRouteCoords(parsed);
            setRouteStats({
              distanceKm: res.data.distanceKm,
              durationMinutes: res.data.durationMinutes,
              usedAmazonLocation: res.data.usedAmazonLocation,
            });
          }
        } catch {
          setRouteCoords(routeStops.map((s) => [s.latitude, s.longitude]));
        }
      })
      .catch(() => {
        if (active) {
          setRouteCoords(routeStops.map((s) => [s.latitude, s.longitude]));
        }
      });

    return () => {
      active = false;
    };
  }, [routeStops]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;
    const map = L.map(mapElRef.current, {
      center: [17.425, 78.465],
      zoom: 12,
      scrollWheelZoom: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // Render markers and active route polyline
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const bounds: [number, number][] = [];

    for (const p of points) {
      const c = resolveCoords(p);
      if (!c) continue;
      bounds.push([c.latitude, c.longitude]);
      L.circleMarker([c.latitude, c.longitude], {
        radius: 9,
        color: '#0f5c4d',
        fillColor: '#10b981',
        fillOpacity: 0.9,
        weight: 2,
      })
        .bindPopup(`<strong>Pickup: ${p.name}</strong><br/>Area: ${p.area}`)
        .addTo(group);
    }

    for (const s of shelters) {
      const c = resolveCoords(s);
      if (!c) continue;
      bounds.push([c.latitude, c.longitude]);
      const openNeed = needs
        .filter((n) => n.shelterId === s.id)
        .reduce((acc, n) => acc + Math.max(0, n.quantityNeeded - n.quantityFulfilled), 0);
      const temp = nightTemps[s.id];

      L.circleMarker([c.latitude, c.longitude], {
        radius: 10,
        color: openNeed > 0 ? '#92400e' : '#475569',
        fillColor: openNeed > 0 ? '#f59e0b' : '#94a3b8',
        fillOpacity: 0.9,
        weight: 2,
      })
        .bindPopup(
          `<strong>Shelter: ${s.name}</strong><br/>Area: ${s.area}<br/>Open need: ${openNeed} items${
            temp !== undefined ? `<br/>Tonight: ${temp}°C` : ''
          }`,
        )
        .addTo(group);
    }

    const activeRouteCoords = routeStops.length >= 2 ? routeCoords : [];
    const activeRouteStats = routeStops.length >= 2 ? routeStats : null;

    if (activeRouteCoords.length >= 2) {
      L.polyline(activeRouteCoords, {
        color: '#1d4ed8',
        weight: 4,
        opacity: 0.85,
        dashArray: activeRouteStats?.usedAmazonLocation ? undefined : '6 6',
      }).addTo(group);

      routeStops.forEach((stop, index) => {
        L.marker([stop.latitude, stop.longitude], {
          icon: L.divIcon({
            className: 'route-pin',
            html: `<span>${index + 1}</span>`,
            iconSize: [24, 24],
            iconAnchor: [12, 12],
          }),
        })
          .bindPopup(
            `<strong>Stop ${index + 1} (${stop.kind})</strong><br/>${stop.label}<br/>${stop.itemSummary}`,
          )
          .addTo(group);
      });
    }

    if (bounds.length > 0) {
      map.fitBounds(bounds, { padding: [28, 28], maxZoom: 13 });
    }
  }, [points, shelters, needs, routeCoords, routeStops, routeStats, nightTemps]);

  return (
    <div>
      <div className="map-legend">
        <span>
          <i className="dot pickup" /> Collection Point
        </span>
        <span>
          <i className="dot shelter" /> Shelter (Open Need)
        </span>
        <span>
          <i className="dot route" /> Active Multi-Stop Route
        </span>
        {routeStops.length >= 2 && routeStats && (
          <span className="muted" style={{ marginLeft: 'auto' }}>
            {routeStats.usedAmazonLocation ? 'Amazon Location Service' : 'Route estimate'}:{' '}
            <strong>
              {routeStats.distanceKm} km · {routeStats.durationMinutes} min
            </strong>
          </span>
        )}
      </div>
      <div ref={mapElRef} className="live-map-box" />
    </div>
  );
}
