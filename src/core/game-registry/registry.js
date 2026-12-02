/** Canonical registry. Game metadata and runtime bindings live in games/catalog.js. */
import { GAMES } from '../../games/catalog.js';

const registry = new Map(GAMES.map(definition => [definition.id, definition]));
if (registry.size !== GAMES.length) throw new Error('Game Registry: trùng gameId');

export function getGameDefinition(gameId) { return registry.get(gameId) ?? null; }
export function hasGame(gameId) { return registry.has(gameId); }
export function supportsNextLevel(gameId) { return getGameDefinition(gameId)?.nextLevel === true; }
export function getGameResultDelay(gameId) { return getGameDefinition(gameId)?.resultDelayMs ?? 0; }
export function listRegisteredGames() { return GAMES; }

/** Stable remount identity: practice runs must never inherit normal game state. */
export function createGameInstanceKey(gameId, runKey, context = {}) {
 const definition = getGameDefinition(gameId);
 const practice = definition?.practiceMode ? Boolean(context?.diamondTest) : '';
 return `${gameId}-${runKey}-${practice}`;
}

/** Node-compatible guard so CI can verify a new registration without running Vite. */
export function validateGameRegistry(definitions = GAMES) {
 const seen = new Set(), errors = [];
 for (const game of definitions) {
  if (!game || typeof game.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(game.id)) { errors.push('gameId không hợp lệ'); continue; }
  if (seen.has(game.id)) errors.push(`gameId trùng: ${game.id}`);
  seen.add(game.id);
  if (typeof game.name !== 'string' || !game.name.trim()) errors.push(`${game.id}: thiếu tên`);
  if (typeof game.entry !== 'string' || !/^[A-Z][a-zA-Z0-9]*Game$/.test(game.entry)) errors.push(`${game.id}: entry không hợp lệ`);
  if (game.cardImageFallback != null && (typeof game.cardImageFallback !== 'string' || !/^\/(?!\/)[^?\s]+$/.test(game.cardImageFallback))) errors.push(`${game.id}: cardImageFallback phải là đường dẫn asset nội bộ`);
  if (game.nextLevel != null && typeof game.nextLevel !== 'boolean') errors.push(`${game.id}: nextLevel phải là boolean`);
  if (game.resultDelayMs != null && (!Number.isSafeInteger(game.resultDelayMs) || game.resultDelayMs < 0)) errors.push(`${game.id}: resultDelayMs không hợp lệ`);
  for (const key of ['homeCollectionKey','homeTotalMetric']) if (game[key] != null && (typeof game[key] !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(game[key]))) errors.push(`${game.id}: ${key} không hợp lệ`);
  for (const [prop, binding] of Object.entries(game.bindings ?? {})) {
   if (!['config', 'progress', 'album'].includes(binding?.from) || typeof binding?.key !== 'string' || !/^[a-zA-Z][a-zA-Z0-9]*$/.test(binding.key)) {
    errors.push(`${game.id}: binding ${prop} không hợp lệ`);
   }
  }
 }
 return {valid:errors.length === 0, errors};
}
