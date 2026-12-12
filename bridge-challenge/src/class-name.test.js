import test from "node:test";
import assert from "node:assert/strict";
import { suggestClassName } from "./class-name.js";

test("설계 사무소 이름 추천은 기존 이름을 피한다", () => {
  const names = [];
  for (let i = 0; i < 40; i++) {
    const name = suggestClassName(names, () => 0);
    assert.ok(!names.includes(name));
    assert.ok(name.includes("설계 사무소"));
    names.push(name);
  }
});
test("추천 이름은 정규화된 기존 이름과 중복되지 않는다", () => {
  assert.equal(suggestClassName([" 혁신 설계 사무소 "], () => 0), "발명 설계 사무소");
});
