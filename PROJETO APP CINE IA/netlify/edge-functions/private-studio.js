// Protect all deployed pages and assets before Netlify serves them.
const encoder = new TextEncoder();

async function matches(actual, expected) {
  if (!actual || actual.length > 4096) return false;
  const digest = async value => new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  const [a, b] = await Promise.all([digest(actual), digest(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export default async function privateStudio(request, context) {
  const password = Netlify.env.get("CINEIA_SITE_PASSWORD");
  const headers = { "Cache-Control": "private, no-store", "Vary": "Authorization" };
  if (!password) return new Response("Studio privado: proteção indisponível.", { status: 503, headers });
  const expected = "Basic " + btoa(String.fromCharCode(...encoder.encode("cineia:" + password)));
  const authorization = request.headers.get("authorization");
  if (!await matches(authorization, expected)) {
    return new Response("Acesso restrito ao CINEIA Studio.", {
      status: 401,
      headers: { ...headers, "WWW-Authenticate": 'Basic realm="CINEIA Studio", charset="UTF-8"' }
    });
  }
  const response = await context.next();
  const responseHeaders = new Headers(response.headers);
  responseHeaders.set("Cache-Control", "private, no-store");
  responseHeaders.set("Netlify-CDN-Cache-Control", "no-store");
  responseHeaders.set("Vary", [responseHeaders.get("Vary"), "Authorization"].filter(Boolean).join(", "));
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: responseHeaders });
}
export const config = { path: "/*" };
