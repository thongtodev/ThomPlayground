import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canPlayPuzzleDifficulty, canPlayJigsawDifficulty} from '../src/puzzleProgress.js';
import {isJigsawSolved, normalizeJigsawRotation} from '../src/jigsawShapes.js';

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
const puzzle=read('games/PuzzleGame.jsx'),jigsaw=read('games/JigsawGame.jsx'),mines=read('games/MinesGame.jsx');
const css=read('styles/17-puzzle-jigsaw-mines.css');

// Evaluate the real early-return guard of start()/begin() against stale progress props.
function guardOf(source,name,progressName,checkName){
 const match=source.match(new RegExp(String.raw`const ${name}=\(image,mode='easy',force=false\)=>\{\s*resumeRef\.current='playing';if\((.+?)\)return;`));
 assert.ok(match,`${name} takes a force parameter and returns early on a guard`);
 return (image,mode,force,progress,check)=>new Function('image','mode','force',progressName,checkName,`return Boolean(${match[1]});`)(image,mode,force,progress,check);
}

test('Sliding Puzzle "next level" after a first Easy win starts Hard although the progress prop is stale',()=>{
 const blocked=guardOf(puzzle,'start','puzzleProgress','canPlayPuzzleDifficulty');
 const image={id:'img-1'},stale={};
 assert.equal(canPlayPuzzleDifficulty(stale,'img-1','hard'),false,'the prop has not caught up with the win yet');
 assert.equal(blocked(image,'hard',false,stale,canPlayPuzzleDifficulty),true,'a locked Hard level stays locked from the level list');
 assert.equal(blocked(image,'hard',true,stale,canPlayPuzzleDifficulty),false,'the forced next-level action is not blocked');
 assert.equal(blocked(image,'easy',false,stale,canPlayPuzzleDifficulty),false);
 assert.match(puzzle,/next:\(\)=>\{[\s\S]*?start\(nextImage,nextMode,true\);/);
});

test('Jigsaw "next level" uses the same forced start',()=>{
 const blocked=guardOf(jigsaw,'begin','jigsawProgress','canPlayJigsawDifficulty');
 assert.equal(blocked({id:'a'},'hard',true,{},canPlayJigsawDifficulty),false);
 assert.equal(blocked({id:'a'},'hard',false,{},canPlayJigsawDifficulty),true);
 assert.match(jigsaw,/begin\(nextImage,nextMode,true\)/);
});

test('sliding tiles move by CSS transform from their index, with reduced-motion fallback',()=>{
 assert.match(puzzle,/slotsByValue\.map\(\(i,v\)=><button key=\{v\}/);
 assert.match(puzzle,/'--col':i%n,'--row':Math\.floor\(i\/n\)/);
 assert.doesNotMatch(puzzle,/usePieceMotion\(/);
 assert.match(css,/\.puzzle-board-sliding > \.puzzle-tile \{[^}]*transform: translate\(calc\(var\(--col\)/);
 assert.match(css,/prefers-reduced-motion:reduce\) \{\s*\.puzzle-board-sliding > \.puzzle-tile \{\s*transition: none/);
 assert.match(css,/\.puzzle-tile\.movable \{\s*cursor: pointer/);
 // Tapping the blank is ignored instead of flashing "invalid".
 assert.match(puzzle,/if\(tilesRef\.current\[i\]===n\*n-1\)return;\s*setInvalidTile\(i\)/);
});

test('round wins and losses fire the shared win/lose effects',()=>{
 assert.match(puzzle,/gameEffect\(\{type:'win',selector:'\.puzzle-board'\}\)/);
 assert.match(jigsaw,/gameEffect\(\{type:'win',selector:'\.jigsaw-real-board'\}\)/);
 assert.match(mines,/gameEffect\(\{type:'win',selector:'\.mine-board'\}\)/);
 assert.match(mines,/gameEffect\(\{type:'lose',selector:'\.mine-board'\}\)/);
});

test('jigsaw drags with mouse and touch through one pointer path, without native HTML5 drag',()=>{
 assert.doesNotMatch(jigsaw,/pointerType==='mouse'\|\|phase/);
 assert.doesNotMatch(jigsaw,/dataTransfer|onDrop=|draggable onClick/);
 assert.match(jigsaw,/draggable=\{false\}/);
 assert.match(jigsaw,/setPointerCapture\(e\.pointerId\)/);
 assert.match(jigsaw,/className="jigsaw-drag-ghost"/);
 assert.match(jigsaw,/'drop-target'/);
 assert.match(css,/\.jigsaw-drag-ghost \{[^}]*pointer-events: none/);
});

test('jigsaw rotation keeps a running display angle; the solved check stays normalized',()=>{
 assert.match(jigsaw,/setSpin\(old=>\(\{\.\.\.old,\[piece\]:\(old\[piece\]\?\?\(rotations\[piece\]\|\|0\)\)\+direction\}\)\)/);
 assert.match(jigsaw,/rotation=\{angleOf\(piece\)\}/);
 // 270° + 90° displays as 360° (forward), while the stored rotation is 0° and counts as solved.
 assert.equal(270+90,360);
 assert.equal(normalizeJigsawRotation(270+90),0);
 assert.equal(isJigsawSolved([0],{0:normalizeJigsawRotation(-90-270)}),true);
});

test('mines: bigger phone cells, colours, pause when hidden, level in record, save without the clock',()=>{
 assert.match(mines,/className=\{`mine-board-scroll/);
 assert.match(css,/min-width: calc\(var\(--cols\) \* 32px/);
 for(let n=1;n<=8;n++)assert.match(css,new RegExp(`\.mine-cell\.n${n} \{ color:`));
 assert.match(mines,/'exploded'/);
 assert.match(mines,/wrong-flag/);
 assert.match(mines,/document\.addEventListener\('visibilitychange',hidden\)/);
 assert.match(mines,/setPhase\(p=>p==='playing'\?'paused':p\)/);
 assert.match(mines,/saveRecord\('mines',\{label:`\$\{fmtTime\(seconds\)\} · \$\{LEVEL_NAMES\[level\]\}`/);
 const deps=mines.match(/saveGameSession\('mines',sessionRef\.current\(\)\);else clearGameSession\('mines'\);\},\[([^\]]+)\]/);
 assert.ok(deps,'session save effect found');
 assert.doesNotMatch(deps[1],/seconds/);
 assert.match(mines,/seconds:secondsRef\.current/);
 assert.match(mines,/Màn hình nhỏ: chơi mức Khó/);
});
