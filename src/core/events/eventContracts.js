/** Versioned, browser-independent event schema. Internal identifiers are stable. */
export const GAME_EVENT_VERSION = 1;

// Runtime game events have a single owner, result behavior, and minimum payload.
// Keep old event IDs unchanged to preserve achievement metrics and browser history.
export const GAME_EVENT_DEFINITIONS = Object.freeze({
 mines_win:{gameId:'mines', required:['level']},
 mines_loss:{gameId:'mines', required:['level']},
 mole_finish:{gameId:'mole', required:['score']},
 tic_finish:{gameId:'tic', required:['mode','won']},
 reaction_finish:{gameId:'reaction'},
 puzzle_win:{gameId:'puzzle', required:['n']}, // historical event, still supported
 puzzle_level_win:{gameId:'puzzle',required:['imageId'], resultMode:'deferred'},
 onet_win:{gameId:'onet',required:['level','score'],resultMode:'deferred'},
 onet_loss:{gameId:'onet',required:['level']},
 miner_finish:{gameId:'miner',required:['level','won'],resultMode:'deferred-on-win'},
 connect4_finish:{gameId:'connect4',required:['mode','won']},
 simon_finish:{gameId:'simon',required:['difficulty','won']},
 jigsaw_finish:{gameId:'jigsaw',required:['size']}, // historical event
 jigsaw_level_win:{gameId:'jigsaw',required:['imageId'],resultMode:'deferred'},
 thom_diamond_level_win:{gameId:'thom-diamond',required:['level','levelCount'],resultMode:'deferred'},
 piano_finish:{gameId:"piano",resultMode:"deferred",required:["songId","score","accuracy","maxCombo"]},
 note_highway_finish:{gameId:"note-highway",resultMode:"deferred",required:["songId","score","accuracy","maxCombo"]},
 uno_win:{gameId:'uno'},
});
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function validateGameEvent(event, definitions=GAME_EVENT_DEFINITIONS) {
 const errors=[];
 if (!isRecord(event)) return {valid:false,errors:['Event phải là object']};
 const definition=definitions[event.type];
 if (!definition) return {valid:false, errors:[`Event type chưa đăng ký: ${String(event.type)}`]};
 for (const key of definition.required ?? []) {
  if (event[key] === undefined || event[key] === null || event[key] === '') errors.push(`${event.type}: thiếu ${key}`);
 }
 if (event.completed != null && event.completed !== definition.gameId) errors.push(`${event.type}: completed khác gameId`);
 if (event.result != null) {
  if (!isRecord(event.result)) errors.push(`${event.type}: result không hợp lệ`);
  else {
   if (event.result.gameId !== definition.gameId) errors.push(`${event.type}: result.gameId không khớp`);
   if (typeof event.result.metricKind !== 'string') errors.push(`${event.type}: thiếu metricKind`);
   if (!Number.isFinite(Number(event.result.metricValue)) || event.result.metricValue == null) errors.push(`${event.type}: metricValue không hợp lệ`);
   if (typeof event.result.variant !== 'string') errors.push(`${event.type}: thiếu variant`);
   if (typeof event.result.eligible !== 'boolean') errors.push(`${event.type}: thiếu eligible`);
  }
 }
 return {valid:errors.length===0,errors};
}

/** No rewriting of event payloads or persistence keys. */
export function parseGameEvent(event) {
 const check=validateGameEvent(event);
 return check.valid ? {ok:true,event,version:GAME_EVENT_VERSION} : {ok:false,errors:check.errors};
}

export function getResultMode(event) {
 const mode=GAME_EVENT_DEFINITIONS[event?.type]?.resultMode;
 return mode==='deferred-on-win' ? (event.won ? 'deferred' : 'immediate') : mode ?? 'immediate';
}
