import test from "node:test";
import assert from "node:assert/strict";
import { HINT_AUTO_HIDE_MS, createHintVisibility } from "./hint-visibility.js";

test("실패 직후 표시하고 6초 뒤 힌트 보기 버튼 상태로 닫음", () => {
  const events = [];
  let callback;
  let delay;
  const visibility = createHintVisibility({
    showCard: () => events.push("show"),
    hideCard: (available) => events.push(`hide:${available}`),
    setTimer: (next, milliseconds) => { callback = next; delay = milliseconds; return 1; },
    clearTimer: () => {},
  });
  visibility.autoShow();
  assert.deepEqual(events, ["show"]);
  assert.equal(delay, HINT_AUTO_HIDE_MS);
  callback();
  assert.deepEqual(events, ["show", "hide:true"]);
});

test("X로 즉시 닫고 다시 연 힌트는 자동 타이머를 만들지 않음", () => {
  const events = [];
  let timerCount = 0;
  const visibility = createHintVisibility({
    showCard: () => events.push("show"),
    hideCard: (available) => events.push(`hide:${available}`),
    setTimer: () => { timerCount += 1; return timerCount; },
    clearTimer: () => {},
  });
  visibility.autoShow();
  visibility.close();
  visibility.reopen();
  assert.equal(timerCount, 1);
  assert.deepEqual(events, ["show", "hide:true", "show"]);
});

test("설계 변경 시 카드와 다시 보기 버튼을 모두 초기화", () => {
  const hidden = [];
  const visibility = createHintVisibility({ showCard: () => {}, hideCard: (available) => hidden.push(available) });
  visibility.reset();
  assert.deepEqual(hidden, [false]);
});
