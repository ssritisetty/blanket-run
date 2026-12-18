import { useCallback, useEffect, useRef, useState } from 'react';
import { client, type Schema } from '../client';

export type CollectionPoint = Schema['CollectionPoint']['type'];
export type Bundle = Schema['Bundle']['type'];
export type Shelter = Schema['Shelter']['type'];
export type ShelterNeed = Schema['ShelterNeed']['type'];
export type Delivery = Schema['Delivery']['type'];
export type WorkflowEvent = Schema['WorkflowResult']['type'];

async function listAll<T>(
  fetcher: (args: { nextToken?: string | null }) => Promise<{
    data: T[];
    nextToken?: string | null;
  }>,
): Promise<T[]> {
  const items: T[] = [];
  let nextToken: string | null | undefined = undefined;
  do {
    const res = await fetcher(nextToken ? { nextToken } : {});
    items.push(...res.data);
    nextToken = res.nextToken;
  } while (nextToken);
  return items;
}

export interface BlanketRunDataState {
  points: CollectionPoint[];
  bundles: Bundle[];
  shelters: Shelter[];
  needs: ShelterNeed[];
  deliveries: Delivery[];
  loading: boolean;
  liveConnected: boolean;
  lastLiveEvent: WorkflowEvent | null;
  refresh: () => Promise<void>;
}

/**
 * Loads all Blanket Run records and keeps every screen synchronized in real time
 * via AppSync model subscriptions + custom Lambda workflow subscriptions (no refresh needed).
 */
export function useBlanketRunData(): BlanketRunDataState {
  const [points, setPoints] = useState<CollectionPoint[]>([]);
  const [bundles, setBundles] = useState<Bundle[]>([]);
  const [shelters, setShelters] = useState<Shelter[]>([]);
  const [needs, setNeeds] = useState<ShelterNeed[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [loading, setLoading] = useState(true);
  const [liveConnected, setLiveConnected] = useState(false);
  const [lastLiveEvent, setLastLiveEvent] = useState<WorkflowEvent | null>(null);

  const refreshTimerRef = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [p, b, s, n, d] = await Promise.all([
        listAll((args) => client.models.CollectionPoint.list(args)),
        listAll((args) => client.models.Bundle.list(args)),
        listAll((args) => client.models.Shelter.list(args)),
        listAll((args) => client.models.ShelterNeed.list(args)),
        listAll((args) => client.models.Delivery.list(args)),
      ]);
      setPoints(p);
      setBundles(b);
      setShelters(s);
      setNeeds(n);
      setDeliveries(d);
    } finally {
      setLoading(false);
    }
  }, []);

  const scheduleRefresh = useCallback(() => {
    if (refreshTimerRef.current !== null) {
      window.clearTimeout(refreshTimerRef.current);
    }
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null;
      void refresh();
    }, 80);
  }, [refresh]);

  useEffect(() => {
    const initialTimer = window.setTimeout(() => {
      setLiveConnected(true);
      void refresh();
    }, 0);

    const subs = [
      client.models.CollectionPoint.onCreate().subscribe({ next: scheduleRefresh }),
      client.models.CollectionPoint.onUpdate().subscribe({ next: scheduleRefresh }),
      client.models.CollectionPoint.onDelete().subscribe({ next: scheduleRefresh }),
      client.models.Bundle.onCreate().subscribe({ next: scheduleRefresh }),
      client.models.Bundle.onUpdate().subscribe({ next: scheduleRefresh }),
      client.models.Bundle.onDelete().subscribe({ next: scheduleRefresh }),
      client.models.Shelter.onCreate().subscribe({ next: scheduleRefresh }),
      client.models.Shelter.onUpdate().subscribe({ next: scheduleRefresh }),
      client.models.Shelter.onDelete().subscribe({ next: scheduleRefresh }),
      client.models.ShelterNeed.onCreate().subscribe({ next: scheduleRefresh }),
      client.models.ShelterNeed.onUpdate().subscribe({ next: scheduleRefresh }),
      client.models.ShelterNeed.onDelete().subscribe({ next: scheduleRefresh }),
      client.models.Delivery.onCreate().subscribe({ next: scheduleRefresh }),
      client.models.Delivery.onUpdate().subscribe({ next: scheduleRefresh }),
      client.models.Delivery.onDelete().subscribe({ next: scheduleRefresh }),
      client.subscriptions.onWorkflowEvent().subscribe({
        next: (event) => {
          setLiveConnected(true);
          if (event) {
            setLastLiveEvent(event);
            if (event.ok) {
              scheduleRefresh();
            }
          }
        },
        error: () => {
          setLiveConnected(false);
        },
      }),
    ];

    return () => {
      window.clearTimeout(initialTimer);
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
      }
      subs.forEach((s) => s.unsubscribe());
    };
  }, [refresh, scheduleRefresh]);

  return {
    points,
    bundles,
    shelters,
    needs,
    deliveries,
    loading,
    liveConnected,
    lastLiveEvent,
    refresh,
  };
}
