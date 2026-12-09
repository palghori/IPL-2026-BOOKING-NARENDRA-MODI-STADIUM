import { SECURITY_HEADERS, evaluateCors, parseAllowedOrigins } from './server/security.js';

function withSecurityHeaders(response, extraHeaders = {}) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    headers.set(k, v);
  }
  for (const [k, v] of Object.entries(extraHeaders)) {
    headers.set(k, v);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Cloudflare Worker entrypoint for Static Assets + /api/* proxy to Railway backend.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      const allowedOrigins = parseAllowedOrigins(env.ALLOWED_ORIGINS || '');
      const cors = evaluateCors(request, allowedOrigins);
      if (!cors.allowed) {
        return new Response(JSON.stringify({ error: 'Origin not allowed by CORS policy' }), {
          status: 403,
          headers: { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
        });
      }

      const backendBase = (
        env.BACKEND_URL || 'https://ipl-2026-booking-narendra-modi-stadium-production.up.railway.app'
      ).replace(/\/+$/, '');
      const targetUrl = `${backendBase}${url.pathname}${url.search}`;
      const upstream = await fetch(
        new Request(targetUrl, {
          method: request.method,
          headers: request.headers,
          body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
        })
      );
      return withSecurityHeaders(upstream);
    }

    const assetResp = await env.ASSETS.fetch(request);
    return withSecurityHeaders(assetResp);
  },
};
