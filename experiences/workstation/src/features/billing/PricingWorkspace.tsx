import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Building2, Check, CreditCard, ExternalLink, Laptop, LoaderCircle, LockKeyhole, ShieldCheck, Sparkles, UserRound, Zap } from "lucide-react";

import { Button } from "@/components/ui/button";
import { invokeAuthenticatedFunction } from "@/data/supabase/authenticated-api";
import { isSupabaseConfigured, supabase } from "@/data/supabase/client";
import { BILLING_RELEASE_STATUS, DEVELOPMENT_PLAN_CATALOG, type PlanId } from "@/domain/billing/plan-catalog";

interface CheckoutResponse {
  readonly orderId: string;
  readonly checkoutUrl: string;
  readonly expiresAt: string;
}

interface PaymentStatusResponse {
  readonly status: "created" | "link_created" | "paid" | "cancelled" | "expired" | "failed";
  readonly entitlementExpiresAt: string | null;
}

const RAZORPAY_CHECKOUT = /^https:\/\/(?:rzp\.io|pages\.razorpay\.com)\/[A-Za-z0-9_/?=&.-]+$/u;

function readableCheckoutError(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (/sign in/i.test(message)) return "Please sign in before purchasing a plan.";
  if (/rate|429/i.test(message)) return "Too many checkout attempts. Please wait and try again.";
  if (/provider|razorpay|configured|503/i.test(message)) return "Razorpay merchant setup is not complete yet. No payment was collected.";
  return "Secure checkout is temporarily unavailable. No payment was collected.";
}

export function PricingWorkspace({ onBack }: { readonly onBack: () => void }) {
  const [selectedPlan, setSelectedPlan] = useState<PlanId>("exam-90");
  const [pendingOrderId, setPendingOrderId] = useState<string | null>(null);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<"checkout" | "verify" | null>(null);
  const [notice, setNotice] = useState<{ readonly kind: "info" | "success" | "error"; readonly text: string } | null>(null);
  const selected = DEVELOPMENT_PLAN_CATALOG.find((plan) => plan.id === selectedPlan) ?? DEVELOPMENT_PLAN_CATALOG[1];
  const isInstitution = selected.id === "institution";

  async function openCheckout() {
    if (isInstitution || busy || !isSupabaseConfigured) return;
    setBusy("checkout");
    setNotice(null);
    try {
      const result = await invokeAuthenticatedFunction<CheckoutResponse>("create-payment-link", { planCode: selected.id });
      if (!result.orderId || !RAZORPAY_CHECKOUT.test(result.checkoutUrl)) throw new Error("Invalid checkout response.");
      setPendingOrderId(result.orderId);
      setCheckoutUrl(result.checkoutUrl);
      window.open(result.checkoutUrl, "_blank", "noopener,noreferrer");
      setNotice({ kind: "info", text: "Continue through the secure checkout link below. After payment, return here to check the server confirmation." });
    } catch (error) {
      setNotice({ kind: "error", text: readableCheckoutError(error) });
    } finally {
      setBusy(null);
    }
  }

  const verifyPayment = useCallback(async (silent = false) => {
    if (!pendingOrderId || busy) return;
    setBusy("verify");
    try {
      const result = await invokeAuthenticatedFunction<PaymentStatusResponse>("payment-status", { orderId: pendingOrderId });
      if (result.status !== "paid") {
        if (!silent) setNotice({ kind: "info", text: "Payment confirmation has not arrived yet. Wait a few seconds, then verify again." });
        return;
      }
      const refreshed = await supabase?.auth.refreshSession();
      if (refreshed?.error) throw refreshed.error;
      setNotice({ kind: "success", text: "Payment confirmed by the server. Refresh account status to check the licence." });
      setPendingOrderId(null);
      setCheckoutUrl(null);
    } catch (error) {
      setNotice({ kind: "error", text: readableCheckoutError(error) });
    } finally {
      setBusy(null);
    }
  }, [busy, pendingOrderId]);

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
          <h1>Desktop plans and account activation.</h1>
          <p>These plans describe Windows product licences. Browser workstation tools run locally; payment and account activation require a configured service and a signed-in account.</p>
          <div className="pricing-trust"><span><ShieldCheck /> Server confirmation</span><span><Laptop /> Desktop licence</span><span><Zap /> Local typing core</span></div>
        </div>
        <div className="pricing-status"><span>{BILLING_RELEASE_STATUS.label}</span><strong>Razorpay Payment Links</strong><small>Card, UPI and other methods are shown by Razorpay according to merchant configuration.</small></div>
      </header>

      <div className="pricing-content">
        <div className="pricing-plans" role="radiogroup" aria-label="BhashaYantra plans">
          {DEVELOPMENT_PLAN_CATALOG.map((plan) => (
            <button type="button" role="radio" aria-checked={selectedPlan === plan.id} key={plan.id} className={selectedPlan === plan.id ? "pricing-plan selected" : "pricing-plan"} onClick={() => { setSelectedPlan(plan.id); setPendingOrderId(null); setCheckoutUrl(null); setNotice(null); }}>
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
          {notice && <div className={`checkout-payment-notice ${notice.kind}`} role="status">{notice.text}</div>}
          {!isSupabaseConfigured && <p role="status">Online checkout is unavailable in this local browser workstation. No payment or licence activation is performed.</p>}
          {checkoutUrl && <a href={checkoutUrl} target="_blank" rel="noopener noreferrer">Continue to secure checkout</a>}
          <div className="checkout-payment-actions">
            <Button size="lg" disabled={isInstitution || !isSupabaseConfigured || !BILLING_RELEASE_STATUS.purchasable || busy !== null} onClick={openCheckout}>
              {busy === "checkout" ? <LoaderCircle className="checkout-spinner" /> : <ExternalLink />}
              {isInstitution ? "Contact sales" : !isSupabaseConfigured ? "Checkout unavailable" : "Open secure checkout"}
            </Button>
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
