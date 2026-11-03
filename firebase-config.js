const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDUsY4lacfSkvJZk_8_wd0IAqHSgFBc3VI",
  // On movirank.com, sign-in runs through the helper pages the site hosts itself
  // under /__/auth/ (scripts/sync-auth-helpers.sh). Using firebaseapp.com there
  // breaks redirect sign-in in browsers that partition third-party storage.
  authDomain: location.hostname === "movirank.com" ? "movirank.com" : "movi-3c57a.firebaseapp.com",
  projectId: "movi-3c57a",
  storageBucket: "movi-3c57a.firebasestorage.app",
  messagingSenderId: "414090157982",
  appId: "1:414090157982:web:07b1dd5597cc9b831b808f"
};

// Free TMDB API key for live movie search (get yours at https://www.themoviedb.org/settings/api)
var TMDB_API_KEY_CONFIG = "39a17d2f20e6ebc19af8eadbf015f5ab";
