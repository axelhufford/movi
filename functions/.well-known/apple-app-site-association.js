// Which movirank.com links the iPhone app opens itself (universal links): profiles and
// title pages, and the ?user= form 404.html forwards. iPhones fetch this through Apple
// when the app is installed.
//
// Links to /?u=<account id>, for people without a username, stay with the website: the app
// up to 1.0.5 opens them and shows nothing. Add them once a version that can is the oldest
// people use.
//
// The app's id, the Team ID and bundle id ("ABCDE12345.com.movirank.movi"), is set as
// APPLE_APP_ID in Cloudflare's settings for this project rather than kept in this
// public repo. Without it the address answers 404, as it did before, and links keep
// opening the website.

export function association(appID) {
  return {
    applinks: {
      details: [{
        appIDs: [appID],
        components: [
          { "/": "/u/*", comment: "Profiles" },
          { "/": "/movie/*", comment: "Movies" },
          { "/": "/tv/*", comment: "TV shows" },
          { "/": "/", "?": { user: "?*" }, comment: "Profiles, as 404.html forwards them" },
        ],
      }],
    },
  };
}

export async function onRequest({ env }) {
  const appID = (env.APPLE_APP_ID || "").trim();
  if (!/^[A-Z0-9]{10}\.com\.movirank\.movi$/.test(appID)) return new Response("Not found", { status: 404 });
  return new Response(JSON.stringify(association(appID)), {
    headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" },
  });
}
