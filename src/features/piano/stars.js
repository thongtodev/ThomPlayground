/** Accuracy (% of the maximum score) needed for 1, 2 and 3 stars. */
export const STAR_THRESHOLDS = [60, 80, 95];
export function earnedStars(accuracy) {
  return (
    Number(accuracy >= 60) + Number(accuracy >= 80) + Number(accuracy >= 95)
  );
}
export function starText(stars) {
  return "★".repeat(stars) + "☆".repeat(3 - stars);
}
