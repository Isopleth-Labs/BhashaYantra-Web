import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { ArrowLeft, Building2, Check, CreditCard, ExternalLink, Laptop, LoaderCircle, LockKeyhole, ShieldCheck, Sparkles, UserRound, Zap } from "lucide-react";

import { Button } from "@/components/ui/button";
import { getAccountStorageScope, getRawBrowserStorage, subscribeStorageScope } from "@/data/browser-storage";
import { invokeAuthenticatedFunction } from "@/data/supabase/authenticated-api";
import { isSupabaseConfigured, supabase } from "@/data/supabase/client";
import { BILLING_RELEASE_STATUS, DEVELOPMENT_PLAN_CATALOG, type PlanId } from "@/domain/billing/plan-catalog";
import { consumeBuyNow, websitePlan } from "./website-plan";

interface CheckoutResponse {
  readonly orderId: string;
  readonly status: "link_created" | "cancelled" | "expired";
  readonly checkoutUrl: string;
  readonly expiresAt: string;
}

interface PendingCheckout {
  readonly orderId: string;
  readonly planCode: Exclude<PlanId, "institution">;
  readonly recovery?: "received" | "unconfirmed" | "cancel" | "verify";
}

function validOrderId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u.test(value);
}

// Tab-local retry hints only. Never persist a provider URL or trust storage as
// evidence of payment. The server rechecks the authenticated owner and plan.
function restorePending(key: string): PendingCheckout | null {
  try {
    const order = JSON.parse(getRawBrowserStorage("session").getItem(key) ?? "null");
    if (!validOrderId(order?.orderId) || !DEVELOPMENT_PLAN_CATALOG.some(plan =>
      plan.id === order.planCode && plan.id !== "institution")) return null;
    const verify = order.recovery === "received" || order.recovery === "verify";
    return { orderId: order.orderId, planCode: order.planCode,
      recovery: verify ? "verify" : order.recovery === "cancel" ? "cancel" : "unconfirmed" };
  } catch { return null; }
}

async function pendingCheckout(error: unknown, selected: PendingCheckout["planCode"], expectedId?: string): Promise<PendingCheckout | null> {
  if (!(error instanceof Error) || !("context" in error) ||
      !(error.context instanceof Response)) return null;
  const { status } = error.context;
  if (status !== 409 && status !== 503) return null;
  const result = await error.context.json().catch(() => null);
  if (validOrderId(result?.orderId) && (!expectedId || result.orderId === expectedId)) {
    if (status === 409 && result.code === "PAYMENT_RECEIVED") {
      return { orderId: result.orderId, planCode: selected, recovery: "received" };
    }
    if (status === 503 && result.code === "CHECKOUT_UNCONFIRMED") {
      return { orderId: result.orderId, planCode: selected, recovery: "unconfirmed" };
    }
  }
  const order = result?.pendingOrder;
  if (expectedId || status !== 409 || result?.code !== "PENDING_CHECKOUT" || !validOrderId(order?.orderId) ||
      !DEVELOPMENT_PLAN_CATALOG.some(plan => plan.id === order.planCode && plan.id !== "institution" && plan.id !== selected)) return null;
  return { orderId: order.orderId, planCode: order.planCode };
}

interface PaymentStatusResponse {
  readonly benefitStatus: "applied" | "review_required" | "credited" | "refunded" | null;
  readonly status: "created" | "link_created" | "paid" | "cancelled" | "expired" | "failed";
  readonly entitlementExpiresAt: string | null;
}

const RAZORPAY_CHECKOUT = /^https:\/\/(?:rzp\.io|pages\.razorpay\.com)\/[A-Za-z0-9_/?=&.-]+$/u;

function readableCheckoutError(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (/sign in/i.test(message)) return "Please sign in before purchasing a plan.";
  if (/rate|429/i.test(message)) return "Too many checkout attempts. Please wait and try again.";
  return "Checkout could not be confirmed. If you already paid, verify the payment before trying again.";
}

interface PricingProps {
  readonly onBack: () => void;
  readonly deviceVerified: boolean;
}

export function PricingWorkspace(props: PricingProps) {
  const scope = useSyncExternalStore(subscribeStorageScope, getAccountStorageScope);
  return <Checkout key={scope} scope={scope} {...props} />;
}

// Requests can outlive Plans. One generation per tab/account also distinguishes
// two attempts on the same order, including when the newer one already finished.
const generations = new Map<string, symbol>();
const mountedCheckouts = new Map<string, (order: PendingCheckout | null) => void>();

function Checkout({ scope, onBack, deviceVerified }: PricingProps & { readonly scope: string }) {
  const storageKey = `bhashayantra:checkout:${scope}`;
  const [pending, updatePending] = useState(() => restorePending(storageKey));
  const [selectedPlan, setSelectedPlan] = useState<PlanId>(() => pending?.planCode ?? websitePlan() ?? "exam-90");
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<"checkout" | "verify" | "cancel" | null>(null);
  const [notice, setNotice] = useState<{ readonly kind: "info" | "success" | "error"; readonly text: string } | null>(null);

  useLayoutEffect(() => {
    mountedCheckouts.set(storageKey, updatePending);
    return () => {
      if (mountedCheckouts.get(storageKey) === updatePending) mountedCheckouts.delete(storageKey);
    };
  }, [storageKey]);

  const beginOperation = useCallback(() => {
    const storage = getRawBrowserStorage("session");
    const activeMount = () => getAccountStorageScope() === scope ? mountedCheckouts.get(storageKey) : undefined;
    const mounted = () => activeMount() === updatePending;
    if (!mounted() || restorePending(storageKey)?.orderId !== pending?.orderId) return null;
    const generation = Symbol();
    generations.set(storageKey, generation);
    let expected = storage.getItem(storageKey);
    const current = () => generations.get(storageKey) === generation && storage.getItem(storageKey) === expected;
    function save(order: PendingCheckout | null) {
      if (!current() || (order && pending && order.orderId !== pending.orderId)) return false;
      expected = order ? JSON.stringify(order) : null;
      if (expected === null) storage.removeItem(storageKey);
      else storage.setItem(storageKey, expected);
      // Keep a late result when nobody superseded it, without opening a popup
      // or continuing a request chain from a screen the user left.
      activeMount()?.(mounted() ? order : restorePending(storageKey));
      return mounted();
    }
    function finish() {
      if (generations.get(storageKey) !== generation) return;
      generations.delete(storageKey);
      if (mounted()) setBusy(null);
    }
    return { current, mounted, save, finish };
  }, [storageKey, pending, scope]);

  const selected = DEVELOPMENT_PLAN_CATALOG.find((plan) => plan.id === selectedPlan) ?? DEVELOPMENT_PLAN_CATALOG[1];
  const isInstitution = selected.id === "institution";
  const received = pending?.recovery === "received" || pending?.recovery === "verify";
  const cancelling = pending?.recovery === "cancel";
  const conflict = pending && !received && !isInstitution && (cancelling || selected.id !== pending.planCode) ? pending : null;
  const pendingOrderId = pending && (received || cancelling || pending.planCode === selected.id) ? pending.orderId : null;
  const recovering = pendingOrderId && pending?.recovery === "unconfirmed";
  const warnDevice = !deviceVerified && !isInstitution && !received && !conflict;
  const previousName = DEVELOPMENT_PLAN_CATALOG.find(plan => plan.id === conflict?.planCode)?.name;

  function retainCheckout(order: PendingCheckout) {
    setCheckoutUrl(null);
    setNotice(null);
    // A cancellation can race a payment or an in-flight link creation.
    // Return to the original plan so a retry cannot request its replacement.
    if (order.recovery) setSelectedPlan(order.planCode);
  }

  async function openCheckout(fromWebsite = false) {
    if (selected.id === "institution" || busy || conflict || received || !isSupabaseConfigured || !BILLING_RELEASE_STATUS.purchasable) return;
    if (!scope.startsWith("account:") || getAccountStorageScope() !== scope) return;
    const operation = beginOperation();
    if (!operation) return;
    setBusy("checkout");
    setNotice(null);
    try {
      const result = await invokeAuthenticatedFunction<CheckoutResponse>("create-payment-link", {
        planCode: selected.id, ...(pendingOrderId ? { recoverOrderId: pendingOrderId } : {}),
      }, scope.slice("account:".length));
      if (!validOrderId(result.orderId) || (pendingOrderId && result.orderId !== pendingOrderId)) throw new Error("Invalid checkout response.");
      if (pendingOrderId && (result.status === "cancelled" || result.status === "expired")) {
        if (!operation.save(null)) return;
        setCheckoutUrl(null);
        setNotice({ kind: "info", text: `Checkout ${result.status}. If you were not charged, open a new secure checkout. Otherwise contact support.` });
        return;
      }
      if (result.status !== "link_created" || typeof result.checkoutUrl !== "string" ||
          !RAZORPAY_CHECKOUT.test(result.checkoutUrl) || !(Date.parse(result.expiresAt) > Date.now())) {
        throw new Error("Invalid checkout response.");
      }
      if (!operation.save({ orderId: result.orderId, planCode: selected.id })) return;
      setCheckoutUrl(result.checkoutUrl);
      if (fromWebsite) {
        setNotice({ kind: "info", text: "Opening Razorpay. Return to Plans after payment to check activation." });
        window.parent.location.assign(result.checkoutUrl);
        return;
      }
      window.open(result.checkoutUrl, "_blank", "noopener,noreferrer");
      setNotice({ kind: "info", text: "Continue through the secure checkout link below. After payment, return here to check the server confirmation." });
    } catch (error) {
      const previous = await pendingCheckout(error, selected.id, pendingOrderId ?? undefined);
      if (previous) {
        if (operation.save(previous)) retainCheckout(previous);
      } else if (operation.current() && operation.mounted()) {
        setNotice({ kind: "error", text: readableCheckoutError(error) });
      }
    } finally {
      operation.finish();
    }
  }

  async function cancelPreviousCheckout(recover = false) {
    if (!conflict || busy) return;
    const operation = beginOperation();
    if (!operation) return;
    setBusy("cancel");
    setNotice(null);
    try {
      // Persist before dispatch, including when a reload interrupts the response.
      if (!operation.save({ ...conflict, recovery: "cancel" })) return;
      setCheckoutUrl(null);
      let result: CheckoutResponse | undefined;
      if (recover) {
        result = await invokeAuthenticatedFunction<CheckoutResponse>("create-payment-link", {
          planCode: conflict.planCode, recoverOrderId: conflict.orderId,
        });
        if (!operation.current()) return;
        if (result.orderId !== conflict.orderId) throw new Error("Unconfirmed recovery");
        if (result.status === "link_created") {
          if (!operation.mounted()) return;
          result = undefined;
        }
      }
      result ??= await invokeAuthenticatedFunction<CheckoutResponse>("create-payment-link", {
        planCode: conflict.planCode, cancelOrderId: conflict.orderId,
      });
      if (result.orderId !== conflict.orderId || (result.status !== "cancelled" && result.status !== "expired")) {
        throw new Error("Unconfirmed cancellation");
      }
      if (!operation.save(null)) return;
      setNotice({ kind: "info", text: `Previous checkout ${result.status}. You can now open checkout for the selected plan.` });
    } catch (error) {
      const original = await pendingCheckout(error, conflict.planCode, conflict.orderId);
      if (original?.recovery === "received") {
        if (operation.save(original)) retainCheckout(original);
      } else if (operation.current()) {
        setNotice({ kind: "error", text: "Cancellation could not be confirmed. Verify payment or retry cancellation. If the link is missing, recover and cancel the original checkout." });
      }
    } finally {
      operation.finish();
    }
  }

  const verifyPayment = useCallback(async (silent = false) => {
    if (!pending || !pendingOrderId || busy) return;
    const operation = beginOperation();
    if (!operation) return;
    const currentAccount = () => operation.current() && getAccountStorageScope() === scope;
    setBusy("verify");
    try {
      const result = await invokeAuthenticatedFunction<PaymentStatusResponse>("payment-status", { orderId: pendingOrderId });
      if (!currentAccount()) return;
      if (result.status === "cancelled" || result.status === "expired") {
        setCheckoutUrl(null);
        if (!operation.save(null)) return;
        const reason = result.status === "cancelled" ? "Checkout cancelled." : "Checkout link expired.";
        setNotice({ kind: "info", text: reason + " If you were not charged, open a new secure checkout. Otherwise contact support." });
        return;
      }
      if (result.status !== "paid") {
        if (result.status === "failed") {
          setNotice({ kind: "error", text: "Payment could not be confirmed. Check your payment status before trying again." });
        } else if (!silent) {
          setNotice({ kind: "info", text: "Waiting for payment confirmation. Verify again in a few seconds." });
        }
        return;
      }
      setCheckoutUrl(null);
      if (result.benefitStatus === "credited" || result.benefitStatus === "refunded") {
        setNotice({ kind: "info", text: result.benefitStatus === "credited" ? "Payment credited. Contact support for credit details." : "Payment refunded. Contact support if you need help." });
        operation.save(null);
        return;
      }
      if (result.benefitStatus !== "applied" || !result.entitlementExpiresAt || !Number.isFinite(Date.parse(result.entitlementExpiresAt))) {
        operation.save({ ...pending, recovery: "received" });
        setNotice({ kind: "info", text: result.benefitStatus === "review_required"
          ? "Payment received. Your plan benefit is under review. Please do not pay again."
          : "Payment received. Plan activation is not yet confirmed. Verify again before making another payment." });
        return;
      }
      // Session renewal belongs to the account, even after leaving Plans.
      // Keep a verify-only route until renewal succeeds for that same user.
      operation.save({ ...pending, recovery: "verify" });
      try {
        if (!supabase) throw new Error("Session unavailable");
        const session = await supabase.auth.getSession();
        if (!currentAccount()) return;
        const userId = session.data.session?.user.id;
        if (session.error || !userId || scope !== `account:${userId}`) throw new Error("Session unavailable");
        const refreshed = await supabase.auth.refreshSession();
        if (!currentAccount()) return;
        if (refreshed.error || refreshed.data.session?.user.id !== userId) throw new Error("Session refresh failed");
        if (operation.save(null)) setNotice({ kind: "success", text: "Payment received. Your plan has been activated." });
      } catch {
        if (currentAccount() && operation.mounted()) {
          setNotice({ kind: "info", text: "Your plan has been activated. Verify payment again or sign in again to refresh your account." });
        }
      }
    } catch {
      if (currentAccount() && operation.mounted()) setNotice({ kind: "error", text: "Unable to check payment status. Verify again before making another payment." });
    } finally {
      operation.finish();
    }
  }, [busy, pendingOrderId, pending, beginOperation, scope]);

  const continuePurchase = useEffectEvent(() => {
    const requested = consumeBuyNow();
    // Existing orders always take priority. Never auto-cancel or replace one.
    if (pending) {
      if (!cancelling) void verifyPayment(true);
    } else if (deviceVerified && requested && requested === selected.id) {
      void openCheckout(true);
    }
  });
  useEffect(() => {
    if (!websitePlan() || !supabase || !scope.startsWith("account:")) return;
    let active = true;
    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active || getAccountStorageScope() !== scope) return;
      if (error || !data.session || scope !== `account:${data.session.user.id}`) {
        consumeBuyNow();
        return;
      }
      continuePurchase();
    }).catch(() => {
      if (active) consumeBuyNow();
    });
    return () => { active = false; };
  }, [scope]);

  useEffect(() => {
    if (!pendingOrderId) return;
    const verifyOnReturn = () => void verifyPayment(true);
    window.addEventListener("focus", verifyOnReturn);
    return () => window.removeEventListener("focus", verifyOnReturn);
  }, [pendingOrderId, verifyPayment]);

  return (
    <section className="pricing-page">
      <header className="pricing-hero">
        <button type="button" className="pricing-back" onClick={onBack}><ArrowLeft /> Back to settings</button>
        <div className="pricing-hero-copy">
          <span className="page-eyebrow"><Sparkles /> BHASHAYANTRA PRO</span>
          <h1>Workstation plans and account activation.</h1>
          <p>Choose access for your browser Workstation. Each personal plan includes one registered device. Renewing preserves any additional device allowance on your account.</p>
          <div className="pricing-trust"><span><ShieldCheck /> Server confirmation</span><span><Laptop /> Browser licence</span><span><Zap /> Local typing core</span></div>
        </div>
        <div className="pricing-status"><span>{BILLING_RELEASE_STATUS.label}</span><strong>Razorpay Payment Links</strong><small>Card, UPI and other methods are shown by Razorpay according to merchant configuration.</small></div>
      </header>

      <div className="pricing-content">
        <div className="pricing-plans" role="radiogroup" aria-label="BhashaYantra plans">
          {DEVELOPMENT_PLAN_CATALOG.map((plan) => (
            <button type="button" role="radio" aria-checked={selectedPlan === plan.id} key={plan.id} disabled={busy !== null} className={selectedPlan === plan.id ? "pricing-plan selected" : "pricing-plan"} onClick={() => { if (selectedPlan === plan.id) return; setSelectedPlan(plan.id); setCheckoutUrl(null); setNotice(null); }}>
              <span className="plan-radio"><i>{selectedPlan === plan.id && <Check />}</i>{plan.badge && <b>{plan.badge}</b>}</span>
              <span className="plan-name">{plan.id === "institution" ? <Building2 /> : <Sparkles />}<strong>{plan.name}</strong></span>
              <span className="plan-price"><strong>{plan.priceLabel}</strong><small>{plan.cadence}</small></span>
              <span className="plan-license"><span><Laptop /> {plan.devicePolicy}</span><span><UserRound /> {plan.accountPolicy}</span></span>
              <p>{plan.description}</p>
              <ul>{plan.features.map((feature) => <li key={feature}><Check /> {feature}</li>)}</ul>
            </button>
          ))}
        </div>

        <aside className="checkout-preview">
          <div className="checkout-title"><CreditCard /><span><small>ORDER</small><strong>{selected.name}</strong></span></div>
          <dl><div><dt>Plan</dt><dd>{selected.name}</dd></div><div><dt>Billing</dt><dd>{selected.cadence}</dd></div><div><dt>Devices</dt><dd>{selected.devicePolicy}</dd></div><div><dt>Account</dt><dd>{selected.accountPolicy}</dd></div><div><dt>Total</dt><dd>{selected.priceLabel}</dd></div></dl>
          <div className="checkout-divider" />
          <div className="checkout-note"><LockKeyhole /><span><strong>{isInstitution ? "Managed institute purchase" : "Payment stays outside the app"}</strong><small>{isInstitution ? "Institute seats require a verified quotation and administrator onboarding." : BILLING_RELEASE_STATUS.message}</small></span></div>
          {conflict && !notice && <div className="checkout-payment-notice info" role="status">{cancelling ? `Cancellation of your ${previousName} checkout is unconfirmed. Verify payment or retry cancellation. If the link is missing, recover and cancel the original checkout.` : `Your ${previousName} checkout is pending. Cancel it before switching to ${selected.name}. If you already paid, select the original plan to verify payment.`}</div>}
          {received && !notice && <div className="checkout-payment-notice info" role="status">{pending.recovery === "received" && "Payment received. "}Verify payment for the original order before starting another checkout.</div>}
          {recovering && !notice && <div className="checkout-payment-notice info" role="status">Checkout is unconfirmed. If you paid, verify payment. Otherwise recover this plan’s checkout, then select another plan to retry cancellation.</div>}
          {notice && <div className={`checkout-payment-notice ${notice.kind}`} role="status">{notice.text}</div>}
          {!isSupabaseConfigured && <p role="status">Online checkout is unavailable in this local browser workstation. No payment or licence activation is performed.</p>}
          {checkoutUrl && <a href={checkoutUrl} target="_blank" rel="noopener noreferrer">Continue to secure checkout</a>}
          {warnDevice && <p id="checkout-device-warning" className="checkout-payment-notice info" role="status">
            Device eligibility has not been checked. If this browser was revoked or your device limit is full, you may need another registered device after renewal.
          </p>}
          <div className="checkout-payment-actions">
            {!received && <Button size="lg" aria-describedby={warnDevice ? "checkout-device-warning" : undefined} disabled={isInstitution || !isSupabaseConfigured || !BILLING_RELEASE_STATUS.purchasable || busy !== null} onClick={conflict ? () => void cancelPreviousCheckout() : () => void openCheckout()}>
              {busy === "checkout" || busy === "cancel" ? <LoaderCircle className="checkout-spinner" /> : <ExternalLink />}
              {conflict ? cancelling ? "Retry cancellation" : "Cancel previous checkout" : recovering ? "Recover checkout" : isInstitution ? "Contact sales" : !isSupabaseConfigured ? "Checkout unavailable" : warnDevice ? "Confirm checkout" : "Open secure checkout"}
            </Button>}
            {cancelling && conflict && <Button size="lg" variant="outline" disabled={busy !== null || !isSupabaseConfigured || !BILLING_RELEASE_STATUS.purchasable} onClick={() => void cancelPreviousCheckout(true)}>Recover and cancel</Button>}
            {pendingOrderId && <Button size="lg" variant="outline" disabled={busy !== null} onClick={() => void verifyPayment(false)}>{busy === "verify" && <LoaderCircle className="checkout-spinner" />}Verify payment</Button>}
          </div>
          <button type="button" className="checkout-change" onClick={onBack}>Not now</button>
        </aside>
      </div>

      <section className="pricing-comparison">
        <div><span className="page-eyebrow">WHAT PRO UNLOCKS</span><h2>More than a typing tutor.</h2></div>
        <div className="comparison-grid"><span><b>2,860</b><small>layout-specific exercises</small></span><span><b>18</b><small>exam simulation profiles</small></span><span><b>6</b><small>ready keyboard layouts</small></span><span><b>Local</b><small>browser typing core</small></span></div>
      </section>
    </section>
  );
}
