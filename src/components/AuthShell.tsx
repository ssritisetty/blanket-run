import type { ReactNode } from 'react';
import { Authenticator, useAuthenticator } from '@aws-amplify/ui-react';
import { SnowfallCanvas } from './SnowfallCanvas';
import { WinterScene } from './WinterScene';

interface AuthShellProps {
  children: ReactNode;
}

/**
 * High-craft winter showcase shell around the AWS Amplify Cognito Authenticator.
 */
export function AuthShell({ children }: AuthShellProps) {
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
            <div className="pillar-pill">🗺 Amazon Location Multi-Stop Routes</div>
            <div className="pillar-pill">🎙 Telugu / Hindi Voice &amp; AI Photo Intake</div>
          </div>
        </section>

        <section className="auth-card-wrap">
          <div className="auth-card-header">
            <span className="auth-badge">Coordinator &amp; Volunteer Portal</span>
            <h2>Sign in to Blanket Run</h2>
          </div>
          {children}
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
