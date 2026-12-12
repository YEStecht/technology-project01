import test from 'node:test';
import assert from 'node:assert/strict';
import {submitRanking} from '../server/ranking-submit.js';
import {buildFixture} from './mission-designs.js';
import {MISSIONS} from '../src/missions.js';
function setup(){let counter, saved;const db={doc:()=>({}),runTransaction:fn=>fn({get:async()=>({data:()=>counter}),set:(_,v)=>counter=v})};const store={hasVerified:async()=>false,saveVerified:async(i,m,s,d)=>{saved=s;return true;}};const mission=MISSIONS[0];const args={db,store,identity:{uid:'u'},input:{missionId:mission.id,design:buildFixture(mission,{}),score:1000},now:()=>1000};return {args,get saved(){return saved;}};}
test('recomputes score and ignores forged client total',async()=>{const s=setup();const result=await submitRanking(s.args);assert.equal(result.score.total,973);assert.equal(s.saved.total,973);});
test('rejects malformed design and locked mission',async()=>{const s=setup();s.args.input.design={};await assert.rejects(submitRanking(s.args),{status:400});s.args.input.missionId=MISSIONS[1].id;await assert.rejects(submitRanking(s.args),{status:403});});
test('rate budget includes invalid attempts',async()=>{const s=setup();s.args.input.design={};for(let i=0;i<6;i++)await assert.rejects(submitRanking(s.args),{status:400});await assert.rejects(submitRanking(s.args),{status:429});});
test('hourly budget survives minute resets and expires after one hour',async()=>{
 const {args}=setup();
 let now=0;
 args.now=()=>now;
 args.input.design={};
 for(let i=0;i<40;i++){
   now=Math.floor(i/6)*60000;
   await assert.rejects(submitRanking(args),{status:400});
 }
 await assert.rejects(submitRanking(args),{status:429});
 now=3600000;
 await assert.rejects(submitRanking(args),{status:400});
});
