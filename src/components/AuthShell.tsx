import { useEffect, useState, type ReactNode } from 'react';
import { signIn, signOut } from 'aws-amplify/auth';
import { Authenticator, useAuthenticator } from '@aws-amplify/ui-react';
import { client } from '../client';
import { SnowfallCanvas } from './SnowfallCanvas';
import { WinterScene } from './WinterScene';

const DEMO_PASSWORD = ['WinterRun', '#2026'].join('');

const DEMO_ACCOUNTS = [
  {
    label: 'Coordinator',
    roleNote: 'Add stock, shelters, needs & alerts',
    email: 'coordinator@blanketrun.test',
  },
  {
    label: 'Volunteer 1',
    roleNote: 'Claim bundles, QR & deliveries',
    email: 'volunteer1@blanketrun.test',
  },
  {
    label: 'Volunteer 2',
    roleNote: 'Test double-claim concurrency',
    email: 'volunteer2@blanketrun.test',
  },
] as const;

interface AuthShellProps {
  children: ReactNode;
}

/**
 * High-craft winter showcase shell around the AWS Amplify Cognito Authenticator,
 * with automatic demo bootstrap and 1-click Hackathon judge demo logins.
 */
export function AuthShell({ children }: AuthShellProps) {
  const [bootStatus, setBootStatus] = useState<'idle' | 'ready' | 'error'>('idle');
  const [signingInEmail, setSigningInEmail] = useState<string | null>(null);
  const [demoError, setDemoError] = useState('');

  useEffect(() => {
    let active = true;
    client.mutations
      .bootstrapDemo({ reset: false }, { authMode: 'iam' })
      .then((res) => {
        if (!active) return;
        if (res.data?.ok) {
          setBootStatus('ready');
        } else {
          setBootStatus('error');
        }
      })
      .catch(() => {
        if (active) setBootStatus('error');
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleDemoLogin(email: string) {
    setDemoError('');
    setSigningInEmail(email);
    try {
      if (bootStatus !== 'ready') {
        await client.mutations.bootstrapDemo({ reset: false }, { authMode: 'iam' });
        setBootStatus('ready');
      }
      try {
        await signOut();
      } catch {
        // ignore if no current session
      }
      const res = await signIn({ username: email, password: DEMO_PASSWORD });
      if (!res.isSignedIn) {
        setDemoError(`Sign-in requires next step: ${res.nextStep.signInStep}`);
      }
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : 'Demo sign-in failed');
    } finally {
      setSigningInEmail(null);
    }
  }

  return (
    <div className="auth-shell">
      <SnowfallCanvas density={64} />

      <div className="auth-layout">
        <section className="auth-showcase">
          <div className="brand-kicker">
            <span className="kicker-dot" />
            AWS Winter Hacks · Real-Time Winter Relief Logistics
          </div>

          <h1 className="auth-title">
            Warmth, delivered <span>before midnight falls.</span>
          </h1>

          <p className="auth-lead">
            <strong>Blanket Run</strong> connects donated winter blankets &amp; jackets with the
            coldest night shelters in real time—preventing double-claims, routing volunteers
            around mid-route changes, and tracking every hand-off with QR &amp; S3 proof.
          </p>

          <WinterScene />

          <div className="auth-pillars">
            <div className="pillar-pill">❄ Cold-Night Priority</div>
            <div className="pillar-pill">⚡ Collision-Proof DynamoDB Claims</div>
            <div className="pillar-pill">🗺 Multi-Stop Route Optimization</div>
            <div className="pillar-pill">🌐 English · తెలుగు · हिन्दी</div>
          </div>
        </section>

        <section className="auth-card-wrap">
          <div className="auth-card-header">
            <span className="auth-badge">Coordinator &amp; Volunteer Portal</span>
            <h2>Sign in to Blanket Run</h2>
          </div>

          <div className="auth-amplify-box">{children}</div>

          <div className="demo-login-box">
            <div className="demo-login-head">
              <span>1-Click Judge Demo Access</span>
              <span className="demo-pw">Password: {DEMO_PASSWORD}</span>
            </div>
            {demoError && <div className="banner error">{demoError}</div>}
            <div className="demo-btn-grid">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  className="ghost sm demo-login-btn"
                  disabled={signingInEmail !== null}
                  onClick={() => void handleDemoLogin(acc.email)}
                  title={`${acc.email} — ${acc.roleNote}`}
                >
                  <strong>{signingInEmail === acc.email ? 'Signing in…' : acc.label}</strong>
                  <span>{acc.roleNote}</span>
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

interface AuthGateProps {
  app: ReactNode;
}

export function AuthGate({ app }: AuthGateProps) {
  const { authStatus } = useAuthenticator((ctx) => [ctx.authStatus]);

  if (authStatus === 'authenticated') {
    return <>{app}</>;
  }

  return (
    <AuthShell>
      <Authenticator />
    </AuthShell>
  );
}
