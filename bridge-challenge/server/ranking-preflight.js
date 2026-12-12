// Resource and shape checks only. Canonical arch/member validation is still required
// before enabling public submissions. Never treat this as proof of legal geometry.
export function rankingPreflight(design) {
  if (!design || typeof design !== 'object' || Array.isArray(design)) return false;
  const {nodes,members,piers}=design;
  if (![nodes,members,piers].every(Array.isArray) || nodes.length<2 || nodes.length>160 || members.length>240 || piers.length>32) return false;
  const id = v => typeof v==='string' && /^[A-Za-z0-9_-]{1,80}$/.test(v);
  const point = p => p && Number.isFinite(p.x) && Number.isFinite(p.y) && Math.abs(p.x)<=10000 && Math.abs(p.y)<=10000;
  const unique = rows => rows.every(r=>r && id(r.id)) && new Set(rows.map(r=>r.id)).size===rows.length;
  if (![nodes,members,piers].every(unique) || !nodes.every(point)) return false;
  const ids=new Set(nodes.map(n=>n.id));
  if (!members.every(m=>ids.has(m.startNodeId)&&ids.has(m.endNodeId)&&m.startNodeId!==m.endNodeId)) return false;
  if (!piers.every(p=>ids.has(p.topNodeId)&&point(p.ground))) return false;
  // Bound nested metadata before serialization; reject exotic/non-JSON values.
  let count=0;
  function bounded(v,depth=0) {
    if (++count>20000 || depth>10) return false;
    if (v===null || typeof v==='boolean') return true;
    if (typeof v==='number') return Number.isFinite(v)&&Math.abs(v)<=1e9;
    if (typeof v==='string') return v.length<=256;
    if (typeof v!=='object') return false;
    return Object.keys(v).every(k=>k.length<=80 && !['__proto__','constructor','prototype'].includes(k) && bounded(v[k],depth+1));
  }
  return bounded(design) && Buffer.byteLength(JSON.stringify(design))<=120000;
}
