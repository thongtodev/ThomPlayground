import React, {Suspense} from 'react';
import {resolveAlbum} from '../../albumUtils.js';
import {getGameDefinition,createGameInstanceKey} from './registry.js';

// Vite discovers all game entry modules at compile time. To add a game, add its
// module under src/games and one descriptor to games/catalog.js; no App routing edit.
const gameModules = import.meta.glob('../../games/*Game.jsx');
const componentCache = new Map();

function getGameComponent(definition) {
 if (!componentCache.has(definition.id)) {
  const path = `../../games/${definition.entry}.jsx`;
  const loader = gameModules[path];
  if (!loader) throw new Error(`Game Registry: không tìm thấy module ${path}`);
  componentCache.set(definition.id, React.lazy(async () => {
   const module = await loader();
   const component = module[definition.entry] ?? module.default;
   if (typeof component !== 'function' && typeof component !== 'object') throw new Error(`Game Registry: thiếu export ${definition.entry}`);
   return {default:component};
  }));
 }
 return componentCache.get(definition.id);
}

/** The only UI adapter between App's shared context and each game's props. */
export function resolveGameProps(definition, context) {
 const {config, progress, gallery, sound, onToggleSound, diamondTest, onExitPractice, onDiamondRanking, ...shared} = context;
 const props = {
  onHome:shared.onHome, images:shared.images, playSound:shared.playSound,
  saveRecord:shared.saveRecord, onEvent:shared.onEvent, onRestart:shared.onRestart,
  onAlbums:shared.onAlbums, onResultReady:shared.onResultReady,
  postResultActionsRef:shared.postResultActionsRef,
  soundEnabled:sound, onToggleSound,
 };
 for (const [prop,binding] of Object.entries(definition.bindings ?? {})) {
  if (binding.from === 'album') props[prop] = resolveAlbum(config?.[binding.key],gallery);
  else if (binding.from === 'config') props[prop] = config?.[binding.key];
  else if (binding.from === 'progress') props[prop] = progress?.[binding.key] ?? {};
 }
 if (definition.practiceMode) {
  const isPractice = Boolean(diamondTest);
  props.practice = isPractice;
  props.onExitPractice = onExitPractice;
  props.onShowRanking = isPractice ? null : onDiamondRanking;
  // Defense in depth: practice runs may not create records, achievements,
  // leaderboard entries, or deferred result popups even if a game emits one.
  if (isPractice) {
   props.onEvent = undefined;
   props.saveRecord = undefined;
   props.onResultReady = undefined;
  }
 }
 return props;
}

class GameLoadBoundary extends React.Component {
 constructor(props){super(props);this.state={error:null};}
 static getDerivedStateFromError(error){return {error};}
 componentDidCatch(error){
  console.error('Không mở được game:',error);
  // React.lazy keeps a rejected import for good. Forget it once the error screen is up,
  // so the next open imports again: one failed chunk (dev server restart, new deploy,
  // flaky network) must not lock the game for the rest of the tab. Evicting here, not
  // in the loader, avoids a re-render that would retry the import in a loop.
  componentCache.delete(this.props.gameId);
 }
 render(){
  if(this.state.error)return <main className="game-page" role="alert">
   <h2>Không thể mở trò chơi</h2><p>Đã xảy ra lỗi khi tải trò chơi. Bạn có thể tải lại trang hoặc quay về trang chủ và thử lại.</p>
   {import.meta.env.DEV&&<pre className="game-load-error">{String(this.state.error?.stack||this.state.error?.message||this.state.error)}</pre>}
   <div className="below-controls"><button type="button" className="primary-button" onClick={()=>window.location.reload()}>Tải lại trang</button>
   <button type="button" className="secondary-button" onClick={this.props.onHome}>Về trang chủ</button></div>
  </main>;
  return this.props.children;
 }
}

function LoadedGame({definition,instanceKey,context}) {
 const Component=getGameComponent(definition);
 return <Component key={instanceKey} {...resolveGameProps(definition,context)}/>;
}

export default function GameHost({gameId, runKey, context}) {
 const definition = getGameDefinition(gameId);
 if (!definition) return <main className="home-page">Trò chơi không tồn tại.</main>;
 // The boundary resets on a different game/run, without affecting game state persistence.
 const instanceKey = createGameInstanceKey(gameId, runKey, context);
 return <GameLoadBoundary key={instanceKey} gameId={definition.id} onHome={context.onHome}>
  <Suspense fallback={<main className="game-page" role="status">Đang mở {definition.name}…</main>}>
   <LoadedGame definition={definition} instanceKey={instanceKey} context={context}/>
  </Suspense>
 </GameLoadBoundary>;
}
