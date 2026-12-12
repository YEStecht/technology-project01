import test from 'node:test';
import assert from 'node:assert/strict';
import {rankingProjection} from '../server/ranking-core.js';
const r=(uid,total,extra={})=>({uid,score:{total},schoolYear:'TEST',verified:true,consent:true,nickname:uid,artworkId:'art-'+uid,...extra});
test('competition ranks, personal best, teacher and unverified exclusion',()=>{
 const p=rankingProjection([r('a',900),r('b',900),r('c',800),r('a',700),r('d',999,{teacher:true}),r('e',999,{verified:false}),r('f',999,{schoolYear:2026})],'c',true);
 assert.deepEqual(p.entries.map(x=>x.rank),[1,1,3]); assert.equal(p.ownRecord.score,800);
});
test('private records and own record outside top ten',()=>{
 const p=rankingProjection(Array.from({length:12},(_,i)=>r(String(i),900-i,{consent:i!==0})),'11',false);
 assert.equal(p.entries.length,10); assert.equal(p.ownRecord.rank,12); assert.equal(p.entries[0].artworkId,null); assert.equal(p.entries[1].nickname,''); assert.equal(p.works.length,3);
});
test('admin, trial and non-boolean verification never qualify for the board or hall',()=>{
 const p=rankingProjection([r('a',999,{admin:true}),r('b',999,{teacherTrial:true}),r('c',900,{verified:'true'}),r('d',850,{role:'teacher'})],'a',true);
 assert.deepEqual(p,{entries:[],ownRecord:null,works:[]});
});
