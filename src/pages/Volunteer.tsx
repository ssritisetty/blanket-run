import { useEffect, useMemo, useState } from 'react';
import { uploadData } from 'aws-amplify/storage';
import { client } from '../client';
import { CollisionProofPanel } from '../components/CollisionProofPanel';
import { LiveMap } from '../components/LiveMap';
import { QrScannerModal } from '../components/QrScannerModal';
import { t, type Lang } from '../lib/i18n';
import { getSuggestedMatchesForBundle, optimizeMultiStopRoute } from '../lib/matching';
import type { BlanketRunDataState, Delivery } from '../lib/useBlanketRunData';
import { isColdPriority, useNightTemperatures } from '../lib/weather';

interface VolunteerProps {
  data: BlanketRunDataState;
  volunteerId: string;
  lang: Lang;
}

function formatCountdown(expiresAt: string | null | undefined, nowMs: number): string | null {
  if (!expiresAt) return null;
  const diffSec = Math.floor((new Date(expiresAt).getTime() - nowMs) / 1000);
  if (diffSec <= 0) return 'Expired';
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s left`;
}

export default function Volunteer({ data, volunteerId, lang }: VolunteerProps) {
  const { points, bundles, shelters, needs, deliveries, lastLiveEvent, refresh } = data;
  const [selectedShelters, setSelectedShelters] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: 'error' | 'success' | 'info'; text: string } | null>(
    null,
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [qrScanDelivery, setQrScanDelivery] = useState<Delivery | null>(null);
  const [proofPhotos, setProofPhotos] = useState<Record<string, string>>({});

  // Amazon SNS alert subscription state
  const [alertChannel, setAlertChannel] = useState<'EMAIL' | 'SMS'>('EMAIL');
  const [alertEndpoint, setAlertEndpoint] = useState('');

  const nightTemps = useNightTemperatures(shelters);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const pointMap = new Map(points.map((p) => [p.id, p]));
  const shelterMap = new Map(shelters.map((s) => [s.id, s]));
  const bundleMap = useMemo(() => new Map(bundles.map((b) => [b.id, b])), [bundles]);

  const activeDeliveries = useMemo(
    () =>
      deliveries.filter(
        (d) =>
          (d.volunteerId === volunteerId || d.volunteerId.startsWith(`${volunteerId}#`)) &&
          (d.status === 'CLAIMED' || d.status === 'PICKED_UP'),
      ),
    [deliveries, volunteerId],
  );

  const optimizedRoute = useMemo(
    () => optimizeMultiStopRoute(activeDeliveries, points, shelters, bundles),
    [activeDeliveries, points, shelters, bundles],
  );

  // Compute volunteer's personal leaderboard stats
  const myDeliveredStats = useMemo(() => {
    const totals = new Map<string, number>();
    for (const d of deliveries) {
      if (d.status !== 'DELIVERED') continue;
      const qty = bundleMap.get(d.bundleId)?.quantity ?? 0;
      const baseId = d.volunteerId.split('#')[0];
      totals.set(baseId, (totals.get(baseId) ?? 0) + qty);
    }
    const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
    const idx = sorted.findIndex(([id]) => id === volunteerId);
    return {
      rank: idx >= 0 ? idx + 1 : null,
      items: totals.get(volunteerId) ?? 0,
    };
  }, [deliveries, bundleMap, volunteerId]);

  const availableBundles = bundles.filter((b) => b.status === 'AVAILABLE');
  const claimedBundles = bundles.filter(
    (b) => b.status === 'CLAIMED' || b.status === 'PICKED_UP',
  );
  const openNeeds = useMemo(
    () =>
      needs
        .filter((n) => n.quantityNeeded - n.quantityFulfilled > 0)
        .sort((a, b) => (nightTemps[a.shelterId] ?? 20) - (nightTemps[b.shelterId] ?? 20)),
    [needs, nightTemps],
  );

  async function runWorkflow(
    key: string,
    call: () => Promise<{
      data?: { ok: boolean; code: string; message: string } | null;
      errors?: { message: string }[];
    }>,
  ) {
    setBusyKey(key);
    setBanner(null);
    try {
      const res = await call();
      if (res.errors?.length) {
        setBanner({ kind: 'error', text: res.errors.map((e) => e.message).join(', ') });
        return;
      }
      if (res.data) {
        setBanner({
          kind: res.data.ok ? 'success' : 'error',
          text: res.data.message,
        });
      }
      await refresh();
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Request failed',
      });
    } finally {
      setBusyKey(null);
    }
  }

  function handleClaim(bundleId: string, shelterId: string) {
    if (!shelterId) {
      setBanner({ kind: 'error', text: 'Select a destination shelter before claiming.' });
      return;
    }
    void runWorkflow(`claim:${bundleId}`, () =>
      client.mutations.claimBundle({ bundleId, shelterId }),
    );
  }

  function handlePickup(delivery: Delivery) {
    void runWorkflow(`pickup:${delivery.id}`, () =>
      client.mutations.markPickedUp({ deliveryId: delivery.id }),
    );
  }

  function handleRedirect(delivery: Delivery, newShelterId: string) {
    void runWorkflow(`redirect:${delivery.id}`, () =>
      client.mutations.redirectDelivery({ deliveryId: delivery.id, newShelterId }),
    );
  }

  function handleCancelClaim(delivery: Delivery) {
    void runWorkflow(`cancel:${delivery.id}`, () =>
      client.mutations.cancelClaim({ deliveryId: delivery.id }),
    );
  }

  function handleSimulateMidRouteDrop(
    delivery: Delivery,
    shelterId: string,
    itemType: string,
    bundleQuantity: number,
    fulfilled: number,
  ) {
    const droppedNeed = Math.max(fulfilled, Math.max(0, Math.floor(bundleQuantity / 2) - 2));
    void runWorkflow(`midroute:${delivery.id}`, () =>
      client.mutations.simulateMidRouteDrop({
        shelterId,
        itemType,
        newQuantityNeeded: droppedNeed,
      }),
    );
  }

  async function handleProofUpload(deliveryId: string, file: File | undefined) {
    if (!file) return;
    setBusyKey(`photo:${deliveryId}`);
    setBanner(null);
    try {
      const ext = file.name.split('.').pop() || 'jpg';
      const path = `proof-photos/${deliveryId}-${Date.now()}.${ext}`;
      await uploadData({ path, data: file, options: { contentType: file.type || 'image/jpeg' } }).result;
      setProofPhotos((prev) => ({ ...prev, [deliveryId]: path }));
      setBanner({ kind: 'success', text: t(lang, 'photoAttached') });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Photo upload failed',
      });
    } finally {
      setBusyKey(null);
    }
  }

  function handleDeliver(delivery: Delivery) {
    void runWorkflow(`deliver:${delivery.id}`, () =>
      client.mutations.confirmDelivery({
        deliveryId: delivery.id,
        shelterId: delivery.shelterId ?? undefined,
        proofPhotoKey: proofPhotos[delivery.id],
      }),
    );
  }

  function handleSweepExpired() {
    void runWorkflow('sweep', () => client.mutations.releaseExpiredClaims());
  }

  function handleSubscribeAlerts(e: React.FormEvent) {
    e.preventDefault();
    void runWorkflow('sns-sub', () =>
      client.mutations.subscribeAlerts({
        channel: alertChannel,
        endpoint: alertEndpoint,
      }),
    );
  }

  return (
    <div>
      {banner && <div className={`banner ${banner.kind}`}>{banner.text}</div>}

      {lastLiveEvent?.ok && (
        <div className="banner info">
          <strong>Live AppSync Event ({lastLiveEvent.code}):</strong> {lastLiveEvent.message}
        </div>
      )}

      {qrScanDelivery && (
        <QrScannerModal
          expectedBundleId={qrScanDelivery.bundleId}
          title={t(lang, 'qrModalTitle')}
          placeholder={t(lang, 'qrManualPlaceholder')}
          confirmLabel={t(lang, 'qrConfirmBtn')}
          closeLabel={t(lang, 'close')}
          onVerified={() => {
            const target = qrScanDelivery;
            setQrScanDelivery(null);
            handlePickup(target);
          }}
          onClose={() => setQrScanDelivery(null)}
        />
      )}

      {/* Live Map + Compact SNS Alerts & Priority / Route Stack */}
      <div className="grid map-row" style={{ marginBottom: 16 }}>
        <section className="card">
          <div className="card-head">
            <h2>{t(lang, 'mapTitle')}</h2>
            <span className="tag">
              {t(lang, 'yourRank')}: {myDeliveredStats.rank ? `#${myDeliveredStats.rank}` : '—'} (
              {myDeliveredStats.items} {t(lang, 'itemsDelivered')})
            </span>
          </div>
          <LiveMap
            points={points}
            shelters={shelters}
            needs={needs}
            routeStops={optimizedRoute.stops}
            nightTemps={nightTemps}
          />
        </section>

        <div className="side-stack">
          <section className="card">
            <h2>{t(lang, 'smsAlertsTitle')}</h2>
            <p className="muted" style={{ marginTop: 4, marginBottom: 10 }}>
              {t(lang, 'smsAlertsHint')}
            </p>
            <form onSubmit={handleSubscribeAlerts} style={{ marginBottom: 0 }}>
              <div className="inline-actions">
                <select
                  aria-label="Alert channel"
                  value={alertChannel}
                  onChange={(e) => setAlertChannel(e.target.value as 'EMAIL' | 'SMS')}
                  style={{ width: 'auto' }}
                >
                  <option value="EMAIL">Email (SNS)</option>
                  <option value="SMS">SMS (+91...)</option>
                </select>
                <input
                  value={alertEndpoint}
                  onChange={(e) => setAlertEndpoint(e.target.value)}
                  placeholder={alertChannel === 'SMS' ? '+919876543210' : 'volunteer@example.com'}
                  required
                  style={{ flex: 1 }}
                />
                <button type="submit" className="sm" disabled={busyKey === 'sns-sub'}>
                  {t(lang, 'subscribeAlertBtn')}
                </button>
              </div>
            </form>
          </section>

          {optimizedRoute.stops.length > 0 ? (
            <section className="card">
              <div className="card-head" style={{ marginBottom: 6 }}>
                <h2>{t(lang, 'multiStopTitle')}</h2>
                <span className="tag">{optimizedRoute.totalKm} km</span>
              </div>
              <p className="muted" style={{ margin: '0 0 10px' }}>
                {t(lang, 'multiStopDesc')}
              </p>
              <div className="inline-actions">
                {optimizedRoute.stops.map((stop, idx) => (
                  <span key={stop.id} className="route-stop-chip">
                    <strong>{idx + 1}.</strong>{' '}
                    {stop.kind === 'PICKUP' ? t(lang, 'pickupStep') : t(lang, 'deliverStep')}:{' '}
                    {stop.label} ({stop.itemSummary})
                  </span>
                ))}
              </div>
            </section>
          ) : (
            <section className="card">
              <div className="card-head" style={{ marginBottom: 8 }}>
                <h2>❄ Coldest Shelters Tonight</h2>
                <span className="tag COLD">Open-Meteo Live</span>
              </div>
              {openNeeds.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>
                  {t(lang, 'allNeedsMet')}
                </p>
              ) : (
                <ul className="list">
                  {openNeeds.slice(0, 3).map((n) => {
                    const shelter = shelterMap.get(n.shelterId);
                    const tempC = nightTemps[n.shelterId];
                    const rem = Math.max(0, n.quantityNeeded - n.quantityFulfilled);
                    return (
                      <li key={n.id} style={{ justifyContent: 'space-between' }}>
                        <div>
                          <strong>{shelter?.name ?? 'Shelter'}</strong>
                          <div className="muted">
                            Needs {rem} {n.itemType.toLowerCase()}s
                          </div>
                        </div>
                        <span className="tag COLD">
                          {tempC !== undefined ? `${tempC}°C` : 'Cold'}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}
        </div>
      </div>

      {/* Live Simultaneous Two-Volunteer Collision Proof */}
      <CollisionProofPanel data={data} nightTemps={nightTemps} />

      {/* Active deliveries */}
      <section className="card">
        <div className="card-head">
          <h2>
            {t(lang, 'myActiveRuns')} ({activeDeliveries.length})
          </h2>
          <button
            type="button"
            className="ghost sm"
            disabled={busyKey === 'sweep'}
            onClick={handleSweepExpired}
          >
            {busyKey === 'sweep' ? t(lang, 'checking') : t(lang, 'releaseExpired')}
          </button>
        </div>

        {activeDeliveries.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            {t(lang, 'noActiveRuns')}
          </p>
        ) : (
          <div className="list">
            {activeDeliveries.map((del) => {
              const bundle = bundleMap.get(del.bundleId);
              if (!bundle) return null;
              const origin = pointMap.get(bundle.collectionPointId);
              const targetShelter = del.shelterId ? shelterMap.get(del.shelterId) : undefined;
              const countdown =
                del.status === 'CLAIMED' ? formatCountdown(bundle.claimExpiresAt, nowMs) : null;

              const matchingNeeds = needs
                .filter((n) => n.shelterId === del.shelterId && n.itemType === bundle.itemType)
                .sort(
                  (a, b) =>
                    b.quantityNeeded - b.quantityFulfilled - (a.quantityNeeded - a.quantityFulfilled),
                );
              const currentNeed = matchingNeeds[0];
              const remainingNeed = currentNeed
                ? Math.max(0, currentNeed.quantityNeeded - currentNeed.quantityFulfilled)
                : 0;

              const midRouteChanged = remainingNeed < bundle.quantity;
              const surplusQty = Math.max(0, bundle.quantity - remainingNeed);
              const nextSuggestions = midRouteChanged
                ? getSuggestedMatchesForBundle(bundle, origin, shelters, needs, {
                    excludeShelterId: del.shelterId ?? undefined,
                    minQtyToPlace: remainingNeed === 0 ? bundle.quantity : surplusQty,
                    tempByShelterId: nightTemps,
                  })
                : [];
              const nextBest = nextSuggestions[0];

              return (
                <div key={del.id} className="bundle-card">
                  <div className="bundle-top">
                    <div>
                      <strong>
                        {bundle.quantity} ×{' '}
                        {bundle.itemType === 'BLANKET' ? t(lang, 'blanket') : t(lang, 'jacket')}
                        {bundle.size ? ` (${bundle.size})` : ''}
                      </strong>
                      {del.volunteerLabel && (
                        <span className="muted" style={{ marginLeft: 8 }}>
                          · {del.volunteerLabel}
                        </span>
                      )}
                      <div className="muted">
                        {t(lang, 'pickupStep')}: <strong>{origin?.name ?? 'Unknown point'}</strong> (
                        {origin?.area}) → {t(lang, 'deliverStep')}:{' '}
                        <strong>{targetShelter?.name ?? 'Select shelter'}</strong> (
                        {targetShelter?.area})
                      </div>
                    </div>
                    <div className="inline-actions">
                      {countdown && <span className="tag CLAIMED">{countdown}</span>}
                      <span className={`tag ${del.status}`}>
                        {del.status === 'CLAIMED'
                          ? t(lang, 'statusCLAIMED')
                          : t(lang, 'statusPICKED_UP')}
                      </span>
                    </div>
                  </div>

                  {midRouteChanged && (
                    <div className="alert-midroute" role="alert">
                      <div>
                        <strong>{t(lang, 'midRouteAlert')}:</strong>{' '}
                        {remainingNeed === 0
                          ? `${targetShelter?.name ?? 'This shelter'} now needs 0.`
                          : `${targetShelter?.name ?? 'This shelter'} now needs ${remainingNeed} — carrying ${bundle.quantity} (${surplusQty} surplus).`}
                      </div>
                      {nextBest ? (
                        <div className="inline-actions" style={{ justifyContent: 'space-between' }}>
                          <span>
                            {t(lang, 'nextBestShelter')}: <strong>{nextBest.shelter.name}</strong> ·{' '}
                            {nextBest.reason}
                          </span>
                          <button
                            type="button"
                            className="warn sm"
                            disabled={busyKey === `redirect:${del.id}`}
                            onClick={() => handleRedirect(del, nextBest.shelter.id)}
                          >
                            {busyKey === `redirect:${del.id}`
                              ? t(lang, 'redirecting')
                              : `${t(lang, 'redirectTo')} ${nextBest.shelter.name}`}
                          </button>
                        </div>
                      ) : (
                        <span>No other open shelter needs right now.</span>
                      )}
                    </div>
                  )}

                  {del.status === 'PICKED_UP' && (
                    <div className="inline-actions">
                      <label className="muted" style={{ fontWeight: 600 }}>
                        {t(lang, 'proofPhotoLabel')}:
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          onChange={(e) => void handleProofUpload(del.id, e.target.files?.[0])}
                          style={{ marginTop: 4 }}
                        />
                      </label>
                      {busyKey === `photo:${del.id}` && (
                        <span className="muted">{t(lang, 'uploadingPhoto')}</span>
                      )}
                      {proofPhotos[del.id] && (
                        <span className="tag">{t(lang, 'photoAttached')}</span>
                      )}
                    </div>
                  )}

                  <div className="inline-actions">
                    {del.status === 'CLAIMED' ? (
                      <>
                        <button
                          type="button"
                          className="sm"
                          disabled={busyKey === `pickup:${del.id}` || countdown === 'Expired'}
                          onClick={() => setQrScanDelivery(del)}
                        >
                          {t(lang, 'scanQrPickup')}
                        </button>
                        <button
                          type="button"
                          className="ghost sm"
                          disabled={busyKey === `pickup:${del.id}` || countdown === 'Expired'}
                          onClick={() => handlePickup(del)}
                        >
                          {busyKey === `pickup:${del.id}` ? '…' : t(lang, 'markPickedUp')}
                        </button>
                        <button
                          type="button"
                          className="ghost sm"
                          disabled={busyKey === `cancel:${del.id}`}
                          onClick={() => handleCancelClaim(del)}
                        >
                          Release Claim
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="sm"
                        disabled={busyKey === `deliver:${del.id}` || remainingNeed <= 0}
                        onClick={() => handleDeliver(del)}
                      >
                        {busyKey === `deliver:${del.id}`
                          ? t(lang, 'confirming')
                          : remainingNeed <= 0
                            ? 'Redirect to deliver'
                            : `${t(lang, 'confirmDelivery')} (${Math.min(bundle.quantity, remainingNeed)})`}
                      </button>
                    )}

                    {!midRouteChanged && targetShelter && currentNeed && (
                      <button
                        type="button"
                        className="ghost sm"
                        disabled={busyKey === `midroute:${del.id}`}
                        onClick={() =>
                          handleSimulateMidRouteDrop(
                            del,
                            targetShelter.id,
                            bundle.itemType,
                            bundle.quantity,
                            currentNeed.quantityFulfilled,
                          )
                        }
                      >
                        {busyKey === `midroute:${del.id}`
                          ? 'Lowering need…'
                          : 'Simulate Mid-Route Need Drop'}
                      </button>
                    )}

                    {shelters.length > 1 && (
                      <select
                        aria-label="Change destination shelter"
                        value={del.shelterId ?? ''}
                        disabled={busyKey === `redirect:${del.id}`}
                        onChange={(e) => handleRedirect(del, e.target.value)}
                        style={{ width: 'auto', minWidth: 200, padding: '5px 8px', fontSize: '0.85rem' }}
                      >
                        {shelters.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.area})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid">
        <section className="card">
          <div className="card-head">
            <h2>
              {t(lang, 'availableBundles')} ({availableBundles.length})
            </h2>
            <span className="muted">Cold-night urgency + distance ranked</span>
          </div>

          {availableBundles.length === 0 ? (
            <p className="muted">No available bundles right now.</p>
          ) : (
            <div className="list">
              {availableBundles.map((b) => {
                const origin = pointMap.get(b.collectionPointId);
                const suggestions = getSuggestedMatchesForBundle(b, origin, shelters, needs, {
                  tempByShelterId: nightTemps,
                });
                const bestMatch = suggestions[0];
                const chosenShelterId =
                  selectedShelters[b.id] ?? bestMatch?.shelter.id ?? shelters[0]?.id ?? '';

                return (
                  <div key={b.id} className="bundle-card">
                    <div className="bundle-top">
                      <div>
                        <strong>
                          {b.quantity} ×{' '}
                          {b.itemType === 'BLANKET' ? t(lang, 'blanket') : t(lang, 'jacket')}
                          {b.size ? ` (${b.size})` : ''}
                        </strong>
                        <div className="muted">
                          {origin?.name ?? 'Unknown point'} ({origin?.area ?? '—'})
                        </div>
                      </div>
                      <span className="tag">{t(lang, 'statusAVAILABLE')}</span>
                    </div>

                    {bestMatch ? (
                      <div className="match-box">
                        <div className="inline-actions" style={{ justifyContent: 'space-between' }}>
                          <span>
                            <strong>{t(lang, 'suggestedMatch')}:</strong> {bestMatch.shelter.name} ·{' '}
                            {bestMatch.reason}
                          </span>
                          {isColdPriority(bestMatch.nightTempC) && (
                            <span className="tag COLD">❄ {t(lang, 'coldPriority')}</span>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="muted">No open need yet — pick a shelter below.</div>
                    )}

                    <div className="inline-actions">
                      <select
                        aria-label={`Destination shelter for bundle ${b.id}`}
                        value={chosenShelterId}
                        onChange={(e) =>
                          setSelectedShelters((prev) => ({ ...prev, [b.id]: e.target.value }))
                        }
                        style={{ flex: 1, minWidth: 180 }}
                      >
                        {suggestions.map((m) => (
                          <option key={m.shelter.id} value={m.shelter.id}>
                            ★ {m.shelter.name} ({m.shelter.area}
                            {m.nightTempC !== undefined ? `, ${m.nightTempC}°C` : ''}) —{' '}
                            {m.remainingNeed} {t(lang, 'needed')}
                          </option>
                        ))}
                        {shelters
                          .filter((s) => !suggestions.some((m) => m.shelter.id === s.id))
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.area})
                            </option>
                          ))}
                      </select>

                      <button
                        type="button"
                        className="sm"
                        disabled={busyKey === `claim:${b.id}` || !chosenShelterId}
                        onClick={() => handleClaim(b.id, chosenShelterId)}
                      >
                        {busyKey === `claim:${b.id}` ? t(lang, 'claiming') : t(lang, 'claimBundle')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {claimedBundles.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <div className="muted" style={{ fontWeight: 600, marginBottom: 6 }}>
                In transit ({claimedBundles.length})
              </div>
              <ul className="list">
                {claimedBundles.map((b) => (
                  <li key={b.id}>
                    <strong>
                      {b.quantity} ×{' '}
                      {b.itemType === 'BLANKET' ? t(lang, 'blanket') : t(lang, 'jacket')}
                    </strong>
                    <span className="muted">{pointMap.get(b.collectionPointId)?.name}</span>
                    <span className={`tag ${b.status}`}>
                      {b.claimedBy === volunteerId || b.claimedBy?.startsWith(`${volunteerId}#`)
                        ? 'YOURS · '
                        : ''}
                      {b.status === 'CLAIMED'
                        ? t(lang, 'statusCLAIMED')
                        : t(lang, 'statusPICKED_UP')}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>
              {t(lang, 'openNeeds')} ({openNeeds.length})
            </h2>
            <span className="muted">Sorted coldest night first</span>
          </div>

          {openNeeds.length === 0 ? (
            <p className="muted">{t(lang, 'allNeedsMet')}</p>
          ) : (
            <ul className="list">
              {openNeeds.map((n) => {
                const shelter = shelterMap.get(n.shelterId);
                const tempC = nightTemps[n.shelterId];
                const remaining = Math.max(0, n.quantityNeeded - n.quantityFulfilled);
                const pct =
                  n.quantityNeeded > 0
                    ? Math.min(100, Math.round((n.quantityFulfilled / n.quantityNeeded) * 100))
                    : 100;

                return (
                  <li key={n.id} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                    <div className="inline-actions" style={{ justifyContent: 'space-between' }}>
                      <div>
                        <strong>{shelter?.name ?? 'Unknown shelter'}</strong>{' '}
                        <span className="muted">({shelter?.area ?? '—'})</span>
                        {tempC !== undefined && (
                          <span className="tag COLD" style={{ marginLeft: 6 }}>
                            {tempC}°C {t(lang, 'tonightTemp')}
                          </span>
                        )}
                      </div>
                      <span className="tag">
                        {remaining} {n.itemType === 'BLANKET' ? t(lang, 'blanket') : t(lang, 'jacket')}{' '}
                        {t(lang, 'needed')}
                      </span>
                    </div>
                    <div className="muted">
                      {t(lang, 'fulfilled')} {n.quantityFulfilled} / {n.quantityNeeded}
                    </div>
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
