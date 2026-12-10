export const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;
export function bridgePreview(m, design) {
  const nodes = new Map((Array.isArray(design?.nodes) ? design.nodes : []).filter(n=>n && typeof n==="object").map(n=>[n.id,n]));
  const point = n => n && Number.isFinite(n.x) && Number.isFinite(n.y);
  const colors={road:'#4b5663',truss:'#d09040',rib:'#c85d44',tower:'#a5afb7',cable:'#9bb0bc',pier:'#9ca5aa'};
  const line = (a,b,type) => point(a)&&point(b) ? `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${typeof type==="string" && Object.hasOwn(colors,type) ? colors[type] : colors.truss}" stroke-width="${type==='road'?12:type==='pier'?15:7}" stroke-linecap="round"/>` : '';
  const piers=(Array.isArray(design?.piers)?design.piers:[]).map(p=>p && line(nodes.get(p.topNodeId),p.ground,'pier')).join('');
  const members=(Array.isArray(design?.members)?design.members:[]).map(p=>p && line(nodes.get(p.startNodeId),nodes.get(p.endNodeId),p.type??'truss')).join('');
  const pts=[...nodes.values(),...(Array.isArray(design?.piers) ? design.piers : []).map(p=>p?.ground),...m.supports].filter(point);
  const left=Math.max(0,Math.min(...pts.map(p=>p.x))-45), right=Math.min(960,Math.max(...pts.map(p=>p.x))+45);
  const ground=m.terrain.ground;
  const top=Math.min(320,...pts.map(p=>p.y))-30, bottom=Math.max(...ground.map(p=>p[1]),...pts.map(p=>p.y))+15;
  const terrain=`<path d="M${ground.map(p=>p.join(',')).join('L')}L960,${bottom}L0,${bottom}Z" fill="#b5a184" stroke="#897456" stroke-width="3"/>`;
  const water=m.order===5?'':`<rect x="0" y="${m.terrain.waterY}" width="960" height="${bottom-m.terrain.waterY}" fill="#a6cbd3"/>`;
  const supports=[...m.supports,...(m.archSeats??[])].map(p=>`<path d="M${p.x},${p.y}l-10,12h20Z" fill="#626b68"/>`).join('');
  return `<svg viewBox="${left} ${top} ${right-left} ${bottom-top}" role="img" aria-label="저장된 교량 설계"><rect x="0" y="${top}" width="960" height="${bottom-top}" fill="#f5eedc"/>${water}${terrain}${supports}${piers}${members}</svg>`;
}

export function approvalHistory(stats) {
  return Array.isArray(stats?.scoreHistory)
    ? stats.scoreHistory.filter(value=>Number.isFinite(value) && value>=0 && value<=1000).slice(-100)
    : [];
}

export function scoreGraph(history,best) {
  const points=history.map((v,j)=>[history.length===1?185:38+j*300/Math.max(1,history.length-1),108-v*.08]);
  const peak=history.indexOf(best);
  const graph=history.length?`<svg viewBox="0 0 360 140" role="img" aria-label="최근 승인 점수 변화">${[0,250,500,750,1000].map(v=>`<line x1="32" x2="342" y1="${108-v*.08}" y2="${108-v*.08}" stroke="#d4c7ab" stroke-dasharray="3 3"/><text x="29" y="${112-v*.08}" text-anchor="end" font-size="10">${v}</text>`).join('')}<polyline class="growth-line" pathLength="1" points="${points.map(p=>p.join(',')).join(' ')}" fill="none" stroke="#507c59" stroke-width="2.5"/>${points.map(([x,y],j)=>`<g class="growth-point" style="--delay:${j*900/Math.max(1,history.length-1)}ms"><title>${history[j]}점</title>${j===peak?`<path transform="translate(${x} ${y}) scale(1.8)" d="M0 -5L1.5 -1.5L5 -1.5L2.5 1L3 4.5L0 2.5L-3 4.5L-2.5 1L-5 -1.5L-1.5 -1.5Z" fill="#e9b43e" stroke="#91651c" stroke-width=".65"/>`:`<circle cx="${x}" cy="${y}" r="3" fill="#507c59"/>`}${history.length<=8?`<text x="${x}" y="${y-(j===peak?14:9)}" text-anchor="middle" font-size="11" fill="#315b43">${history[j]}</text>`:''}</g>${history.length<=8||j===0||j===history.length-1?`<text x="${x}" y="126" text-anchor="middle" font-size="10">${j+1}회</text>`:''}`).join('')}</svg>`:'';
  return graph;
}
