// The asterisks mark handwritten highlights in these fixed, local strings.
const notes = [
  ["보의 휨과 처짐",
    "다리에 *하중*이 작용하면 보가 *아래로 휘어질* 수 있다는 것을 알았다. 같은 재료와 단면, 하중 및 지지 조건에서도 *지지점 사이의 거리*가 길어질수록 *처짐*이 커진다.",
    "*지지점 사이의 거리*를 줄이거나 *보강 구조*를 추가하면 *처짐*을 줄일 수 있을 것이다."],
  ["교각의 역할",
    "*교각*을 설치하면 다리를 중간에서도 지지할 수 있다는 것을 알았다. *경간*(지지점 사이의 거리)이 짧아지면 처짐이 줄어들고 *하중*을 여러 지지점으로 전달할 수 있다.",
    "*교각*의 *위치와 개수*를 적절히 정하면 더욱 안정적인 교량을 설계할 수 있을 것이다."],
  ["삼각형 구조의 안정성",
    "*삼각형*은 사각형보다 힘이 작용할 때 형태가 쉽게 변하지 않는다는 것을 알았다. 이러한 삼각형을 연결한 *트러스 구조*는 적은 재료로도 안정적인 구조를 만들 수 있다.",
    "사각형 구조에 *대각선 부재*를 추가하여 *삼각형*으로 나누면 구조의 *안정성*을 높일 수 있을 것이다."],
  ["인장력과 압축력",
    "트러스의 부재에는 하중에 따라 *인장력*과 *압축력*이 작용한다는 것을 알았다. 부재마다 작용하는 힘의 종류와 크기가 다르며, 여러 부재가 힘을 전달하여 하중을 지탱한다.",
    "*힘 보기*를 활용하여 큰 힘이 작용하는 부재를 찾아 *보강*하면 더욱 효율적인 교량을 설계할 수 있을 것이다."],
  ["아치 구조의 원리",
    "아치는 위에서 작용하는 하중을 주로 *압축력*으로 양쪽 지지점에 전달한다는 것을 알았다. 이때 아치의 양끝에는 *바깥쪽으로 밀어내는 힘*이 발생하므로 양끝을 단단하게 지지해야 한다.",
    "아치의 형태뿐만 아니라 *양끝을 지지하는 구조*까지 고려해야 안정적인 교량을 설계할 수 있을 것이다."],
  ["타이드 아치의 원리",
    "타이드 아치는 아치의 양끝을 연결하여 *벌어짐*을 줄이는 구조라는 것을 알았다. *인장력*을 받는 *연결 부재*가 아치의 양끝을 잡아 주어 지지부에 전달되는 수평 방향의 힘을 줄일 수 있다.",
    "*압축력*에 유리한 아치와 *인장력*을 견디는 부재를 조합하면 각 구조의 장점을 함께 활용할 수 있을 것이다."],
  ["사장교의 원리",
    "사장교는 주탑과 도로를 케이블로 *직접 연결*하여 하중을 지탱하는 구조라는 것을 알았다. 케이블은 *인장력*을 받으며 도로의 하중을 주탑으로 전달한다. 주탑은 주로 *압축력*을 받으며 하중을 기초로 전달한다.",
    "주탑의 위치와 높이, *케이블의 배치*를 적절히 조절하면 중간에 교각을 설치하기 어려운 곳에서도 *긴 경간*의 교량을 설계할 수 있을 것이다."],
  ["안전하고 효율적인 교량 설계",
    "많은 재료를 사용하는 것이 반드시 좋은 설계는 아니라는 것을 알았다. 교량의 용도와 주변 환경을 고려하여 구조의 원리를 적절히 활용해야 한다. *필요한 곳에 부재*를 배치하면 *안전성*을 확보하면서도 재료를 효율적으로 사용할 수 있다.",
    "*설계와 실험, 개선*을 반복하며 교량의 *안전성*을 확보하고 *경제성과 효율성*까지 고려하는 것이 좋은 설계자의 역할일 것이다."],
];

const ink = "#624328";
const line = (d, color = ink, width = 4) => `<path d="${d}" stroke="${color}" stroke-width="${width}" fill="none"/>`;
const guide = d => `<g stroke-dasharray="6 6" opacity=".65">${line(d, ink, 2)}</g>`;
const label = (x,y,text,color=ink) => `<text x="${x}" y="${y}" fill="${color}">${text}</text>`;
const joints = (...points) => points.map(([x,y]) =>
  `<circle cx="${x}" cy="${y}" r="4" fill="#fff5dc" stroke="${ink}" stroke-width="2"/>`).join("");
function arrow(x,y,X,Y,color=ink) {
  const angle = Math.atan2(Y-y,X-x)*180/Math.PI;
  return line(`M${x} ${y}L${X} ${Y}`,color,3) +
    `<path transform="translate(${X} ${Y}) rotate(${angle})" fill="${color}" d="M0 0l-11 -5v10Z"/>`;
}
function bearings(x,X,y,roller=true) {
  return [x,X].map((a,i)=>`<g transform="translate(${a} ${y})">` +
    line("M0 0L-10 14H10Z",ink,2) + (i && roller ? joints([-5,18],[5,18]) : "") +
    line(`M-15 ${i && roller?23:15}h30`,ink,2) + "</g>").join("");
}

// Radial joints in a segmental arch. Opposing arrows act on the
// keystone, normal to its two contact faces.
function masonry(y, rise, push) {
  const radius = (120 ** 2 + rise ** 2) / (2 * rise);
  const half = Math.asin(120 / radius);
  const step = 2 * half / 13;
  const point = (a,r) => [180 + r*Math.sin(a), y-rise + radius-r*Math.cos(a)];
  const stones = Array.from({length:13}, (_,i) => {
    const a = i*step-half, b = a+step;
    const corners = [point(a,radius+10),point(b,radius+10),point(b,radius-10),point(a,radius-10)];
    const fill = i===6 ? "#e8ae65" : i%2 ? "#caa379" : "#e2c399";
    return `<polygon points="${corners.join(" ")}" fill="${fill}" stroke="${ink}" stroke-width="1.6"/>`;
  }).join("");
  const h = y-rise;
  return stones + arrow(138,h+3,169,h,push) + arrow(222,h+3,191,h,push);
}

function sketch(order, pull, push) {
  const load = (x,y) => arrow(x,y-32,x,y-3);
  const pair = y => load(105,y)+load(255,y);
  const thrust = y => arrow(60,y,12,y,"#000")+arrow(300,y,348,y,"#000");
  const arch = y => line(`M60 ${y}q120 -150 240 0`,push,5);
  switch (order) {
    case 1:
      return label(180,30,"하중을 받기 전")+line("M35 65H325")+bearings(35,325,65)+
        label(43,112,"지지점")+label(315,112,"지지점")+label(224,146,"하중")+
        guide("M35 185H325")+line("M35 185Q180 275 325 185")+bearings(35,325,185)+
        load(180,185)+arrow(180,186,180,228)+label(211,208,"처짐")+
        label(180,281,"개념도 · 처짐을 크게 그림");
    case 2:
      return label(180,23,"긴 경간 · 큰 처짐")+guide("M30 70H330")+
        line("M30 70Q180 144 330 70")+pair(98)+bearings(30,330,70)+
        label(180,148,"짧아진 두 경간 · 작은 처짐")+guide("M30 192H330")+
        line("M30 192q75 14 150 0q75 14 150 0")+pair(199)+bearings(30,330,192)+
        line("M174 193v48h12v-48M157 241h46v10h-46Z",ink,3)+
        label(215,224,"교각")+label(226,257,"기초")+label(180,288,"같은 하중 · 변형 과장");
    case 3:
      return label(180,23,"부재 길이 일정 · 연결점 회전 가능")+
        guide("M40 130V50H130V130")+line("M40 130L72 57H162L130 130Z M210 130L270 57L330 130Z")+
        arrow(12,57,68,57)+arrow(213,57,266,57)+
        joints([40,130],[72,57],[162,57],[130,130],[210,130],[270,57],[330,130])+
        label(96,159,"옆으로 기울어짐")+label(270,159,"형태를 잘 유지")+
        line("M30 244L80 187L130 244L180 187L230 244L280 187L330 244H30M80 187H280")+
        bearings(30,330,244)+label(180,286,"삼각형을 이은 트러스");
    case 4:
      return line("M54 55H126",pull,7)+arrow(54,55,10,55,pull)+arrow(126,55,170,55,pull)+
        line("M234 55H306",push,7)+arrow(191,55,234,55,push)+arrow(349,55,306,55,push)+
        label(90,32,"인장력",pull)+label(270,32,"압축력",push)+load(180,143)+label(217,117,"하중")+
        line("M51 242L180 143L309 242",push,6)+line("M51 242H309",pull,6)+
        bearings(51,309,242)+joints([51,242],[180,143],[309,242])+
        label(85,179,"압축",push)+label(275,179,"압축",push)+label(180,271,"인장",pull);
    case 5:
      return label(180,22,"약한 지지 · 양끝이 벌어짐")+guide("M60 98Q180 -28 300 98")+
        masonry(98,39,push)+thrust(108)+label(180,112,"교대를 밖으로 미는 힘","#000")+
        arrow(180,126,180,154,"#000")+masonry(235,69,push)+label(180,202,"압축",push)+
        line("M45 241h30v22H45ZM285 241h30v22h-30Z")+
        arrow(10,268,58,236,"#000")+arrow(350,268,302,236,"#000")+
        label(180,247,"위·안쪽으로 받치는 반력","#000")+label(180,288,"양끝을 단단히 지지");
    case 6:
      return label(180,22,"일반 아치")+masonry(106,55,push)+thrust(109)+bearings(60,300,114,false)+
        label(180,120,"교대에 가하는 수평 추력","#000")+label(180,156,"타이드 아치 · 리브 압축",push)+
        arch(250)+line("M120 194V250M180 175V250M240 194V250",pull,3)+
        line("M60 250H300",pull,6)+bearings(60,300,250)+
        arrow(110,240,64,240,pull)+arrow(250,240,296,240,pull)+
        arrow(180,210,180,246,"#000")+arrow(35,285,35,251,"#000")+arrow(325,285,325,251,"#000")+
        label(180,285,"타이 부재의 인장력",pull);
    case 7:
      return label(180,24,"케이블 인장",pull)+line("M20 161H340",ink,6)+
        line("M100 48V235M260 48V235",push,8)+line("M80 235h40v12H80ZM240 235h40v12h-40Z")+
        line("M60 161L100 48L140 161M220 161L260 48L300 161",pull,4)+
        load(180,161)+label(180,113,"도로 하중")+arrow(86,178,86,228,push)+arrow(274,178,274,228,push)+
        label(180,64,"주탑 압축",push)+line("M154 214h52l-10 12h-32ZM170 214v-11h17v11M145 231h70",ink,3)+
        label(96,274,"기초")+label(180,261,"항로")+label(264,274,"기초");
    case 8:
      // Same traffic, contest-v1 truss and girder fixtures (rounded costs).
      return label(180,23,"같은 통행 조건 · 두 설계 모두 승인")+
        line("M30 103H330M47 53H297M30 103l17 -50 33 50 17 -50 33 50 17 -50 33 50 17 -50 33 50 17 -50 33 50 17 -50 33 50",ink,3)+
        bearings(30,330,103)+label(180,135,"트러스 · 비용 530")+
        line("M30 170H330M97 170v42m-13 0h26M263 170v42m-13 0h26")+bearings(30,330,170)+
        label(180,238,"교각을 둔 보 · 비용 364")+label(180,265,"같은 재료라면 양이 늘수록 자중 증가")+
        label(180,289,"절약하기 전에 안전부터 확인!");
  }
}

export function researchNote(m, color) {
  const [title,body,secret] = notes[m.order-1];
  const highlight = text => text.replace(/\*([^*]+)\*/g,"<mark>$1</mark>");
  // Sample the same display scale for both signs, without implying a measured magnitude.
  const tone = type => color({type,force:40000});
  return `<svg viewBox="0 0 360 300" role="img" aria-label="${title} 개념도" stroke-linecap="round" stroke-linejoin="round" text-anchor="middle">
    <desc>${m.knowledge}</desc>${sketch(m.order,tone("tension"),tone("compression"))}</svg>
    <div class="research-copy"><h2>${title}</h2><p>${highlight(body)}</p>
    <h3><svg aria-hidden="true" viewBox="0 0 32 32">${line("M4 14L29 9L9 29L14 2L26 27L3 13","#b53627",2.6)}</svg>설계의 비밀</h3>
    <p>${highlight(secret)}</p></div>`;
}
