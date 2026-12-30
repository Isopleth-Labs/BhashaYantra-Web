import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Gauge, Languages, Laptop, LockKeyhole, LogOut, ShieldCheck, Sparkles, Target, Trophy } from "lucide-react";

import signInArtwork from "@/assets/auth/bhashayantra-login-courtyard.webp";
import loginStudyArtwork from "@/assets/auth/bhashayantra-login-study-v5.webp";
import brandMedallion from "@/assets/splash/bhashayantra-medallion.webp";
import { Effect } from "@/components/animate-ui/primitives/effects/effect";
import { Fade } from "@/components/animate-ui/primitives/effects/fade";
import { Button } from "@/components/ui/button";
import { registerCurrentDevice } from "@/data/supabase/device-licensing";
import type { AccountWorkspaceRole } from "@/domain/accounts/account-workspaces";
import { WorkspaceLoginPanel } from "@/features/settings/WorkspaceLoginPanel";
import { useWorkspaceAuth } from "@/features/settings/useWorkspaceAuth";
import { websitePlan } from "@/features/billing/website-plan";
import { BhashaYantraSplash } from "@/features/auth/BhashaYantraSplash";
import "@/features/auth/AppEntryGate.css";
import "@/features/auth/SignInScreen.css";

const WIKI_URL = "https://github.com/Isopleth-Labs/BhashaYantra/wiki";
const PricingWorkspace = lazy(() => import("@/features/billing/PricingWorkspace").then(module => ({ default: module.PricingWorkspace })));
const STARTUP_MOTION = "(prefers-reduced-motion: no-preference)";

type DeviceGate = {
  readonly request?: string;
  readonly status: "idle" | "checking" | "allowed" | "blocked" | "error";
  readonly activeDevices: number;
  readonly allowedDevices: number;
  readonly leaseExpiresAt?: number;
  readonly leaseWallExpiresAt?: number;
};

function leaseRemaining(gate: DeviceGate) {
  // Both clocks must agree: monotonic time prevents a clock rollback from
  // extending access, while wall time covers devices where it pauses in sleep.
  return Math.min((gate.leaseExpiresAt ?? 0) - performance.now(), (gate.leaseWallExpiresAt ?? 0) - Date.now());
}

export const DEVICE_LICENSE_TIMING = Object.freeze({
  refreshIntervalMs: 4 * 60_000,
  leaseMs: 5 * 60_000,
  requestTimeoutMs: 15_000,
  focusThrottleMs: 90_000,
});

function BrandSplash({ status = "Initializing typing workspace", exiting = false }: { readonly status?: string; readonly exiting?: boolean }) {
  return <BhashaYantraSplash theme="dark" status={status} exiting={exiting} />;
}

function AccessEnded() {
  const auth = useWorkspaceAuth();
  const suspended = auth.identity?.status === "suspended";
  const [showPricing, setShowPricing] = useState(() => auth.identity?.status === "expired" && !!websitePlan());

  if (showPricing && !suspended) {
    return <Suspense fallback={<p role="status">Opening plans…</p>}><PricingWorkspace onBack={() => setShowPricing(false)} /></Suspense>;
  }

  return (
    <main className="entry-screen entry-device-screen">
      <section className="entry-access-card">
        <span className="entry-eyebrow"><ShieldCheck /> SECURE ACCOUNT</span>
        <h1>{suspended ? "Account access is suspended" : "Your free trial has ended"}</h1>
        <p>Your account and progress stay safe. Choose a plan to continue using the complete workspace.</p>
        <div className="entry-access-actions">
          {!suspended && <Button onClick={() => setShowPricing(true)}><Sparkles /> Buy Pro</Button>}
          <Button variant="outline" onClick={() => void auth.signOut()}><LogOut /> Log out</Button>
          <a href="/" target="_top">Back to website</a>
        </div>
      </section>
    </main>
  );
}

function DeviceAccessEnded({ gate, onRetry }: { readonly gate: DeviceGate; readonly onRetry: () => void }) {
  const auth = useWorkspaceAuth();
  const blocked = gate.status === "blocked";
  return (
    <main className="entry-screen entry-device-screen">
      <section className="entry-access-card">
        <span className="entry-access-icon"><Laptop /></span>
        <span className="entry-eyebrow"><LockKeyhole /> DEVICE LICENCE</span>
        <h1>{blocked ? "This browser's access was not approved" : "Device licence could not be verified"}</h1>
        <p>{blocked ? `Check your account access or contact support about this device. The server reports ${gate.activeDevices} active device${gate.activeDevices === 1 ? "" : "s"} and an allowance of ${gate.allowedDevices}.` : "We could not confirm this browser's licence. Check your connection and try again. Contact support if the problem continues."}</p>
        <div className="entry-access-actions">
          {!blocked && <Button onClick={onRetry}>Try again</Button>}
          <Button variant="outline" onClick={() => void auth.signOut()}><LogOut /> Log out</Button>
          <a href="/support" target="_top">Device licence help</a>
          <a href="/" target="_top">Back to website</a>
        </div>
      </section>
    </main>
  );
}

export function AppEntryGate({ children }: { readonly children: ReactNode }) {
  const auth = useWorkspaceAuth();
  const [showStartupSplash] = useState(() => window.matchMedia?.(STARTUP_MOTION).matches ?? true);
  const [splashComplete, setSplashComplete] = useState(false);
  const [splashExiting, setSplashExiting] = useState(false);
  const [selectedRole, setSelectedRole] = useState<AccountWorkspaceRole>("student");
  const [deviceGate, setDeviceGate] = useState<DeviceGate>({ status: "idle", activeDevices: 0, allowedDevices: 1 });
  const [deviceRetry, setDeviceRetry] = useState(0);
  const latestDeviceGate = useRef(deviceGate);
  const deviceRequest = `${auth.identity?.userId ?? ""}:${auth.identity?.deviceLimit ?? 1}`;
  // Suspended timers may resume after a render. A stored grant cannot keep
  // protected children visible after its lease merely because its callback
  // has not run yet.
  const deviceStatus = deviceGate.request !== deviceRequest ? "checking"
    : deviceGate.status === "allowed" && leaseRemaining(deviceGate) <= 0 ? "error"
      : deviceGate.status;

  useEffect(() => {
    if (!showStartupSplash) return;
    const exitTimer = window.setTimeout(() => setSplashExiting(true), 3_750);
    const completeTimer = window.setTimeout(() => setSplashComplete(true), 4_450);
    return () => { window.clearTimeout(exitTimer); window.clearTimeout(completeTimer); };
  }, [showStartupSplash]);

  useEffect(() => {
    const allowedDevices = auth.identity?.deviceLimit ?? 1;
    const publish = (next: DeviceGate) => {
      latestDeviceGate.current = next;
      setDeviceGate(next);
    };
    if (!auth.identity?.hasAccess) {
      publish({ request: deviceRequest, status: "idle", activeDevices: 0, allowedDevices });
      return;
    }
    let active = true;
    let pending = false;
    let requestGeneration = 0;
    let lastAttemptAt = Number.NEGATIVE_INFINITY;
    let requestTimer: ReturnType<typeof setTimeout> | undefined;
    let leaseTimer: ReturnType<typeof setTimeout> | undefined;
    const hasLease = () => {
      const gate = latestDeviceGate.current;
      return gate.request === deviceRequest && gate.status === "allowed"
        && leaseRemaining(gate) > 0;
    };
    const expireLease = () => {
      const gate = latestDeviceGate.current;
      if (!active || gate.request !== deviceRequest || gate.status !== "allowed") return;
      const remaining = leaseRemaining(gate);
      if (remaining > 0) {
        leaseTimer = setTimeout(expireLease, remaining);
        return;
      }
      // A suspended tab or stalled request cannot extend a previous grant.
      requestGeneration += 1;
      pending = false;
      clearTimeout(requestTimer);
      publish({ request: deviceRequest, status: "error", activeDevices: gate.activeDevices, allowedDevices });
    };
    const scheduleLeaseExpiry = () => {
      clearTimeout(leaseTimer);
      const remaining = leaseRemaining(latestDeviceGate.current);
      if (hasLease()) leaseTimer = setTimeout(expireLease, remaining);
    };
    const verify = (force = false) => {
      const startedAt = performance.now();
      const startedWallAt = Date.now();
      if (!active || pending || (!force && startedAt - lastAttemptAt < DEVICE_LICENSE_TIMING.focusThrottleMs)) return;
      lastAttemptAt = startedAt;
      pending = true;
      const generation = ++requestGeneration;
      if (!hasLease()) publish({ request: deviceRequest, status: "checking", activeDevices: 0, allowedDevices });
      const failed = () => {
        if (!active || generation !== requestGeneration) return;
        requestGeneration += 1;
        pending = false;
        clearTimeout(requestTimer);
        if (!hasLease()) publish({ request: deviceRequest, status: "error", activeDevices: 0, allowedDevices });
      };
      requestTimer = setTimeout(failed, DEVICE_LICENSE_TIMING.requestTimeoutMs);
      void registerCurrentDevice().then((result) => {
        if (!active || generation !== requestGeneration) return;
        if (Math.max(performance.now() - startedAt, Date.now() - startedWallAt) >= DEVICE_LICENSE_TIMING.requestTimeoutMs) {
          failed();
          return;
        }
        pending = false;
        clearTimeout(requestTimer);
        publish({
          request: deviceRequest,
          status: result.allowed ? "allowed" : "blocked",
          activeDevices: result.activeDevices,
          allowedDevices: result.allowedDevices,
          leaseExpiresAt: result.allowed ? performance.now() + DEVICE_LICENSE_TIMING.leaseMs : undefined,
          leaseWallExpiresAt: result.allowed ? Date.now() + DEVICE_LICENSE_TIMING.leaseMs : undefined,
        });
        scheduleLeaseExpiry();
      }).catch(failed);
    };
    const onReturn = () => {
      if (document.visibilityState === "hidden") return;
      expireLease();
      verify(!hasLease());
    };
    scheduleLeaseExpiry();
    verify(true);
    const interval = setInterval(() => verify(true), DEVICE_LICENSE_TIMING.refreshIntervalMs);
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      active = false;
      requestGeneration += 1;
      clearInterval(interval);
      clearTimeout(requestTimer);
      clearTimeout(leaseTimer);
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [auth.identity?.deviceLimit, auth.identity?.hasAccess, auth.identity?.userId, auth.sessionRevision, deviceRequest, deviceRetry]);

  if (showStartupSplash && !splashComplete) return <BrandSplash exiting={splashExiting} />;
  if (auth.identity?.hasAccess && (deviceStatus === "idle" || deviceStatus === "checking")) return <BrandSplash status="Registering this licensed device" />;
  if (auth.identity?.hasAccess && deviceStatus === "allowed") return children;
  if (auth.identity?.hasAccess && (deviceStatus === "blocked" || deviceStatus === "error")) return <DeviceAccessEnded gate={{ ...deviceGate, status: deviceStatus }} onRetry={() => setDeviceRetry(retry => retry + 1)} />;
  if (auth.identity) return <AccessEnded />;

  return (
    <WorkspaceLoginPanel
      presentation="entry"
      auth={auth}
      selectedRole={selectedRole}
      onSelectedRoleChange={setSelectedRole}
      renderEntry={(form, view) => view === "registration" ? <RegistrationEntry>{form}</RegistrationEntry> : <SignInEntry>{form}</SignInEntry>}
    />
  );
}

function SignInEntry({ children }: { children: ReactNode }) {
  return (
    <main className="entry-signin entry-screen-reveal">
      <div className="entry-signin-scene">
        <img className="entry-signin-art" src={signInArtwork} alt="" width={1254} height={1254} fetchPriority="high" />
        <a href="/" target="_top" className="entry-signin-brand" aria-label="BhashaYantra website">
          <img src={brandMedallion} alt="" />
          <span>
            <strong>Bhasha<span>Yantra</span></strong>
            <small>Professional Typing Workstation</small>
          </span>
        </a>
      </div>
      <svg className="entry-signin-edge" viewBox="0 0 1000 900" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <radialGradient id="entry-signin-parchment" cx=".76" cy=".38" r=".64">
            <stop stopColor="#fcf4e6" />
            <stop offset="1" stopColor="var(--signin-paper)" />
          </radialGradient>
          <linearGradient id="entry-signin-gold-edge" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#ba8543" />
            <stop offset=".21" stopColor="#f6daa3" />
            <stop offset=".48" stopColor="#9c692d" />
            <stop offset=".72" stopColor="#f8dfa6" />
            <stop offset="1" stopColor="#ab783b" />
          </linearGradient>
        </defs>
        <path d="M669-10H1010V910H268C315 900 305 841 370 829C408 820 390 756 466 738C470 707 418 687 449 628C466 598 486 589 512 586C517 528 580 518 600 481C640 413 578 364 605 305C580 296 548 263 559 225C576 167 648 164 650 109C598 96 619 18 669-10Z" fill="url(#entry-signin-parchment)" stroke="url(#entry-signin-gold-edge)" strokeWidth="9" />
      </svg>
      <section className="entry-signin-panel" aria-labelledby="entry-signin-title">
        <div className="entry-signin-inner">
          <header className="entry-signin-heading">
            <h1 id="entry-signin-title">Welcome back</h1>
            <div className="entry-signin-rule" aria-hidden="true"><span /></div>
            <p>Sign in to your BhashaYantra account.</p>
          </header>
          {children}
          <footer>By continuing, you agree to the <a href={`${WIKI_URL}/Legal-and-Support`} target="_blank" rel="noreferrer">Terms &amp; Privacy Policy</a>.</footer>
        </div>
      </section>
    </main>
  );
}

function RegistrationEntry({ children }: { children: ReactNode }) {
  return (
    <main className="entry-screen entry-screen-reveal entry-dark entry-login-v2">
      <span className="entry-login-frame-ornaments" aria-hidden="true">
        <i className="entry-frame-corner entry-frame-corner-tl" />
        <i className="entry-frame-corner entry-frame-corner-tr" />
        <i className="entry-frame-corner entry-frame-corner-bl" />
        <i className="entry-frame-corner entry-frame-corner-br" />
        <b className="entry-frame-diamond entry-frame-diamond-top" />
        <b className="entry-frame-diamond entry-frame-diamond-bottom" />
      </span>
      <section className="entry-auth entry-login-panel" aria-label="Account access">
        <div className="entry-login-inner">
          <Effect delay={90} fade slide={{ direction: "right", offset: 12 }} transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }} className="entry-mini-brand">
            <a href="/" target="_top" className="entry-login-brand-lockup" aria-label="BhashaYantra website">
              <span className="entry-login-brand-medallion"><img src={brandMedallion} alt="" /></span>
              <span className="entry-login-brand-copy">
                <strong>Bhasha<span>Yantra</span></strong>
                <small>Professional Typing Workstation</small>
              </span>
            </a>
          </Effect>
          <Effect delay={210} fade blur={{ initialBlur: 6 }} slide={{ direction: "up", offset: 12 }} transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }} className="entry-auth-heading entry-login-heading">
            <h2>Welcome back</h2>
            <i aria-hidden="true" />
            <p>Sign in to access your account and continue<br />your typing journey.</p>
          </Effect>
          <Fade delay={330}>
            {children}
          </Fade>
          <Fade delay={470} asChild>
            <footer>By continuing, you agree to the <a href={`${WIKI_URL}/Legal-and-Support`} target="_blank" rel="noreferrer">Terms &amp; Privacy Policy</a>.</footer>
          </Fade>
        </div>
      </section>

      <section className="entry-login-illustration" aria-label="Focused multilingual typing practice">
        <span className="entry-login-divider" aria-hidden="true"><i /></span>
        <Fade delay={120} className="entry-login-artwork">
          <img src={loginStudyArtwork} alt="An engraved illustration of a learner practising multilingual typing at a desk" />
        </Fade>
        <Effect delay={520} fade slide={{ direction: "up", offset: 10 }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} className="entry-login-feature-rail" aria-label="Training outcomes">
          <span><Gauge aria-hidden="true" /><b>Improve speed</b></span>
          <span><Target aria-hidden="true" /><b>Enhance accuracy</b></span>
          <span><Languages aria-hidden="true" /><b>Master languages</b></span>
          <span><Trophy aria-hidden="true" /><b>Track progress</b></span>
        </Effect>
      </section>
    </main>
  );
}
