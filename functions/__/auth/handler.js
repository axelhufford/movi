// Sign-in with Apple comes back to Firebase's helper page by POST (Cloudflare Pages
// Functions). The page is a file, which can't be posted to, so this hands it what was
// sent in the place Firebase leaves for it, as firebaseapp.com does. Anything else gets
// the file as it is.
const MOST = 16384;

export async function onRequest({ request, env }) {
  if (request.method !== "POST") return env.ASSETS.fetch(request);
  const body = await request.text();
  // A posted form is letters, digits and these, so it can't end the string it goes in.
  if (body.length > MOST || !/^[\w.~*+%&=-]*$/.test(body)) return new Response("Bad request", { status: 400 });
  const page = await env.ASSETS.fetch(new Request(request.url, { headers: { accept: "text/html" } }));
  const html = await page.text();
  if (!page.ok || !html.includes("'{{POST_BODY}}'")) return new Response("Unavailable", { status: 502 });
  return new Response(html.replace("{{POST_BODY}}", () => body), {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}
