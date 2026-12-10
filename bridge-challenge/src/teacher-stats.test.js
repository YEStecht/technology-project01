import test from "node:test";
import assert from "node:assert/strict";
import { MISSIONS } from "./missions.js";
import { classRecord, findStudents, studentRecord } from "./teacher-stats.js";
import { failureLabel, recordFailureDetails } from "./failure-statistics.js";
import { bridgePreview, scoreGraph } from "./growth-visuals.js";

const id=MISSIONS[0].id;
const stats=(uid,nickname,state)=>studentRecord({uid,nickname},state);

test("counts actual complete missions, results and score history for roster members",()=>{
  const a=stats("a","다리",{
    progress:{approved:[id]},
    stats:{[id]:{success:3,failure:1,scoreHistory:[840,720,806]}},
    works:{[id]:{best:{score:{total:860},design:{nodes:[]}}}}
  });
  const b=stats("b","교각",{stats:{[id]:{success:0,failure:8,scoreHistory:[null,"900",-1,1001]}}});
  const c=stats("c","새 학생",null);
  const room=classRecord([a,b,c]);
  assert.deepEqual([room.registered,room.success,room.failure,room.total],[3,3,9,12]);
  assert.equal(room.missions[0].completed,1);
  assert.equal(a.missions[0].best,860);
  assert.deepEqual(a.missions[0].history,[840,720,806]);
  assert.deepEqual(b.missions[0].history,[]);
  assert.equal(b.missions[0].best,null);
  assert.deepEqual(findStudents([b,a,c],"","progress").map(row=>row.uid),["a","b","c"]);
  assert.deepEqual(findStudents([c,a,b],"","attempts").map(row=>row.uid),["b","a","c"]);
  assert.deepEqual(findStudents([a,b,c]," 교각 ","progress").map(row=>row.uid),["b"]);
});

test("aggregates each actual reason once per attempt and keeps legacy latest entries separate",()=>{
  const fresh={failure:2};
  recordFailureDetails(fresh,[{code:"deflection"},{code:"deflection"},{code:"buckling"},{code:"__proto__"}]);
  recordFailureDetails(fresh,[{code:"deflection"}]);
  assert.deepEqual(fresh.failureCounts,{deflection:2,buckling:1});
  const a=stats("a","A",{stats:{[id]:fresh}});
  const b=stats("b","B",{stats:{[id]:{failure:7,lastFailure:["deflection","deflection","arch_seats"]}}});
  const c=stats("c","C",{stats:{[id]:{failure:15}}});
  const row=classRecord([a,b,c]).missions[0];
  assert.equal(row.failure,24);
  assert.deepEqual([...row.reasons],[["deflection",2],["buckling",1]]);
  assert.deepEqual([...row.latest],[["deflection",1],["arch_seats",1]]);
  assert.match(failureLabel("arch_seats"),/받침/);
});

test("shared growth graphics use saved scores and ignore untrusted preview fields",()=>{
  const m=MISSIONS[0];
  const design={nodes:[null,{id:1,x:100,y:150},{id:2,x:300,y:150}],
    members:[{startNodeId:1,endNodeId:2,type:'"><script>alert(1)</script>'}],piers:[null]};
  const svg=bridgePreview(m,design);
  assert.match(svg,/<line x1="100"/);
  assert.doesNotMatch(svg,/script/);
  assert.equal(scoreGraph([],900),"");
  assert.match(scoreGraph([800,820],820),/820점/);
});
