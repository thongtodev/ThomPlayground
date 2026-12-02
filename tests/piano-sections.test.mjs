import test from 'node:test';
import assert from 'node:assert/strict';
import {sliceStage,stageKey,validateSections} from '../src/features/piano/sections.js';
const map={startMs:0,endMs:10000,durationMs:10000,phrases:[[2100,4400],[7000,7500]],
notes:[{atMs:2100,durationMs:1500,phraseStart:2100},{atMs:7000,durationMs:0,phraseStart:7000}]};
test('whole-song playback includes the intro and outro',()=>{const w=sliceStage(map,null);assert.deepEqual([w.startMs,w.durationMs,w.notes],[0,10000,map.notes]);});
test('a verse reuses the master clock and clips held notes at its end',()=>{
 const section={name:'Verse',startMs:2000,endMs:3000};
 const cut=sliceStage(map,section);
 assert.deepEqual(cut.phrases,[[100,1000]]);assert.equal(cut.notes.length,1);
 assert.equal(cut.notes[0].atMs,100);assert.equal(cut.notes[0].durationMs,840);
 assert.equal(cut.startMs,2000);assert.equal(cut.durationMs,1000);
 assert.equal(stageKey({...section,name:'Tên mới'}),stageKey(section));
 assert.equal(map.notes[0].durationMs,1500);
});
test('empty, duplicated and out-of-range segments are rejected',()=>{
 const row={name:'Đoạn đầu',startMs:0,endMs:2100};
 assert.throws(()=>validateSections([row],map));
 assert.throws(()=>validateSections([{...row,startMs:-1}],map));
 const good={...row,endMs:3000};
 assert.throws(()=>validateSections([good,good],map));assert.deepEqual(validateSections([],map),[]);
});
