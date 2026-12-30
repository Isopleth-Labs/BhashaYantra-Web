import type { PlanId } from "@/domain/billing/plan-catalog";

type PersonalPlan = Exclude<PlanId, "institution">;

// A URL can suggest a plan, never authorize an order, amount or redirect.
function websiteRequest() {
  try {
    if (window.parent === window) return;
    const { pathname, hash } = window.parent.location;
    if (pathname !== "/workspace" && pathname !== "/workspace/") return;
    const match = /^#plan=(exam-pass-30|exam-pass-90|individual-pro)(?:&buy=([a-f0-9-]{36}))?$/u.exec(hash);
    if (!match) return;
    const [, slug, nonce] = match;
    const plan: PersonalPlan = slug === "exam-pass-30" ? "exam-30" : slug === "exam-pass-90" ? "exam-90" : "pro-annual";
    return { slug, nonce, plan };
  } catch {
    // An inaccessible parent cannot select a plan.
    return;
  }
}

export function websitePlan() {
  return websiteRequest()?.plan;
}

// Consume before dispatch, so reloads, remounts and copied links cannot
// automatically create a checkout. A normal Back from Razorpay reopens Plans.
export function consumeBuyNow(): PersonalPlan | undefined {
  const request = websiteRequest();
  if (!request) return;
  try {
    const { history, location, sessionStorage } = window.parent;
    const path = location.pathname + location.search;
    if (!request.nonce) {
      history.replaceState(history.state, "", path);
      return;
    }
    history.replaceState(history.state, "", path + "#plan=" + request.slug);
    const key = "bhashayantra:buy-now";
    const intent = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (intent?.nonce !== request.nonce || intent.plan !== request.slug) return;
    sessionStorage.removeItem(key);
    const age = Date.now() - intent.created;
    if (Number.isSafeInteger(intent.created) && age >= 0 && age < 15 * 60_000) return request.plan;
  } catch {
    // Storage/history denied or damaged. Leave manual checkout available.
    return;
  }
}
