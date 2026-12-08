// 변 모양 그림 (브리스톨 대변 척도 1~7형). 명암·질감을 넣되 보기 거북하지 않게 도자기 접시 위에 그린다.
const r1 = n => Math.round(n * 10) / 10;

// 울퉁불퉁한 덩어리 윤곽 (같은 seed면 늘 같은 모양)
function blob(cx, cy, rx, ry, rough, seed, n = 18) {
  const p = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + rough * (Math.sin(a * 3 + seed) * 0.5 + Math.sin(a * 5 + seed * 1.7) * 0.3 + Math.sin(a * 7 + seed * 2.3) * 0.2);
    p.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
  }
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let d = `M${mid(p[0], p[1]).map(r1).join(' ')}`;
  for (let i = 1; i <= n; i++) { const a = p[i % n], b = p[(i + 1) % n]; d += ` Q${r1(a[0])} ${r1(a[1])} ${mid(a, b).map(r1).join(' ')}`; }
  return d + 'Z';
}

const TONE = { 1: ['#8c5f38', '#5a3720', '#2f1c10'], 2: ['#916339', '#5e3a21', '#321e11'], 3: ['#a0703f', '#6e4627', '#3a2414'],
  4: ['#b07d48', '#7c5029', '#462b16'], 5: ['#b9884f', '#86582e', '#50331b'], 6: ['#c0935a', '#946437', '#5e3d20'], 7: ['#b88a52', '#8f6236', '#5a3a1e'] };

export function stoolSvg(t) {
  const id = `bs${t}`, [hi, md, dk] = TONE[t] || TONE[4];
  const fill = `url(#${id}g)`;
  const lump = (cx, cy, rx, ry, rough, seed) => `<path d="${blob(cx, cy, rx, ry, rough, seed)}" fill="${fill}"/>
    <ellipse cx="${cx - rx * 0.3}" cy="${cy - ry * 0.4}" rx="${rx * 0.35}" ry="${ry * 0.22}" fill="#fff" opacity=".16" filter="url(#${id}b)"/>`;
  const tube = (d, w, cy, crack) => `<path d="${d}" fill="none" stroke="url(#${id}t)" stroke-width="${w}" stroke-linecap="round"/>
    <path d="${d}" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".18" transform="translate(0 -${w * 0.28})" filter="url(#${id}b)"/>${crack || ''}`;
  let s = '';
  if (t === 1) s = [[20, 35, 8, 7.5, 1], [40, 30, 9, 8.5, 2.4], [60, 37, 8, 7.5, 4.1], [80, 30, 9, 8.5, 5.3], [100, 36, 7.5, 7, 6.9]].map(([x, y, a, b, sd]) => lump(x, y, a, b, 0.2, sd)).join('');
  else if (t === 2) s = `<path d="${[18, 30, 42, 54, 66, 78, 90, 102].map((x, i) => blob(x, 33 + Math.sin(i * 1.3) * 2.5, 10.5, 10, 0.16, i * 1.9)).join(' ')}" fill="${fill}"/>
    ${[24, 36, 48, 60, 72, 84, 96].map((x, i) => `<path d="M${x} ${24 + (i % 2)} q2 9 0 18" fill="none" stroke="${dk}" stroke-width="1.4" opacity=".35"/>`).join('')}
    <ellipse cx="50" cy="27" rx="30" ry="3" fill="#fff" opacity=".14" filter="url(#${id}b)"/>`;
  else if (t === 3) s = tube('M18 35 C40 29 78 41 102 32', 21, 34, `<g fill="none" stroke="${dk}" stroke-width="1.3" stroke-linecap="round" opacity=".75">
      ${[26, 36, 46, 56, 66, 76, 86, 95].map((x, i) => `<path d="M${x} ${27 + (i % 3)} l2 3 l-1.5 3 l2 3"/>`).join('')}</g>`);
  else if (t === 4) s = tube('M16 38 C34 26 56 26 70 34 C84 42 96 38 104 30', 16, 34);
  else if (t === 5) s = [[28, 35, 14, 10, 0.06, 1], [60, 32, 15, 11, 0.07, 3], [92, 36, 13, 9.5, 0.06, 5]].map(([x, y, a, b, r, sd]) => lump(x, y, a, b, r, sd)).join('');
  else if (t === 6) s = `<path d="${blob(56, 36, 38, 11, 0.13, 2, 34)}" fill="${fill}"/>
    <path d="${blob(98, 38, 9, 6, 0.25, 7)} ${blob(18, 37, 6, 4, 0.3, 3)} ${blob(76, 40, 9, 5, 0.25, 5)}" fill="${fill}"/>
    <g fill="${md}" opacity=".7">${[[30, 26], [44, 25], [62, 26], [80, 28], [92, 33]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${2 + (i % 2)}"/>`).join('')}</g>
    <ellipse cx="50" cy="30" rx="18" ry="4" fill="#fff" opacity=".14" filter="url(#${id}b)"/>`;
  else if (t === 7) s = `<path d="${blob(60, 36, 48, 13, 0.16, 4, 26)}" fill="${md}" opacity=".88"/>
    <path d="${blob(60, 35, 38, 9, 0.12, 6, 22)}" fill="${hi}" opacity=".35"/>
    <ellipse cx="44" cy="31" rx="14" ry="2.5" fill="#fff" opacity=".45" filter="url(#${id}b)"/><ellipse cx="80" cy="38" rx="7" ry="1.6" fill="#fff" opacity=".35"/>`;
  return `<svg viewBox="0 0 120 62" class="stool" role="img" aria-label="${t}형 변 모양">
  <defs>
    <linearGradient id="${id}p" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#f4f1ec"/><stop offset="1" stop-color="#d6cfc5"/></linearGradient>
    <radialGradient id="${id}g" cx=".38" cy=".3" r=".8"><stop offset="0" stop-color="${hi}"/><stop offset=".55" stop-color="${md}"/><stop offset="1" stop-color="${dk}"/></radialGradient>
    <linearGradient id="${id}t" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="22" y2="46"><stop offset="0" stop-color="${dk}"/><stop offset=".3" stop-color="${hi}"/><stop offset=".6" stop-color="${md}"/><stop offset="1" stop-color="${dk}"/></linearGradient>
    <filter id="${id}b" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.4"/></filter>
    <filter id="${id}n" filterUnits="userSpaceOnUse" x="0" y="0" width="120" height="62">
      <feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" seed="${t * 3}" result="n"/>
      <feColorMatrix in="n" type="matrix" values="0 0 0 0 .15  0 0 0 0 .08  0 0 0 0 .03  0 0 0 .5 -.2" result="g"/>
      <feComposite in="g" in2="SourceGraphic" operator="in" result="gi"/>
      <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="gi"/></feMerge>
    </filter>
  </defs>
  <rect x="1" y="1" width="118" height="60" rx="12" fill="url(#${id}p)"/>
  <ellipse cx="60" cy="47" rx="48" ry="5" fill="#5a4634" opacity=".28" filter="url(#${id}b)"/>
  <g filter="url(#${id}n)">${s}</g>
</svg>`;
}

// 이름과 뜻
export const BRISTOL = [
  null,
  ['딱딱한 알갱이', '토끼똥처럼 따로 떨어진 딱딱한 덩어리', 'hard'],
  ['울퉁불퉁 뭉침', '덩어리가 뭉친 울퉁불퉁한 소시지', 'hard'],
  ['갈라진 소시지', '겉에 금이 간 소시지 모양', 'ok'],
  ['매끈한 소시지', '매끈하고 부드러운 소시지 · 가장 좋아요', 'ok'],
  ['부드러운 조각', '가장자리가 뚜렷한 부드러운 조각', 'ok'],
  ['흐물흐물', '가장자리가 뭉개진 진흙 같은 변', 'loose'],
  ['물 같음', '덩어리 없이 물 같은 변', 'loose'],
];
