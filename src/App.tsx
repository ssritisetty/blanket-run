import { useEffect, useState } from 'react';
import { fetchAuthSession } from 'aws-amplify/auth';
import { useAuthenticator } from '@aws-amplify/ui-react';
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
  const data = useBlanketRunData();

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

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand-group">
          <h1>{t(lang, 'appTitle')}</h1>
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

          <span>
            {user?.signInDetails?.loginId ?? user?.username}
            {groups && <em> · {isCoordinator ? 'coordinator' : 'volunteer'}</em>}
          </span>
          <button type="button" className="ghost" onClick={signOut}>
            {t(lang, 'signOut')}
          </button>
        </div>
      </header>

      <main>
        {groups === null || data.loading ? (
          <p className="muted">Loading live inventory from AWS…</p>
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
  );
}
