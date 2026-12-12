/** Build-time and runtime validation share this browser-independent policy. */
export function validatePublicSupabaseConfig(urlValue: unknown, keyValue: unknown) {
  if (typeof urlValue !== "string" || typeof keyValue !== "string"
    || !/^sb_publishable_[A-Za-z0-9_-]{10,200}$/u.test(keyValue)) return null;
  try {
    const url = new URL(urlValue);
    if (url.protocol !== "https:" || !/^[a-z0-9]{20}\.supabase\.co$/u.test(url.hostname)
      || url.username || url.password || url.port || url.search || url.hash || url.pathname !== "/") return null;
    return { url: url.origin, publishableKey: keyValue } as const;
  } catch { return null; }
}

