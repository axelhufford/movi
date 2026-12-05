// Deleting an account, in an order where losing the connection at any point can be
// recovered from. MoviCore's Deletion.swift must behave identically.
//
// steps:
//   reauthenticate()  proves it's them. Throws if not, and nothing has happened.
//   pause()           stops syncing, so nothing is put back meanwhile.
//   erase()           in one commit: marks the account deleted and removes the
//                     profile, card and username. Can run again.
//   sweep()           removes likes, posts, follows, blocks, backups, the diary and push devices. Can run again.
//   isErased()        whether that commit went through.
//   removeLogin()     deletes the sign-in itself.
//   forget()          clears this account's lists from this device: only the one it
//                     was deleted on, and only once the commit is known to be through.
//   resume()          goes back to syncing.

// "deleted", or "unfinished" when the rankings are gone but the sign-in isn't: signing
// in again finishes it. Throws when the account is still there, lists and all.
export async function deleteAccount(steps) {
  await steps.reauthenticate();
  steps.pause();
  try {
    // First, so that until it goes through nothing has been touched.
    await steps.erase();
  } catch (error) {
    // The commit may have gone through with only its answer lost.
    let gone = false;
    try { gone = await steps.isErased(); } catch { /* unknown: as if not */ }
    if (!gone) {
      // Safe even if it did go through: the rules won't let it be put back.
      steps.resume();
      throw error;
    }
  }
  steps.forget();
  return finish(steps);
}

// On signing in. "active" for an ordinary account, or as above. Lists on a device
// that only finishes it are left alone.
export async function finishDeletion(steps) {
  if (!await steps.isErased()) return "active";
  steps.pause();
  return finish(steps);
}

async function finish(steps) {
  try {
    await steps.sweep();
    await steps.removeLogin();
  } catch {
    return "unfinished";
  }
  return "deleted";
}

// What has to be typed: the username, or DELETE for an account without one.
export const deletionPhrase = username => username || "DELETE";

export function confirmsDeletion(typed, username) {
  const text = String(typed).trim().replace(/^@/, "");
  return username ? text.toLowerCase() === username : text === "DELETE";
}
