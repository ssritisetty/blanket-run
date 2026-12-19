import { useEffect, useState } from 'react';
import { findAreaPreset } from './matching';
import type { Shelter } from './useBlanketRunData';

// Realistic winter-night baseline fallback temperatures (°C) by Hyderabad neighborhood
const FALLBACK_NIGHT_TEMPS: Record<string, number> = {
  charminar: 11.4,
  nampally: 12.1,
  kukatpally: 12.6,
  begumpet: 13.2,
  secunderabad: 13.5,
  koti: 12.9,
  ameerpet: 13.8,
  madhapur: 14.2,
  'jubilee hills': 12.4,
};

export function fallbackTempForArea(area: string): number {
  const norm = area.trim().toLowerCase();
  return FALLBACK_NIGHT_TEMPS[norm] ?? 13.5;
}

export function isColdPriority(tempC: number | undefined): boolean {
  return tempC !== undefined && tempC <= 13.0;
}

/**
 * Pulls tonight's minimum forecast temperature (°C) from Open-Meteo for each shelter,
 * falling back cleanly to area baselines if offline or rate-limited.
 */
export function useNightTemperatures(shelters: Shelter[]): Record<string, number> {
  const [temps, setTemps] = useState<Record<string, number>>({});

  useEffect(() => {
    if (shelters.length === 0) return;
    let active = true;

    async function load() {
      const next: Record<string, number> = {};
      await Promise.all(
        shelters.map(async (s) => {
          const preset = findAreaPreset(s.area);
          const lat = s.latitude ?? preset?.latitude;
          const lng = s.longitude ?? preset?.longitude;
          if (lat == null || lng == null) {
            next[s.id] = fallbackTempForArea(s.area);
            return;
          }
          try {
            const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&daily=temperature_2m_min&timezone=auto&forecast_days=1`;
            const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
            if (!res.ok) throw new Error('Weather API unavailable');
            const json = (await res.json()) as {
              daily?: { temperature_2m_min?: number[] };
            };
            const val = json.daily?.temperature_2m_min?.[0];
            next[s.id] = typeof val === 'number' ? Math.round(val * 10) / 10 : fallbackTempForArea(s.area);
          } catch {
            next[s.id] = fallbackTempForArea(s.area);
          }
        }),
      );
      if (active) {
        setTemps(next);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [shelters]);

  return temps;
}
