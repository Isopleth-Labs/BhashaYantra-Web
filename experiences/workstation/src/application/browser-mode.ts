/** A development-only inspection mode, never a production entitlement. */
export function isLocalMigrationPreview(): boolean {
  return typeof window !== "undefined"
    && isPreviewAllowed(import.meta.env.DEV, window.location.hostname, window.location.search);
}

export function isPreviewAllowed(development: boolean, hostname: string, search: string): boolean {
  return development && ["localhost", "127.0.0.1", "[::1]"].includes(hostname)
    && new URLSearchParams(search).get("preview") === "1";
}
