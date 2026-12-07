import test from "node:test";
import assert from "node:assert/strict";
import {cleanPointerRoundoff,axialColor,learningCard} from "./workbench.js";
import {MISSIONS} from "./missions.js";
test("SVG 포인터 왕복 오차만 제거하고 격자 밖 케이블·아치 좌표는 보존한다",()=>{
  assert.equal(cleanPointerRoundoff(319.99998735),320);
  assert.equal(cleanPointerRoundoff(440.0000084),440);
  assert.equal(cleanPointerRoundoff(320.025),320.025);
});
test("부호와 힘의 크기에 따른 명암은 프레임마다 같은 척도를 사용한다",()=>{
  const color=(force,type)=>axialColor({force,type});
  assert.notEqual(color(10,"tension"),color(100000,"tension"));
  assert.notEqual(color(-100000,"compression"),color(100000,"tension"));
  assert.equal(color(0,"zero"),axialColor({type:"tension",force:0,slack:true}));
});
test("여덟 의뢰의 학습 카드는 해당 의뢰 원리와 자체 도식을 포함한다",()=>{
  for(const m of MISSIONS){
    assert(learningCard(m).includes(m.knowledge));
    assert(learningCard(m).includes('role="img"'));
  }
});
