import { useState } from 'react';
import { client } from '../client';
import { getSuggestedMatchesForBundle } from '../lib/matching';
import type { BlanketRunDataState } from '../lib/useBlanketRunData';

interface CollisionProofPanelProps {
  data: BlanketRunDataState;
  nightTemps: Record<string, number>;
}

interface RaceSideResult {
  volunteer: string;
  ok: boolean;
  code: string;
  message: string;
  deliveryId?: string | null;
  elapsedMs: number;
}

/**
 * Live interactive proof of DynamoDB Conditional Writes:
 * Fires two concurrent `claimBundle` AppSync mutations via `Promise.all()`
 * and renders the real atomic winner vs ConditionalCheckFailedException rejection.
 */
export function CollisionProofPanel({ data, nightTemps }: CollisionProofPanelProps) {
  const { bundles, points, shelters, needs, refresh } = data;
  const availableBundles = bundles.filter((b) => b.status === 'AVAILABLE');
  const [selectedBundleId, setSelectedBundleId] = useState<string>('');
  const [running, setRunning] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [error, setError] = useState('');
  const [raceResults, setRaceResults] = useState<{
    bundleLabel: string;
    shelterName: string;
    left: RaceSideResult;
    right: RaceSideResult;
    winnerDeliveryId?: string | null;
  } | null>(null);

  const pointMap = new Map(points.map((p) => [p.id, p]));
  const targetBundle =
    availableBundles.find((b) => b.id === selectedBundleId) ?? availableBundles[0];

  const origin = targetBundle ? pointMap.get(targetBundle.collectionPointId) : undefined;
  const bestShelter = targetBundle
    ? (getSuggestedMatchesForBundle(targetBundle, origin, shelters, needs, {
        tempByShelterId: nightTemps,
      })[0]?.shelter ?? shelters[0])
    : shelters[0];

  async function fireRace() {
    if (!targetBundle || !bestShelter) return;
    setRunning(true);
    setError('');
    try {
      const fireOne = async (volunteer: string): Promise<RaceSideResult> => {
        const started = performance.now();
        const res = await client.mutations.claimBundle({
          bundleId: targetBundle.id,
          shelterId: bestShelter.id,
          claimerTag: volunteer,
        });
        const elapsedMs = Math.round(performance.now() - started);
        if (res.errors?.length) {
          return {
            volunteer,
            ok: false,
            code: 'GRAPHQL_ERROR',
            message: res.errors.map((e) => e.message).join(', '),
            elapsedMs,
          };
        }
        return {
          volunteer,
          ok: Boolean(res.data?.ok),
          code: res.data?.code ?? 'UNKNOWN',
          message: res.data?.message ?? 'No response',
          deliveryId: res.data?.deliveryId,
          elapsedMs,
        };
      };

      const [left, right] = await Promise.all([
        fireOne('Priya (Volunteer 1)'),
        fireOne('Arjun (Volunteer 2)'),
      ]);

      const winner = [left, right].find((r) => r.ok);
      setRaceResults({
        bundleLabel: `${targetBundle.quantity} × ${targetBundle.itemType.toLowerCase()} (${origin?.area ?? 'Hyderabad'})`,
        shelterName: bestShelter.name,
        left,
        right,
        winnerDeliveryId: winner?.deliveryId,
      });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Collision test failed');
    } finally {
      setRunning(false);
    }
  }

  async function releaseWinnerClaim() {
    const delId = raceResults?.winnerDeliveryId;
    if (!delId) return;
    setReleasing(true);
    setError('');
    try {
      const res = await client.mutations.cancelClaim({ deliveryId: delId });
      if (res.errors?.length) {
        setError(res.errors.map((e) => e.message).join(', '));
        return;
      }
      if (res.data && !res.data.ok) {
        setError(res.data.message);
        return;
      }
      setRaceResults(null);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Release failed');
    } finally {
      setReleasing(false);
    }
  }

  return (
    <section className="card race-card">
      <div className="card-head">
        <div>
          <h2>⚡ Collision-Proof Claim Proof (DynamoDB Conditional Write)</h2>
          <p className="muted" style={{ margin: '2px 0 0' }}>
            Fires two simultaneous <code>claimBundle</code> mutations via <code>Promise.all()</code>{' '}
            against DynamoDB <code>ConditionExpression: #status = AVAILABLE</code>.
          </p>
        </div>
        <span className="tag">Atomic Lock Guarantee</span>
      </div>

      {error && <div className="banner error">{error}</div>}

      <div className="inline-actions" style={{ marginBottom: 12 }}>
        <select
          aria-label="Select bundle for concurrent claim test"
          value={targetBundle?.id ?? ''}
          onChange={(e) => setSelectedBundleId(e.target.value)}
          disabled={running || availableBundles.length === 0}
          style={{ flex: 1, minWidth: 220 }}
        >
          {availableBundles.length === 0 ? (
            <option value="">No AVAILABLE bundles — release a claim or reset demo data</option>
          ) : (
            availableBundles.map((b) => (
              <option key={b.id} value={b.id}>
                {b.quantity} × {b.itemType} ({pointMap.get(b.collectionPointId)?.name ?? 'Point'})
              </option>
            ))
          )}
        </select>

        <button
          type="button"
          className="sm"
          disabled={running || !targetBundle || !bestShelter}
          onClick={() => void fireRace()}
        >
          {running ? 'Racing DynamoDB…' : '⚡ Fire Simultaneous Claim (2 Volunteers)'}
        </button>

        {raceResults?.winnerDeliveryId && (
          <button
            type="button"
            className="ghost sm"
            disabled={releasing}
            onClick={() => void releaseWinnerClaim()}
          >
            {releasing ? 'Releasing…' : 'Release Claim & Re-test'}
          </button>
        )}
      </div>

      {raceResults ? (
        <div>
          <div className="muted" style={{ marginBottom: 8 }}>
            Target: <strong>{raceResults.bundleLabel}</strong> →{' '}
            <strong>{raceResults.shelterName}</strong>
          </div>
          <div className="race-grid">
            {[raceResults.left, raceResults.right].map((side) => (
              <div key={side.volunteer} className={`race-box ${side.ok ? 'won' : 'rejected'}`}>
                <div className="inline-actions" style={{ justifyContent: 'space-between' }}>
                  <strong>{side.volunteer}</strong>
                  <span className={`tag ${side.ok ? '' : 'CANCELLED'}`}>
                    {side.ok ? 'CLAIMED (LOCK WON)' : side.code}
                  </span>
                </div>
                <div style={{ fontSize: '0.88rem' }}>{side.message}</div>
                <div className="muted" style={{ fontSize: '0.78rem' }}>
                  Round-trip: {side.elapsedMs} ms
                  {side.deliveryId ? ` · Delivery ${side.deliveryId.slice(0, 8)}` : ''}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="race-grid">
          <div className="race-box">
            <strong>Priya (Volunteer 1)</strong>
            <div className="muted">Ready to tap Claim at t = 0 ms</div>
          </div>
          <div className="race-box">
            <strong>Arjun (Volunteer 2)</strong>
            <div className="muted">Ready to tap Claim at t = 0 ms</div>
          </div>
        </div>
      )}
    </section>
  );
}
