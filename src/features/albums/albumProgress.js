import {onetProgress} from '../../onetRewards.js';

// Keep legacy keys stable: prior versions and active game sessions depend on them.
export const ONET_PROGRESS_KEY = 'thom-onet-progress-v1';
export const MINER_PROGRESS_KEY = 'thom-miner-progress-v1';

export function readOnetProgress(storage = globalThis.localStorage) {
  try { return onetProgress(JSON.parse(storage.getItem(ONET_PROGRESS_KEY)) || {}); }
  catch { return onetProgress(); }
}

export function readMinerProgress(storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage.getItem(MINER_PROGRESS_KEY));
    return {
      unlocked: Math.max(1, Math.min(10, Number(saved?.unlocked) || 1)),
      best: saved?.best || {},
      rewards: saved?.rewards || {},
    };
  } catch { return {unlocked: 1, best: {}}; }
}
