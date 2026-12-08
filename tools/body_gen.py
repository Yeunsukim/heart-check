# 몸 그림(img/body.svg) 만들기: 오른쪽 반을 점으로 정하고 거울로 뒤집어 부드러운 윤곽을 만든다
import sys

R = [
 (150,16),(164,19),(173,30),(176,46),(174,60),(168,70),(160,77),
 (160,82),(161,90),
 (167,95),(180,98),(194,100),
 (207,107),(214,121),
 (217,140),(219,160),(219,178),
 (219,192),
 (222,214),(224,236),
 (224,250),
 (229,260),(231,274),(227,287),(219,291),(212,284),(209,268),
 (207,253),
 (203,232),(199,208),
 (197,192),
 (195,170),(193,150),
 (189,137),
 (187,160),(184,188),(182,208),
 (187,230),(191,252),(190,272),
 (186,300),(181,324),
 (177,342),(176,356),
 (179,372),(176,392),
 (170,404),
 (177,411),(173,418),(158,418),(156,410),
 (158,400),
 (158,380),(157,360),
 (156,342),
 (155,310),(153,282),
 (150,268),
]
L = [(300-x, y) for x, y in R[1:-1]][::-1]
P = R + L  # 시계 방향 한 바퀴

def smooth(pts, t=0.5):
  n = len(pts); d = f"M{pts[0][0]} {pts[0][1]}"
  for i in range(n):
    p0, p1, p2, p3 = pts[i-1], pts[i], pts[(i+1)%n], pts[(i+2)%n]
    c1 = (p1[0]+(p2[0]-p0[0])*t/3, p1[1]+(p2[1]-p0[1])*t/3)
    c2 = (p2[0]-(p3[0]-p1[0])*t/3, p2[1]-(p3[1]-p1[1])*t/3)
    d += f" C{c1[0]:.1f} {c1[1]:.1f} {c2[0]:.1f} {c2[1]:.1f} {p2[0]} {p2[1]}"
  return d + " Z"

SIL = smooth(P, 1.0)

def mirror(d_parts):
  return d_parts

svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 430">
  <!-- 사람 앞모습 (내 정보 화면). 피부 명암·근육 윤곽·머리카락·반바지 -->
  <defs>
    <path id="sil" d="{SIL}"/>
    <clipPath id="clip"><use href="#sil"/></clipPath>
    <linearGradient id="skin" x1="0" x2="1" y1="0" y2="0">
      <stop offset="0" stop-color="#b9785c"/>
      <stop offset=".3" stop-color="#dba387"/>
      <stop offset=".5" stop-color="#e9b79c"/>
      <stop offset=".7" stop-color="#dba387"/>
      <stop offset="1" stop-color="#b9785c"/>
    </linearGradient>
    <linearGradient id="vshade" x1="0" x2="0" y1="0" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity=".06"/>
      <stop offset=".5" stop-color="#000" stop-opacity="0"/>
      <stop offset="1" stop-color="#2a0f08" stop-opacity=".25"/>
    </linearGradient>
    <linearGradient id="cloth" x1="0" x2="1" y1="0" y2="0">
      <stop offset="0" stop-color="#1b1f26"/>
      <stop offset=".35" stop-color="#3a414c"/>
      <stop offset=".5" stop-color="#454d59"/>
      <stop offset=".65" stop-color="#3a414c"/>
      <stop offset="1" stop-color="#1b1f26"/>
    </linearGradient>
    <linearGradient id="hair" x1="0" x2="0" y1="0" y2="1">
      <stop offset="0" stop-color="#3a2a22"/>
      <stop offset="1" stop-color="#16100d"/>
    </linearGradient>
    <filter id="b1" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.2"/></filter>
    <filter id="b3" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3"/></filter>
    <filter id="b6" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="6"/></filter>
    <filter id="grain" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="11" result="n"/>
      <feColorMatrix in="n" type="matrix" values="0 0 0 0 .35  0 0 0 0 .18  0 0 0 0 .12  0 0 0 .45 -.18" result="g"/>
      <feComposite in="g" in2="SourceGraphic" operator="in" result="gi"/>
      <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="gi"/></feMerge>
    </filter>
  </defs>

  <!-- 바닥 그림자 -->
  <ellipse cx="150" cy="420" rx="46" ry="6" fill="#000" opacity=".55" filter="url(#b3)"/>

  <g filter="url(#grain)"><use href="#sil" fill="url(#skin)"/></g>
  <g clip-path="url(#clip)">
    <rect width="300" height="430" fill="url(#vshade)"/>
    <!-- 가장자리 그늘 (둥근 몸통 느낌) -->
    <use href="#sil" fill="none" stroke="#5a2a1a" stroke-width="10" opacity=".45" filter="url(#b6)"/>
    <use href="#sil" fill="none" stroke="#6b3424" stroke-width="3" opacity=".5" filter="url(#b1)"/>

    <!-- 얼굴: 눈썹 그늘, 눈, 코, 입, 턱 그늘 -->
    <ellipse cx="150" cy="73" rx="20" ry="6" fill="#6b3424" opacity=".35" filter="url(#b3)"/>
    <g fill="#7a3f2c" opacity=".35" filter="url(#b1)">
      <ellipse cx="140" cy="43" rx="6" ry="3"/><ellipse cx="160" cy="43" rx="6" ry="3"/>
    </g>
    <g fill="#f3e6df" opacity=".55"><ellipse cx="140.5" cy="45.3" rx="3.6" ry="1.5"/><ellipse cx="159.5" cy="45.3" rx="3.6" ry="1.5"/></g>
    <g fill="#3b2418" opacity=".8"><circle cx="140.8" cy="45.2" r="1.4"/><circle cx="159.2" cy="45.2" r="1.4"/></g>
    <path d="M136.6 44.4 q4 -2.4 8 0 M155.4 44.4 q4 -2.4 8 0" fill="none" stroke="#5a3022" stroke-width="1" opacity=".6"/>
    <path d="M134 39.5 q6 -2.5 12 -.5 M154 39 q6 -2 12 .5" fill="none" stroke="#3a2418" stroke-width="1.6" stroke-linecap="round" opacity=".55" filter="url(#b1)"/>
    <ellipse cx="147" cy="52" rx="1.8" ry="5" fill="#8a4a34" opacity=".3" filter="url(#b1)"/>
    <path d="M147 56.5 q3 1.4 6 0" fill="none" stroke="#7a3f2c" stroke-width="1.1" stroke-linecap="round" opacity=".5"/>
    <ellipse cx="151" cy="52" rx="2" ry="6" fill="#f6cdb5" opacity=".35" filter="url(#b1)"/>
    <path d="M144.5 63 q5.5 1.6 11 0" fill="none" stroke="#8c4436" stroke-width="1.3" stroke-linecap="round" opacity=".55"/>
    <ellipse cx="150" cy="65" rx="4.5" ry="1.6" fill="#c9806c" opacity=".35" filter="url(#b1)"/>
    <!-- 볼 -->
    <ellipse cx="136" cy="56" rx="6" ry="4" fill="#e8907a" opacity=".2" filter="url(#b3)"/>
    <ellipse cx="164" cy="56" rx="6" ry="4" fill="#e8907a" opacity=".2" filter="url(#b3)"/>
    <!-- 목 그늘 -->
    <rect x="137" y="76" width="26" height="16" fill="#6b3424" opacity=".3" filter="url(#b3)"/>
    <path d="M144 80 L146 94 M156 80 L154 94" stroke="#7a3f2c" stroke-width="1.5" opacity=".3" filter="url(#b1)"/>

    <!-- 쇄골 -->
    <path d="M147 100 Q130 103 112 103 M153 100 Q170 103 188 103" fill="none" stroke="#7a3f2c" stroke-width="1.6" stroke-linecap="round" opacity=".45" filter="url(#b1)"/>
    <path d="M146 102 Q130 106 114 106 M154 102 Q170 106 186 106" fill="none" stroke="#f6cdb5" stroke-width="1.6" stroke-linecap="round" opacity=".35" filter="url(#b1)"/>
    <!-- 어깨 빛 -->
    <ellipse cx="206" cy="118" rx="7" ry="12" fill="#f6cdb5" opacity=".35" filter="url(#b3)"/>
    <ellipse cx="94" cy="118" rx="7" ry="12" fill="#f6cdb5" opacity=".35" filter="url(#b3)"/>
    <!-- 가슴 근육 아래 그늘 -->
    <path d="M118 150 Q134 162 148 152 M152 152 Q166 162 182 150" fill="none" stroke="#6b3424" stroke-width="4" stroke-linecap="round" opacity=".35" filter="url(#b3)"/>
    <ellipse cx="133" cy="132" rx="15" ry="12" fill="#f6cdb5" opacity=".3" filter="url(#b6)"/>
    <ellipse cx="167" cy="132" rx="15" ry="12" fill="#f6cdb5" opacity=".3" filter="url(#b6)"/>
    <!-- 가운데 선·배 -->
    <path d="M150 112 L150 228" stroke="#7a3f2c" stroke-width="2" opacity=".25" filter="url(#b1)"/>
    <ellipse cx="150" cy="190" rx="22" ry="30" fill="#f6cdb5" opacity=".18" filter="url(#b6)"/>
    <path d="M136 172 q14 3 28 0 M137 192 q13 3 26 0" fill="none" stroke="#7a3f2c" stroke-width="1.5" opacity=".22" filter="url(#b1)"/>
    <ellipse cx="150" cy="214" rx="2.2" ry="3" fill="#5a2a1a" opacity=".55"/>
    <!-- 옆구리 그늘 -->
    <ellipse cx="183" cy="190" rx="5" ry="34" fill="#5a2a1a" opacity=".3" filter="url(#b3)"/>
    <ellipse cx="117" cy="190" rx="5" ry="34" fill="#5a2a1a" opacity=".3" filter="url(#b3)"/>

    <!-- 팔: 팔꿈치 주름, 앞쪽 빛 -->
    <path d="M208 190 q6 2 12 0 M80 190 q6 2 12 0" fill="none" stroke="#7a3f2c" stroke-width="1.4" opacity=".4" filter="url(#b1)"/>
    <ellipse cx="208" cy="160" rx="5" ry="22" fill="#f6cdb5" opacity=".3" filter="url(#b3)"/>
    <ellipse cx="92" cy="160" rx="5" ry="22" fill="#f6cdb5" opacity=".3" filter="url(#b3)"/>
    <ellipse cx="214" cy="225" rx="4" ry="20" fill="#f6cdb5" opacity=".25" filter="url(#b3)"/>
    <ellipse cx="86" cy="225" rx="4" ry="20" fill="#f6cdb5" opacity=".25" filter="url(#b3)"/>
    <!-- 손가락 사이 -->
    <path d="M218 278 L218 289 M223 276 L223 287 M82 278 L82 289 M77 276 L77 287" stroke="#6b3424" stroke-width="1" opacity=".5"/>

    <!-- 다리: 무릎, 정강이 빛, 안쪽 그늘 -->
    <ellipse cx="167" cy="345" rx="8" ry="9" fill="#f6cdb5" opacity=".35" filter="url(#b3)"/>
    <ellipse cx="133" cy="345" rx="8" ry="9" fill="#f6cdb5" opacity=".35" filter="url(#b3)"/>
    <path d="M160 352 q7 4 14 0 M126 352 q7 4 14 0" fill="none" stroke="#7a3f2c" stroke-width="1.3" opacity=".4" filter="url(#b1)"/>
    <ellipse cx="168" cy="380" rx="3" ry="16" fill="#f6cdb5" opacity=".3" filter="url(#b1)"/>
    <ellipse cx="132" cy="380" rx="3" ry="16" fill="#f6cdb5" opacity=".3" filter="url(#b1)"/>
    <ellipse cx="170" cy="306" rx="8" ry="24" fill="#f6cdb5" opacity=".25" filter="url(#b6)"/>
    <ellipse cx="130" cy="306" rx="8" ry="24" fill="#f6cdb5" opacity=".25" filter="url(#b6)"/>
    <!-- 발등 -->
    <path d="M160 412 l14 0 M126 412 l14 0" stroke="#f6cdb5" stroke-width="2" opacity=".3" filter="url(#b1)"/>

    <!-- 반바지 -->
    <g>
      <path d="M116 226 Q150 232 184 226 L189 244 L192 290 Q174 296 156 292 L152 274 Q150 270 148 274 L144 292 Q126 296 108 290 L111 244 Z" fill="url(#cloth)"/>
      <path d="M116 226 Q150 232 184 226 L185 234 Q150 240 115 234 Z" fill="#2a2f37"/>
      <path d="M117 233 Q150 239 183 233" fill="none" stroke="#5a626e" stroke-width="1" opacity=".6"/>
      <path d="M150 240 L150 268" stroke="#1a1d22" stroke-width="1.5" opacity=".6"/>
      <path d="M124 270 Q130 262 128 248 M176 270 Q170 262 172 248" fill="none" stroke="#1a1d22" stroke-width="2" opacity=".5" filter="url(#b1)"/>
      <path d="M110 288 Q126 293 144 290 M156 290 Q174 293 190 288" fill="none" stroke="#5a626e" stroke-width="1" opacity=".5"/>
    </g>
  </g>

  <!-- 머리카락 -->
  <path d="M124 44 C122 22 136 12 150 12 C166 12 179 22 177 44 C175 36 170 30 165 28 C158 33 144 34 132 30 C128 33 126 38 124 44 Z" fill="url(#hair)"/>
  <path d="M136 18 C146 14 160 15 168 20" fill="none" stroke="#6a4a3a" stroke-width="1.6" opacity=".6" stroke-linecap="round"/>
  <!-- 귀 -->
  <ellipse cx="124.5" cy="48" rx="3.5" ry="7" fill="#c98a6e"/>
  <ellipse cx="175.5" cy="48" rx="3.5" ry="7" fill="#c98a6e"/>
</svg>
'''
open(sys.argv[1], 'w', encoding='utf-8').write(svg)
print('ok')
