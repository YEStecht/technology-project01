import { connectedNodeIds, findRoadPath, memberLength, memberType, MEMBER_TYPES, nodeRestraints } from "./bridge-model.js";
import { analyzeBridge, findLoadNode } from "./truss-analysis.js";
import { memberSegments } from "./editor-geometry.js";

const invalid = (code, message) => ({
  analysisStatus: "invalid", passed: false, failureDetails: [{ code }], failureReasons: [message],
});

function roadLoad(design, path) {
  const segments = new Map(memberSegments(design).map((segment) => [segment.member.id, segment]));
  const route = path.memberIds.map((id, index) => {
    const { a, b } = segments.get(id);
    return { id, a, b, forward: a.id === path.nodeIds[index], length: memberLength(a, b) };
  });
  let remaining = route.reduce((length, segment) => length + segment.length, 0) / 2;
  for (const { id, a, b, forward, length } of route) {
    if (remaining > length) {
      remaining -= length;
      continue;
    }
    let position = forward ? remaining / length : 1 - remaining / length;
    // Apply the load to a span if the path midpoint lands directly on a support.
    if ((position < 1e-7 && nodeRestraints(a).y) || (position > 1 - 1e-7 && nodeRestraints(b).y)) position = 0.5;
    return {
      memberId: id, position,
      point: { x: a.x + (b.x - a.x) * position, y: a.y + (b.y - a.y) * position },
    };
  }
  return null;
}

export function prepareStaticTest(design, { requireRoad = false } = {}) {
  const hasRoad = design.members.some((member) => memberType(member) === MEMBER_TYPES.ROAD);
  const path = hasRoad ? findRoadPath(design) : null;
  if ((requireRoad || hasRoad) && !path) return { error: invalid("road_disconnected", "도로가 양쪽 지지점까지 이어져야 해요.") };
  if (!design.members.length) return { error: invalid("empty_design", "하중을 받을 교량을 먼저 만들어 주세요.") };

  const connected = connectedNodeIds(design);
  const supports = design.nodes.filter(({ id }) => connected.has(id)).map(nodeRestraints);
  if (!supports.some(({ x }) => x) || supports.filter(({ y }) => y).length < 2) {
    return { error: invalid("insufficient_support", "연결된 구조에 수평 지지와 두 곳 이상의 수직 지지가 필요해요.") };
  }
  if (!connected.has("N2")) return { error: invalid("disconnected", "오른쪽 지지점까지 부재를 연결해 주세요.") };
  if (connected.size !== design.nodes.length) {
    return { error: invalid("disconnected_structure", "교량에 연결되지 않은 부재나 교각이 있어요.") };
  }

  const node = path ? null : findLoadNode(design);
  const target = path ? roadLoad(design, path) : node && { nodeId: node.id, point: node };
  return target ? { target } : { error: invalid("load_point", "교량 중앙 부근에 하중을 받을 절점을 만들어 주세요.") };
}

export function runStaticTest(design, loadN, options) {
  const setup = prepareStaticTest(design, options);
  if (setup.error) return setup.error;
  const { point, ...target } = setup.target;
  const result = analyzeBridge(design, { loads: [{ ...target, fy: loadN }] });
  return { ...result, load: loadN };
}
