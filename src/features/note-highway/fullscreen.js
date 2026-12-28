// Fullscreen and landscape for Đêm Diễn Của Thơm, same approach as UNO (src/uno/seating.js): the whole
// page goes fullscreen, so the stage, the pause menu and the result screen all stay in it.
// Admin decides whether phones must play in landscape (game_settings.noteHighway.lockLandscape).
const doc = () => globalThis.document;

export const fullscreenSupported = () => Boolean(doc()?.fullscreenEnabled || doc()?.webkitFullscreenEnabled);
export const isFullscreen = () => Boolean(doc()?.fullscreenElement || doc()?.webkitFullscreenElement);

/**
 * A phone held upright: the case the landscape lock is about. Tablets play upright too (the stage fits
 * at 768×1024), and desktops are never blocked.
 */
export const PORTRAIT_TOUCH = '(orientation: portrait) and (pointer: coarse) and (max-width: 600px)';
/** A phone, held either way (a phone on its side is at most 600px tall). */
const PHONE = '(pointer: coarse) and (max-width: 600px), (pointer: coarse) and (max-height: 600px)';
export const isTouchDevice = () => Boolean(globalThis.matchMedia?.('(pointer: coarse)').matches);
export const isPhone = () => Boolean(globalThis.matchMedia?.(PHONE).matches);

async function lockLandscape() {
  try {
    await globalThis.screen?.orientation?.lock?.('landscape');
  } catch {}
}

/** Enter fullscreen (and turn the screen sideways when landscape is asked and the browser allows it). */
export async function enterFullscreen(landscape = false) {
  const el = doc().documentElement;
  try {
    if (!isFullscreen()) await (el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen?.());
  } catch {}
  if (landscape && isFullscreen()) await lockLandscape();
  return isFullscreen();
}

/** Leave fullscreen and let the screen turn freely again. */
export async function exitFullscreen() {
  const d = doc();
  try {
    if (isFullscreen()) await (d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.());
  } catch {}
  try {
    globalThis.screen?.orientation?.unlock?.();
  } catch {}
  return isFullscreen();
}

/** Enter or leave fullscreen; resolves to whether the page is fullscreen afterwards. */
export const toggleFullscreen = (landscape = false) => (isFullscreen() ? exitFullscreen() : enterFullscreen(landscape));

/** Leave fullscreen if this game put the page there (called when the game closes). */
export function leaveFullscreen() {
  if (isFullscreen()) exitFullscreen();
}

/** Calls fn(isFullscreen) whenever the page enters or leaves fullscreen; returns the unsubscribe. */
export function onFullscreenChange(fn) {
  const sync = () => fn(isFullscreen());
  doc().addEventListener('fullscreenchange', sync);
  doc().addEventListener('webkitfullscreenchange', sync);
  return () => {
    doc().removeEventListener('fullscreenchange', sync);
    doc().removeEventListener('webkitfullscreenchange', sync);
  };
}
