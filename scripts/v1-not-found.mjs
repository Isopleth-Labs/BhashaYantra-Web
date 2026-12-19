/**
 * V1 packaging helper. Use the build-time 404 document that supplied the fallback
 * CSP hashes. A request-specific Vinext document embeds the URL in inline code.
 * Never derive a script allowlist from the requested URL or the live response.
 */
export function canonicalNotFound(request, response, document) {
  if (response.status !== 404 ||
      !['GET', 'HEAD'].includes(request.method) ||
      !/^text\/html(?:;|$)/i.test(response.headers.get('Content-Type') ?? '')) {
    return response;
  }

  const headers = new Headers(response.headers);
  for (const name of ['Content-Length', 'Content-Encoding', 'ETag', 'Last-Modified', 'Content-Range', 'Digest']) {
    headers.delete(name);
  }
  headers.set('Cache-Control', 'no-store');
  if (response.body) void response.body.cancel().catch(() => {});
  return new Response(request.method === 'HEAD' ? null : document, { status: 404, headers });
}
