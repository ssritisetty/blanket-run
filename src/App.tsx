import { useEffect, useRef, useState } from 'react';
import { fetchAuthSession } from 'aws-amplify/auth';
import { useAuthenticator } from '@aws-amplify/ui-react';
import { client } from './client';
import { SnowfallCanvas } from './components/SnowfallCanvas';
import { WinterScene } from './components/WinterScene';
import { LANG_LABELS, t, type Lang } from './lib/i18n';
import { useBlanketRunData } from './lib/useBlanketRunData';
import Coordinator from './pages/Coordinator';
import Dashboard from './pages/Dashboard';
import Volunteer from './pages/Volunteer';

type Tab = 'volunteer' | 'coordinator' | 'dashboard';

export default function App() {
  const { user, signOut } = useAuthenticator((ctx) => [ctx.user]);
  const [groups, setGroups] = useState<string[] | null>(null);
  const [tab, setTab] = useState<Tab | null>(null);
  const [lang, setLang] = useState<Lang>('en');
  const [snowEnabled, setSnowEnabled] = useState(true);
  const autoSeededRef = useRef(false);
  const data = useBlanketRunData();

  useEffect(() => {
    if (!data.loading && data.points.length === 0 && !autoSeededRef.current) {
      autoSeededRef.current = true;
      client.mutations
        .bootstrapDemo({ reset: false })
        .then(() => data.refresh())
        .catch(() => undefined);
    }
  }, [data]);

  useEffect(() => {
    let active = true;
    fetchAuthSession().then((session) => {
      if (!active) return;
      const g = session.tokens?.accessToken.payload['cognito:groups'];
      const parsed = Array.isArray(g) ? (g as string[]) : [];
      setGroups(parsed);
      setTab((prev) => prev ?? (parsed.includes('coordinator') ? 'coordinator' : 'volunteer'));
    });
    return () => {
      active = false;
    };
  }, [user]);

  const isCoordinator = groups?.includes('coordinator') ?? false;
  const activeTab: Tab =
    tab === 'coordinator' && !isCoordinator ? 'volunteer' : (tab ?? 'volunteer');

  const availableCount = data.bundles.filter((b) => b.status === 'AVAILABLE').length;
  const deliveredItems = data.bundles
    .filter((b) => b.status === 'DELIVERED')
    .reduce((acc, b) => acc + b.quantity, 0);
  const activeShelters = data.shelters.length;

  return (
    <div className="winter-backdrop">
      <SnowfallCanvas enabled={snowEnabled} density={48} />

      <div className="app">
        <header className="topbar">
          <div className="brand-group">
            <img src="/favicon.svg" alt="" className="brand-logo" />
            <div>
              <h1>{t(lang, 'appTitle')}</h1>
              <div className="brand-sub">Winter Relief Command</div>
            </div>
            <span className="live-pill" title="Connected to AWS AppSync subscriptions">
              <span className="live-dot" />
              {data.liveConnected ? t(lang, 'liveSync') : t(lang, 'connecting')}
            </span>
          </div>

          {groups !== null && (
            <nav className="nav-tabs" aria-label="Views">
              {isCoordinator && (
                <button
                  type="button"
                  className={`nav-tab ${activeTab === 'coordinator' ? 'active' : ''}`}
                  onClick={() => setTab('coordinator')}
                >
                  {t(lang, 'tabCoordinator')}
                </button>
              )}
              <button
                type="button"
                className={`nav-tab ${activeTab === 'volunteer' ? 'active' : ''}`}
                onClick={() => setTab('volunteer')}
              >
                {t(lang, 'tabVolunteer')}
              </button>
              <button
                type="button"
                className={`nav-tab ${activeTab === 'dashboard' ? 'active' : ''}`}
                onClick={() => setTab('dashboard')}
              >
                {t(lang, 'tabDashboard')}
              </button>
            </nav>
          )}

          <div className="who">
            <button
              type="button"
              className={`ghost sm snow-toggle ${snowEnabled ? 'active' : ''}`}
              onClick={() => setSnowEnabled((prev) => !prev)}
              title="Toggle falling snow animation"
            >
              ❄ {snowEnabled ? 'Snow On' : 'Snow Off'}
            </button>

            <select
              aria-label="Language"
              className="lang-select"
              value={lang}
              onChange={(e) => setLang(e.target.value as Lang)}
            >
              {Object.entries(LANG_LABELS).map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>

            <span className="who-user">
              {user?.signInDetails?.loginId ?? user?.username}
              {groups && <em> · {isCoordinator ? 'coordinator' : 'volunteer'}</em>}
            </span>
            <button type="button" className="ghost sm" onClick={signOut}>
              {t(lang, 'signOut')}
            </button>
          </div>
        </header>

        <section className="winter-hero-banner" aria-label="Tonight's winter relief overview">
          <div className="hero-copy">
            <div className="hero-eyebrow">
              <span className="hearth-spark" />
              Warmth Over Cold · Live AWS Coordination
            </div>
            <h2>Every blanket reaches a cold shelter before midnight.</h2>
            <p>
              Collision-proof DynamoDB claims, cold-night priority routing, live QR hand-offs, and
              instant mid-route shelter alerts.
            </p>
            <div className="hero-chips">
              <span className="hero-chip">
                <strong>{availableCount}</strong> open bundles ready
              </span>
              <span className="hero-chip warm">
                <strong>{deliveredItems}</strong> items delivered
              </span>
              <span className="hero-chip">
                <strong>{activeShelters}</strong> active night shelters
              </span>
            </div>
          </div>

          <div className="hero-art">
            <WinterScene compact />
          </div>
        </section>

        <main>
          {groups === null || data.loading ? (
            <div className="card loading-card">
              <span className="live-dot" />
              <span>Loading live winter relief inventory from AWS…</span>
            </div>
          ) : activeTab === 'coordinator' && isCoordinator ? (
            <Coordinator data={data} />
          ) : activeTab === 'dashboard' ? (
            <Dashboard data={data} />
          ) : (
            <Volunteer
              data={data}
              volunteerId={user?.userId ?? user?.username ?? ''}
              lang={lang}
            />
          )}
        </main>
      </div>
    </div>
  );
}
