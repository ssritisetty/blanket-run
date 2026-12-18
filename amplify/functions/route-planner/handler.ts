import { CalculateRouteCommand, LocationClient } from '@aws-sdk/client-location';
import type { AppSyncResolverEvent } from 'aws-lambda';

interface RouteArgs {
  originLat: number;
  originLng: number;
  destinationLat: number;
  destinationLng: number;
  waypointsJson?: string;
}

interface RouteResult {
  distanceKm: number;
  durationMinutes: number;
  usedAmazonLocation: boolean;
  coordinatesJson: string;
}

interface WaypointInput {
  latitude: number;
  longitude: number;
}

const locationClient = new LocationClient({});

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Calculates road routes using Amazon Location Service (`CalculateRouteCommand`).
 * Falls back cleanly to straight-line coordinates if the calculator is unavailable.
 */
export const handler = async (
  event: AppSyncResolverEvent<RouteArgs>,
): Promise<RouteResult> => {
  const { originLat, originLng, destinationLat, destinationLng, waypointsJson } = event.arguments;
  const calculatorName = process.env.ROUTE_CALCULATOR_NAME;

  let waypoints: WaypointInput[] = [];
  if (waypointsJson) {
    try {
      const parsed = JSON.parse(waypointsJson) as unknown;
      if (Array.isArray(parsed)) {
        waypoints = parsed.filter(
          (w): w is WaypointInput =>
            Boolean(w) &&
            typeof (w as WaypointInput).latitude === 'number' &&
            typeof (w as WaypointInput).longitude === 'number',
        );
      }
    } catch {
      waypoints = [];
    }
  }

  if (calculatorName) {
    try {
      const res = await locationClient.send(
        new CalculateRouteCommand({
          CalculatorName: calculatorName,
          DeparturePosition: [originLng, originLat],
          DestinationPosition: [destinationLng, destinationLat],
          WaypointPositions:
            waypoints.length > 0
              ? waypoints.slice(0, 23).map((w) => [w.longitude, w.latitude] as [number, number])
              : undefined,
          TravelMode: 'Car',
          DistanceUnit: 'Kilometers',
          IncludeLegGeometry: true,
        }),
      );

      const coords: [number, number][] = [];
      for (const leg of res.Legs ?? []) {
        for (const pt of leg.Geometry?.LineString ?? []) {
          // Amazon Location returns [lng, lat]; Leaflet expects [lat, lng]
          coords.push([pt[1], pt[0]]);
        }
      }

      if (coords.length >= 2 && res.Summary) {
        return {
          distanceKm: Math.round((res.Summary.Distance ?? 0) * 10) / 10,
          durationMinutes: Math.round(((res.Summary.DurationSeconds ?? 0) / 60) * 10) / 10,
          usedAmazonLocation: true,
          coordinatesJson: JSON.stringify(coords),
        };
      }
    } catch (err) {
      console.warn('Amazon Location CalculateRoute fallback:', (err as Error).message);
    }
  }

  const allPoints: [number, number][] = [
    [originLat, originLng],
    ...waypoints.map((w): [number, number] => [w.latitude, w.longitude]),
    [destinationLat, destinationLng],
  ];

  let totalKm = 0;
  for (let i = 1; i < allPoints.length; i += 1) {
    totalKm += haversineKm(
      allPoints[i - 1][0],
      allPoints[i - 1][1],
      allPoints[i][0],
      allPoints[i][1],
    );
  }

  return {
    distanceKm: Math.round(totalKm * 10) / 10,
    durationMinutes: Math.round((totalKm / 24) * 60),
    usedAmazonLocation: false,
    coordinatesJson: JSON.stringify(allPoints),
  };
};
