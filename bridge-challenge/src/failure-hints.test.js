import test from "node:test";
import assert from "node:assert/strict";
import { selectFailureHints, selectMemberHint } from "./failure-hints.js";

const result = (...codes) => ({ passed: false, failureDetails: codes.map((code) => ({ code, memberId: "M1" })) });

test("실패 원인별로 계산 결과에 맞는 학습 힌트를 선택", () => {
  assert.match(selectFailureHints(result("unstable"))[0].hint, /삼각형/);
  assert.match(selectFailureHints(result("tension_strength"))[0].hint, /잡아당기는 힘/);
  assert.match(selectFailureHints(result("compression_strength"))[0].hint, /압축력/);
  assert.match(selectFailureHints(result("buckling"))[0].hint, /길이를 줄일/);
  assert.match(selectFailureHints(result("disconnected"))[0].hint, /오른쪽 도착/);
  assert.match(selectFailureHints(result("load_point"))[0].hint, /중앙 부근/);
});

test("여러 원인은 우선순위로 정렬하고 관련 부재를 전달", () => {
  const hints = selectFailureHints(result("compression_strength", "buckling"));
  assert.deepEqual(hints.map(({ code }) => code), ["buckling", "compression_strength"]);
  assert.deepEqual(hints[0].memberIds, ["M1"]);
});

test("성공 시 힌트를 표시하지 않고 알 수 없는 오류는 중립 안내", () => {
  assert.deepEqual(selectFailureHints({ passed: true, failureDetails: [] }), []);
  assert.match(selectFailureHints({ passed: false, failureDetails: [{ code: "other" }] })[0].hint, /정확하게 분석하기 어려워요/);
});

test("문제 부재를 선택하면 그 부재의 실제 실패 힌트만 반환", () => {
  const analysis = {
    passed: false,
    failureDetails: [
      { code: "tension_strength", memberId: "M1" },
      { code: "buckling", memberId: "M2" },
    ],
  };
  assert.equal(selectMemberHint(analysis, "M2").code, "buckling");
  assert.equal(selectMemberHint(analysis, "M3"), null);
});
