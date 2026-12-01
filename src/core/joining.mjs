// Someone signed in a new way, which made a new account, but already has one. Moves
// them to it, in an order where stopping at any point loses nothing. MoviCore's
// JoinExisting.swift must behave identically.
//
// steps:
//   isEmpty()      whether the new account has no profile. Asks the server; throws if
//                  it can't.
//   signIn()       signs in to the other account. False when that only just made it.
//                  Throws if they didn't, and nothing has happened.
//   undo()         removes that account, and goes back to the new one.
//   removeEmpty()  removes the new account. Only called when it is known to be empty.

// "joined", or "leftover" when the empty account couldn't be removed; "in-use" when
// the new account has a profile after all, made on another device, and stays;
// "not-found" when they chose another account that wasn't on Movi, which is undone.
export async function joinExisting(steps) {
  if (!await steps.isEmpty()) return "in-use";
  if (!await steps.signIn()) {
    await steps.undo();
    return "not-found";
  }
  try {
    await steps.removeEmpty();
  } catch {
    return "leftover";
  }
  return "joined";
}

// How an account being deleted proves it is them. One that signs in with Apple has to
// ask Apple: only that gives what is needed to end Apple's side of it.
export const accountProof = providers =>
  providers.includes("apple.com") ? "apple" : providers.includes("password") ? "password" : "google";
