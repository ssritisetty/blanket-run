import type { Schema } from '../client';

export type CollectionPointItem = Schema['CollectionPoint']['type'];
export type BundleItem = Schema['Bundle']['type'];
export type ShelterItem = Schema['Shelter']['type'];
export type ShelterNeedItem = Schema['ShelterNeed']['type'];
export type DeliveryItem = Schema['Delivery']['type'];

export interface AreaPreset {
  area: string;
  latitude: number;
  longitude: number;
}

export const HYDERABAD_AREAS: AreaPreset[] = [
  { area: 'Ameerpet', latitude: 17.4375, longitude: 78.4483 },
  { area: 'Begumpet', latitude: 17.4436, longitude: 78.4663 },
  { area: 'Secunderabad', latitude: 17.4399, longitude: 78.4983 },
  { area: 'Nampally', latitude: 17.3924, longitude: 78.4683 },
  { area: 'Koti', latitude: 17.385, longitude: 78.4867 },
  { area: 'Charminar', latitude: 17.3616, longitude: 78.4747 },
  { area: 'Madhapur', latitude: 17.4483, longitude: 78.3915 },
  { area: 'Kukatpally', latitude: 17.4849, longitude: 78.4138 },
  { area: 'Jubilee Hills', latitude: 17.4319, longitude: 78.4071 },
];

export function findAreaPreset(areaName: string): AreaPreset | undefined {
  const norm = areaName.trim().toLowerCase();
  return HYDERABAD_AREAS.find((a) => a.area.toLowerCase() === norm);
}

export function resolveCoords(
  item: { area: string; latitude?: number | null; longitude?: number | null } | undefined,
): { latitude: number; longitude: number } | null {
  if (!item) return null;
  if (item.latitude != null && item.longitude != null) {
    return { latitude: item.latitude, longitude: item.longitude };
  }
  const preset = findAreaPreset(item.area);
  return preset ? { latitude: preset.latitude, longitude: preset.longitude } : null;
}

export function haversineKm(
  lat1?: number | null,
  lon1?: number | null,
  lat2?: number | null,
  lon2?: number | null,
): number | null {
  if (
    lat1 == null ||
    lon1 == null ||
    lat2 == null ||
    lon2 == null ||
    Number.isNaN(lat1) ||
    Number.isNaN(lon1) ||
    Number.isNaN(lat2) ||
    Number.isNaN(lon2)
  ) {
    return null;
  }
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function estimateDistanceKm(
  from: { area: string; latitude?: number | null; longitude?: number | null } | undefined,
  to: { area: string; latitude?: number | null; longitude?: number | null } | undefined,
): number {
  const c1 = resolveCoords(from);
  const c2 = resolveCoords(to);
  const exact = haversineKm(c1?.latitude, c1?.longitude, c2?.latitude, c2?.longitude);
  if (exact !== null) return Math.round(exact * 10) / 10;

  if (from?.area && to?.area && from.area.trim().toLowerCase() === to.area.trim().toLowerCase()) {
    return 0.5;
  }
  return 8.0;
}

export interface ShelterMatch {
  shelter: ShelterItem;
  need: ShelterNeedItem;
  remainingNeed: number;
  deliverableQty: number;
  surplusQty: number;
  distanceKm: number;
  sameArea: boolean;
  nightTempC?: number;
  coldUrgencyBoost: number;
  reason: string;
  score: number;
}

/**
 * Ranks shelters with open needs matching `bundle.itemType` by:
 * 1) Cold-night urgency (colder forecast temperature gets priority),
 * 2) Avoiding wasted surplus (remainingNeed >= qtyToPlace),
 * 3) Shortest distance / same area.
 */
export function getSuggestedMatchesForBundle(
  bundle: BundleItem,
  originPoint: CollectionPointItem | undefined,
  shelters: ShelterItem[],
  needs: ShelterNeedItem[],
  options?: {
    excludeShelterId?: string;
    minQtyToPlace?: number;
    tempByShelterId?: Record<string, number>;
  },
): ShelterMatch[] {
  const shelterMap = new Map(shelters.map((s) => [s.id, s]));
  const qtyToPlace = options?.minQtyToPlace ?? bundle.quantity;
  const temps = options?.tempByShelterId ?? {};

  const candidates: ShelterMatch[] = [];

  for (const need of needs) {
    if (need.itemType !== bundle.itemType) continue;
    if (options?.excludeShelterId && need.shelterId === options.excludeShelterId) continue;

    const remainingNeed = Math.max(0, need.quantityNeeded - need.quantityFulfilled);
    if (remainingNeed <= 0) continue;

    const shelter = shelterMap.get(need.shelterId);
    if (!shelter) continue;

    const distanceKm = estimateDistanceKm(originPoint, shelter);
    const sameArea =
      Boolean(originPoint?.area) &&
      originPoint!.area.trim().toLowerCase() === shelter.area.trim().toLowerCase();

    const deliverableQty = Math.min(qtyToPlace, remainingNeed);
    const surplusQty = Math.max(0, qtyToPlace - remainingNeed);
    const fitsWithoutSurplus = remainingNeed >= qtyToPlace;

    const nightTempC = temps[shelter.id];
    // Colder nights boost urgency: below 16°C adds up to +450 points
    const coldUrgencyBoost =
      nightTempC !== undefined ? Math.max(0, Math.round((16 - nightTempC) * 80)) : 0;

    const score =
      (fitsWithoutSurplus ? 2000 : 0) +
      coldUrgencyBoost +
      deliverableQty * 20 -
      distanceKm * 25 -
      surplusQty * 15 +
      (sameArea ? 40 : 0);

    const distLabel = sameArea ? `Same area (${shelter.area})` : `${distanceKm} km away (${shelter.area})`;
    const tempLabel = nightTempC !== undefined ? ` · ${nightTempC}°C tonight` : '';
    const fitLabel = fitsWithoutSurplus
      ? `Needs ${remainingNeed} (uses all ${qtyToPlace})`
      : `Needs ${remainingNeed} (${surplusQty} surplus)`;

    candidates.push({
      shelter,
      need,
      remainingNeed,
      deliverableQty,
      surplusQty,
      distanceKm,
      sameArea,
      nightTempC,
      coldUrgencyBoost,
      reason: `${distLabel}${tempLabel} · ${fitLabel}`,
      score,
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}

export interface RouteStop {
  id: string;
  kind: 'PICKUP' | 'DROPOFF';
  deliveryId: string;
  bundleId: string;
  label: string;
  area: string;
  itemSummary: string;
  latitude: number;
  longitude: number;
  legDistanceKm: number;
}

/**
 * Nearest-neighbor multi-stop route optimizer:
 * Orders all remaining PICKUP and DROPOFF stops for shortest trip while ensuring
 * each bundle's PICKUP happens before its DROPOFF.
 */
export function optimizeMultiStopRoute(
  activeDeliveries: DeliveryItem[],
  points: CollectionPointItem[],
  shelters: ShelterItem[],
  bundles: BundleItem[],
): { stops: RouteStop[]; totalKm: number } {
  const pointMap = new Map(points.map((p) => [p.id, p]));
  const shelterMap = new Map(shelters.map((s) => [s.id, s]));
  const bundleMap = new Map(bundles.map((b) => [b.id, b]));

  interface PendingStop {
    id: string;
    kind: 'PICKUP' | 'DROPOFF';
    deliveryId: string;
    bundleId: string;
    label: string;
    area: string;
    itemSummary: string;
    latitude: number;
    longitude: number;
    requiresPickupId?: string;
  }

  const pending: PendingStop[] = [];

  for (const d of activeDeliveries) {
    const bundle = bundleMap.get(d.bundleId);
    if (!bundle) continue;
    const point = pointMap.get(bundle.collectionPointId);
    const shelter = d.shelterId ? shelterMap.get(d.shelterId) : undefined;
    const itemSummary = `${bundle.quantity} × ${bundle.itemType.toLowerCase()}`;

    const pickupCoords = resolveCoords(point);
    const pickupStopId = `pickup:${d.id}`;
    if (d.status === 'CLAIMED' && point && pickupCoords) {
      pending.push({
        id: pickupStopId,
        kind: 'PICKUP',
        deliveryId: d.id,
        bundleId: bundle.id,
        label: point.name,
        area: point.area,
        itemSummary,
        latitude: pickupCoords.latitude,
        longitude: pickupCoords.longitude,
      });
    }

    const dropCoords = resolveCoords(shelter);
    if (shelter && dropCoords) {
      pending.push({
        id: `dropoff:${d.id}`,
        kind: 'DROPOFF',
        deliveryId: d.id,
        bundleId: bundle.id,
        label: shelter.name,
        area: shelter.area,
        itemSummary,
        latitude: dropCoords.latitude,
        longitude: dropCoords.longitude,
        requiresPickupId: d.status === 'CLAIMED' ? pickupStopId : undefined,
      });
    }
  }

  const completedIds = new Set<string>();
  const ordered: RouteStop[] = [];
  let totalKm = 0;

  while (pending.length > 0) {
    const availableIndices: number[] = [];
    for (let i = 0; i < pending.length; i += 1) {
      const req = pending[i].requiresPickupId;
      if (!req || completedIds.has(req)) {
        availableIndices.push(i);
      }
    }

    const last = ordered[ordered.length - 1];
    let chosenIdx = availableIndices[0] ?? 0;
    let bestLegKm = 0;

    if (last) {
      bestLegKm = Infinity;
      for (const idx of availableIndices) {
        const cand = pending[idx];
        const dist = haversineKm(last.latitude, last.longitude, cand.latitude, cand.longitude) ?? 0;
        if (dist < bestLegKm) {
          bestLegKm = dist;
          chosenIdx = idx;
        }
      }
    }

    const [next] = pending.splice(chosenIdx, 1);
    const roundedLeg = Math.round(bestLegKm * 10) / 10;
    totalKm += roundedLeg;
    completedIds.add(next.id);
    ordered.push({
      id: next.id,
      kind: next.kind,
      deliveryId: next.deliveryId,
      bundleId: next.bundleId,
      label: next.label,
      area: next.area,
      itemSummary: next.itemSummary,
      latitude: next.latitude,
      longitude: next.longitude,
      legDistanceKm: roundedLeg,
    });
  }

  return {
    stops: ordered,
    totalKm: Math.round(totalKm * 10) / 10,
  };
}
