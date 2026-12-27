const defaults = {
  tone: "friendly",
  languages: ["en", "hi", "hinglish", "ta"],
  actions: ["reattempt", "address_update", "prepaid", "rto"],
};
export const brands = {
  Wakefit: { tone: "formal" },
  "Bombay Shaving Co": { tone: "formal" },
  // Illustrative pilot policy. This brand requires manual payment changes.
  "Manual Pay Demo": { actions: ["reattempt", "address_update", "rto"] },
};
export function profile(brand) {
  return { ...defaults, ...brands[brand] };
}
