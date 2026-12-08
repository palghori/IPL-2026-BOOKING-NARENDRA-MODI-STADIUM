/**
 * Cloudflare Worker entrypoint for Static Assets + /api/* proxy to Railway backend.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      const backendBase = (
        env.BACKEND_URL || 'https://ipl-2026-booking-narendra-modi-stadium-production.up.railway.app'
      ).replace(/\/+$/, '');
      const targetUrl = `${backendBase}${url.pathname}${url.search}`;
      return fetch(
        new Request(targetUrl, {
          method: request.method,
          headers: request.headers,
          body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
        })
      );
    }
    return env.ASSETS.fetch(request);
  },
};
