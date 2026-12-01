// What the iPhone app runs: everyone's lists in, as JSON, and their awards out.
import { TROPHY_DESCRIPTIONS, computePersonalBadges, computeTrophies } from "./awards.mjs";

globalThis.moviAwards = json => {
  const people = JSON.parse(json);
  return JSON.stringify({
    trophies: computeTrophies(people).map(t => ({
      emoji: t.emoji, name: t.name, detail: t.detail, about: TROPHY_DESCRIPTIONS[t.name] || "",
      winners: [t.winner, t.winner2].filter(Boolean).map(p => p.uid),
    })),
    badges: Object.fromEntries(computePersonalBadges(people)),
  });
};
