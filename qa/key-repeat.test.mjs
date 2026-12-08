// since v12.11.0: held keys' auto-repeat. Run: node --test qa/key-repeat.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {routeKeyDown} from '../keyboard.js';
const ev=(key,{repeat=false,target=null}={})=>({key,repeat,target,isComposing:false,defaultPrevented:false,ctrlKey:false,metaKey:false,altKey:false,prevented:false,preventDefault(){this.prevented=true;}});
const button={closest:s=>s.includes('button')?button:null};
test('first press still acts; auto-repeat of Escape, F3 and 1-4 does nothing',()=>{
 const keys=new Set();
 assert.equal(routeKeyDown(ev('Escape'),'running',keys),'pause');
 assert.equal(routeKeyDown(ev('Escape',{repeat:true}),'paused',keys),null,'held Escape does not resume');
 assert.equal(routeKeyDown(ev('F3'),'running',keys),'stats');
 assert.equal(routeKeyDown(ev('F3',{repeat:true}),'running',keys),null);
 assert.equal(routeKeyDown(ev('1'),'upgrade',keys),'upgrade:1');
 const held=ev('1',{repeat:true});assert.equal(routeKeyDown(held,'upgrade',keys),null,'held 1 never picks the next level-up');assert.equal(held.prevented,true);
});
test('held Enter on a dialog button is swallowed; held movement keys still move',()=>{
 const keys=new Set();const enter=ev('Enter',{repeat:true,target:button});
 assert.equal(routeKeyDown(enter,'upgrade',keys),null);assert.equal(enter.prevented,true,'no repeated click activation');
 routeKeyDown(ev('w',{repeat:true}),'running',keys);assert.ok(keys.has('w'));
});
