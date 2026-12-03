// Challenge tiers. Verse 1 (STAR) earns stars, Verse 2 (CROWN) earns crowns,
// both from the share of the maximum score (accuracy, %).
export const STAR_THRESHOLDS = [50, 75, 90];
export const CROWN_THRESHOLDS = [75, 88, 95];
export const thresholdsOf = (level) => (level === 'crown' ? CROWN_THRESHOLDS : STAR_THRESHOLDS);

export function earnedStars(accuracy) {
  return STAR_THRESHOLDS.filter((need) => accuracy >= need).length;
}
/**
 * Crowns from a result: 3 crowns also need Miss + Wrong ≤ 1 % and Bad ≤ 2 % of
 * the scoring units, and the whole segment completed.
 */
export function earnedCrowns(r) {
  const n = CROWN_THRESHOLDS.filter((need) => r.accuracy >= need).length;
  if (n < 3) return n;
  const units = r.units || 1;
  return r.completed !== false && r.Miss + r.Wrong <= units * 0.01 && r.Bad <= units * 0.02 ? 3 : 2;
}
export const earnedTier = (level, r) => (r.failed ? 0 : level === 'crown' ? earnedCrowns(r) : earnedStars(r.accuracy));
export const starText = (n) => '★'.repeat(n) + '☆'.repeat(3 - n);
export const crownText = (n) => '♛'.repeat(n) + '♔'.repeat(3 - n);
export const tierText = (level, n) => (level === 'crown' ? crownText(n) : starText(n));
export const tierName = (level) => (level === 'crown' ? 'vương miện' : 'sao');
