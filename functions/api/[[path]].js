/**
 * Cloudflare Pages Function that proxies /api/* requests to your Fly.io or Railway Node backend.
 * Set BACKEND_URL (e.g. https://narendra-modi-stadium-api.fly.dev) in Cloudflare Pages -> Settings -> Environment Variables.
 */
export async function onRequest(context) {
  const { request, env } = context;
  const backendBase = (env.BACKEND_URL || '').replace(/\/+$/, '');

  if (!backendBase) {
    return new Response(
      JSON.stringify({ error: 'BACKEND_URL environment variable is not configured on Cloudflare Pages.' }),
      { status: 502, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const incomingUrl = new URL(request.url);
  const targetUrl = `${backendBase}${incomingUrl.pathname}${incomingUrl.search}`;

  const proxiedReq = new Request(targetUrl, {
    method: request.method,
    headers: request.headers,
    body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
  });

  return fetch(proxiedReq);
}
