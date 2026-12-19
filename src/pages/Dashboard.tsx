import { CollisionProofPanel } from '../components/CollisionProofPanel';
import { LiveMap } from '../components/LiveMap';
import { ProofPhotoThumbnail } from '../components/ProofPhotoThumbnail';
import type { BlanketRunDataState } from '../lib/useBlanketRunData';
import { useNightTemperatures } from '../lib/weather';

interface DashboardProps {
  data: BlanketRunDataState;
}

export default function Dashboard({ data }: DashboardProps) {
  const { points, bundles, shelters, needs, deliveries } = data;
  const nightTemps = useNightTemperatures(shelters);

  const pointMap = new Map(points.map((p) => [p.id, p]));
  const shelterMap = new Map(shelters.map((s) => [s.id, s]));
  const bundleMap = new Map(bundles.map((b) => [b.id, b]));

  const sumBundles = (statusFilter?: string[], typeFilter?: 'BLANKET' | 'JACKET') =>
    bundles
      .filter(
        (b) =>
          (!statusFilter || statusFilter.includes(b.status)) &&
          (!typeFilter || b.itemType === typeFilter),
      )
      .reduce((acc, b) => acc + b.quantity, 0);

  const totalCollected = sumBundles();
  const totalAvailable = sumBundles(['AVAILABLE']);
  const totalClaimed = sumBundles(['CLAIMED', 'PICKED_UP']);
  const totalDelivered = sumBundles(['DELIVERED']);

  const totalNeeded = needs.reduce((acc, n) => acc + n.quantityNeeded, 0);
  const totalFulfilled = needs.reduce((acc, n) => acc + n.quantityFulfilled, 0);
  const totalUnmet = needs.reduce(
    (acc, n) => acc + Math.max(0, n.quantityNeeded - n.quantityFulfilled),
    0,
  );

  const unmetBlankets = needs
    .filter((n) => n.itemType === 'BLANKET')
    .reduce((acc, n) => acc + Math.max(0, n.quantityNeeded - n.quantityFulfilled), 0);
  const unmetJackets = needs
    .filter((n) => n.itemType === 'JACKET')
    .reduce((acc, n) => acc + Math.max(0, n.quantityNeeded - n.quantityFulfilled), 0);

  // Build volunteer leaderboard from DELIVERED deliveries
  const leaderboardMap = new Map<
    string,
    { label: string; deliveriesCount: number; itemsCount: number }
  >();
  for (const d of deliveries) {
    if (d.status !== 'DELIVERED') continue;
    const bundle = bundleMap.get(d.bundleId);
    const items = bundle?.quantity ?? 0;
    const existing = leaderboardMap.get(d.volunteerId);
    const label = d.volunteerLabel || existing?.label || `Volunteer ${d.volunteerId.slice(0, 6)}`;
    leaderboardMap.set(d.volunteerId, {
      label,
      deliveriesCount: (existing?.deliveriesCount ?? 0) + 1,
      itemsCount: (existing?.itemsCount ?? 0) + items,
    });
  }
  const leaderboard = [...leaderboardMap.entries()]
    .map(([id, stats]) => ({ id, ...stats }))
    .sort((a, b) => b.itemsCount - a.itemsCount || b.deliveriesCount - a.deliveriesCount);

  return (
    <div>
      {data.lastLiveEvent?.ok && (
        <div className="banner info">
          <strong>Live AppSync Event ({data.lastLiveEvent.code}):</strong>{' '}
          {data.lastLiveEvent.message}
        </div>
      )}

      <section className="kpi-grid" aria-label="Inventory totals">
        <div className="kpi-card">
          <div className="kpi-label">Collected</div>
          <div className="kpi-value">{totalCollected}</div>
          <div className="kpi-sub">
            {sumBundles(undefined, 'BLANKET')} blankets · {sumBundles(undefined, 'JACKET')} jackets
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Available</div>
          <div className="kpi-value">{totalAvailable}</div>
          <div className="kpi-sub">Ready for pickup</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Claimed / In Transit</div>
          <div className="kpi-value">{totalClaimed}</div>
          <div className="kpi-sub">30m lock on claimed stock</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Delivered</div>
          <div className="kpi-value">{totalDelivered}</div>
          <div className="kpi-sub">
            {totalFulfilled} of {totalNeeded} shelter units filled
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Unmet Needs</div>
          <div className="kpi-value" style={{ color: totalUnmet > 0 ? '#fb923c' : '#34d399' }}>
            {totalUnmet}
          </div>
          <div className="kpi-sub">
            {unmetBlankets} blankets · {unmetJackets} jackets
          </div>
        </div>
      </section>

      <div className="grid" style={{ marginBottom: 16 }}>
        <section className="card">
          <div className="card-head">
            <h2>Citywide relief map</h2>
            <span className="muted">
              {points.length} collection points · {shelters.length} shelters
            </span>
          </div>
          <LiveMap
            points={points}
            shelters={shelters}
            needs={needs}
            routeStops={[]}
            nightTemps={nightTemps}
          />
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Volunteer leaderboard</h2>
            <span className="muted">Ranked by items delivered</span>
          </div>
          {leaderboard.length === 0 ? (
            <p className="muted">No completed deliveries yet.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Volunteer</th>
                    <th>Runs</th>
                    <th>Items Delivered</th>
                  </tr>
                </thead>
                <tbody>
                  {leaderboard.map((row, idx) => (
                    <tr key={row.id}>
                      <td>
                        <strong>#{idx + 1}</strong>
                      </td>
                      <td>{row.label}</td>
                      <td>{row.deliveriesCount}</td>
                      <td>
                        <span className="tag">{row.itemsCount}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <div className="grid">
        <section className="card">
          <div className="card-head">
            <h2>Shelter fulfillment breakdown</h2>
            <span className="muted">{shelters.length} shelters</span>
          </div>

          {needs.length === 0 ? (
            <p className="muted">No shelter needs logged yet.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Shelter</th>
                    <th>Tonight</th>
                    <th>Item</th>
                    <th>Fulfilled</th>
                    <th>Unmet</th>
                  </tr>
                </thead>
                <tbody>
                  {needs.map((n) => {
                    const shelter = shelterMap.get(n.shelterId);
                    const unmet = Math.max(0, n.quantityNeeded - n.quantityFulfilled);
                    const tempC = nightTemps[n.shelterId];
                    return (
                      <tr key={n.id}>
                        <td>
                          {shelter?.name ?? 'Unknown'}{' '}
                          <span className="muted">({shelter?.area ?? '—'})</span>
                        </td>
                        <td>{tempC !== undefined ? `${tempC}°C` : '—'}</td>
                        <td>{n.itemType.toLowerCase()}</td>
                        <td>
                          {n.quantityFulfilled} / {n.quantityNeeded}
                        </td>
                        <td>
                          <span className={`tag ${unmet === 0 ? 'DELIVERED' : ''}`}>{unmet}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Recent deliveries &amp; S3 proof photos</h2>
            <span className="muted">{deliveries.length} records</span>
          </div>

          {deliveries.length === 0 ? (
            <p className="muted">No claims or deliveries recorded yet.</p>
          ) : (
            <ul className="list">
              {[...deliveries]
                .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
                .slice(0, 10)
                .map((d) => {
                  const bundle = bundleMap.get(d.bundleId);
                  const point = bundle ? pointMap.get(bundle.collectionPointId) : undefined;
                  const shelter = d.shelterId ? shelterMap.get(d.shelterId) : undefined;
                  return (
                    <li key={d.id} style={{ justifyContent: 'space-between' }}>
                      <div>
                        <strong>
                          {bundle ? `${bundle.quantity} × ${bundle.itemType.toLowerCase()}` : d.bundleId}
                        </strong>
                        <div className="muted">
                          {point?.name ?? 'Pickup'} → {shelter?.name ?? 'Shelter'}
                          {d.volunteerLabel ? ` · ${d.volunteerLabel}` : ''}
                        </div>
                      </div>
                      <div className="inline-actions">
                        {d.proofPhotoKey && <ProofPhotoThumbnail photoKey={d.proofPhotoKey} />}
                        <span className={`tag ${d.status}`}>{d.status}</span>
                      </div>
                    </li>
                  );
                })}
            </ul>
          )}
        </section>
      </div>

      <CollisionProofPanel data={data} nightTemps={nightTemps} />
    </div>
  );
}
