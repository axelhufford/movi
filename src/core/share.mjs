// What goes out with a share card. MoviCore's ShareItem.swift must say the same.
const SITE = "https://movirank.com";

// Someone's rankings on the website. The home page when nobody else may see them: a
// link to a locked page helps no one.
export function rankingsLink({ username, uid, isPrivate, isTV }) {
  if (!uid || isPrivate) return SITE;
  const query = [username ? "" : "u=" + encodeURIComponent(uid), isTV ? "type=tv" : ""].filter(Boolean).join("&");
  return SITE + (username ? "/u/" + username : "/") + (query ? "?" + query : "");
}

export function firstName(name) {
  return String(name || "").trim().split(/\s+/)[0];
}

export function shareCaption(item, name, link) {
  const who = firstName(name);
  const year = item.movie.year ? ` (${item.movie.year})` : "";
  const body = `${item.movie.title}${year} just landed at #${item.rank} of ${item.total} in ${who ? who + "’s" : "my"} `
    + `${item.isTV ? "show" : "movie"} ranking: ${item.score.toFixed(1)}/10.\n\nRank yours: ${link}`;
  const tags = item.isTV ? "#movirank #tvshows #ranking" : "#movirank #letterboxd #filmtwitter";
  // X counts every link as 23 characters, and allows 280.
  const billed = body.length - link.length + 23 + tags.length + 2;
  return billed <= 280 ? body + "\n\n" + tags : body;
}
