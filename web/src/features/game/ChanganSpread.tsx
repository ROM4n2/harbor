import { Lamp, lamps, Standee, type PopUp } from './Cutouts';
import { changanChapter } from './chapters/changan';
import { getPlateGeometry, getZonePoint } from './registry';
import type { ChanganToken } from './types';

const plate = getPlateGeometry('changan');
const { width: w, height: h } = plate;
const hallZone = getZonePoint('changan', 'hall', { x: 0.239, y: 0.535 });
const towerZone = getZonePoint('changan', 'tower', { x: 0.747, y: 0.392 });
const each = (n: number) => Array.from({ length: n }, (_, i) => i);

// One chapter's paper inventory, ordered back to front. The two landmark
// illustrations use the very same anchors as the clickable riddle targets.
const back: PopUp[] = [
  { art: 'city', x: 285, y: 282, width: 398, height: 153 },
  { art: 'city', x: 1078, y: 286, width: 423, height: 161, flip: true },
  { art: 'tree', x: 87, y: 388, width: 270, height: 261 },
  { art: 'tree', x: 1290, y: 392, width: 276, height: 268, flip: true },
  { art: 'hall', x: hallZone.x * w, y: hallZone.y * h + 112, width: 354, height: 331 },
  { art: 'tower', x: towerZone.x * w, y: towerZone.y * h + 180, width: 286, height: 375 },
];
const middle: PopUp[] = [
  { art: 'city', x: 1185, y: 517, width: 396, height: 158 },
  { art: 'peony', x: 465, y: 519, width: 143, height: 103 },
  { art: 'tree', x: 113, y: 593, width: 323, height: 306 },
  { art: 'tree', x: 1274, y: 618, width: 317, height: 303, flip: true },
  { art: 'peony', x: 950, y: 544, width: 162, height: 117, flip: true },
  { art: 'cat', x: 1107, y: 636, width: 189, height: 143 },
];
const front: PopUp[] = [
  { art: 'peony', x: 96, y: 774, width: 318, height: 230 },
  { art: 'peony', x: 293, y: 786, width: 212, height: 153, flip: true },
  { art: 'peony', x: 1298, y: 770, width: 303, height: 218, flip: true },
  { art: 'peony', x: 1104, y: 778, width: 182, height: 131 },
];

function Chain({ right = false }: { right?: boolean }) {
  return (
    <g transform={right ? 'translate(1376 0) scale(-1 1)' : undefined}>
      <g className="sheet-hinge">
        <path d="M-10 -12Q278 132 563 -8" stroke="#e0ac58" strokeWidth="3" fill="none" />
        {each(8).map((i) => {
          const x = 14 + i * 69,
            y = 280 * (x / 563) * (1 - x / 563) - 11;
          return (
            <g key={i} transform={`translate(${x} ${y})`}>
              <path d="M0 -3V30" stroke="#fbd492" strokeWidth="2" />
              <g transform={`translate(0 37) scale(${i % 3 === 0 ? 0.95 : 0.64})`}>
                <Lamp red={i % 3 !== 1} />
              </g>
            </g>
          );
        })}
      </g>
    </g>
  );
}

// Subtle Chongqing camellia petal accent unlocked once chongqing_to_changan is resonated.
function CamelliaEchoAccent() {
  const petals = [
    { x: 562, y: 124, r: -28, s: 1.05 },
    { x: 804, y: 146, r: 22, s: 0.9 },
    { x: 590, y: 274, r: 44, s: 0.85 },
    { x: 778, y: 264, r: -35, s: 1.0 },
    { x: 644, y: 84, r: 15, s: 0.72 },
  ];
  return (
    <g className="echo-accent" data-echo-accent="changan" aria-hidden>
      {petals.map((p, i) => (
        <g key={i} transform={`translate(${p.x} ${p.y}) rotate(${p.r}) scale(${p.s})`}>
          <path
            d="M0 -10 C8 -9 11 -1 0 11 C-11 -1 -8 -9 0 -10Z"
            fill="#e35674"
            stroke="#ffd4df"
            strokeWidth="1"
            opacity=".88"
          />
          <circle cx="0" cy="-2" r="2.2" fill="#ffe29a" />
        </g>
      ))}
    </g>
  );
}

export function Spread({
  light,
  traveling,
  echoed = false,
}: {
  light: ChanganToken | string;
  traveling: boolean;
  echoed?: boolean;
}) {
  const safeLight: ChanganToken =
    light === 'fish' || light === 'flower' ? light : 'moon';
  const hue = changanChapter.tokenHues[safeLight];

  return (
    <>
      <defs>
        <clipPath id="moon-inlay">
          <circle r="128" />
        </clipPath>
        <filter id="ink-shadow" x="-25%" y="-40%" width="150%" height="180%">
          <feFlood floodColor="#0c0826" />
          <feComposite in2="SourceAlpha" operator="in" />
          <feGaussianBlur stdDeviation="5" />
        </filter>
        <linearGradient id="gutter">
          <stop stopColor="#efaa67" stopOpacity="0" />
          <stop offset=".37" stopColor="#f5b970" stopOpacity=".15" />
          <stop offset=".495" stopColor="#150f2e" stopOpacity=".72" />
          <stop offset=".52" stopColor="#171329" stopOpacity=".62" />
          <stop offset=".75" stopColor="#df956c" stopOpacity=".09" />
          <stop offset="1" stopColor="#df956c" stopOpacity="0" />
        </linearGradient>
        <path
          id="paper-page"
          d="M0 28Q320 -16 688 53Q1033 -16 1376 28V708Q994 676 688 739Q308 677 0 708Z"
        />
        <radialGradient id="page-light" cx=".49" cy=".82" r=".83">
          <stop stopColor={hue} stopOpacity=".56" />
          <stop offset=".48" stopColor="#755470" stopOpacity=".5" />
          <stop offset="1" stopColor="#151a38" stopOpacity=".3" />
        </radialGradient>
      </defs>
      <rect width={w} height={h} fill="#151128" />
      {[25, 20, 14, 9, 5].map((y, i) => (
        <use
          key={y}
          y={y}
          href="#paper-page"
          fill={i % 2 === 0 ? '#c78c65' : '#ffe2a4'}
          stroke="#735145"
          strokeWidth="1.5"
        />
      ))}
      <use href="#paper-page" fill="#25274f" stroke="#ffc778" strokeWidth="2" />
      <use href="#paper-page" fill="url(#page-light)" />
      <path
        d="M0 44Q329 5 688 69Q1047 5 1376 44M0 694Q308 663 688 725Q994 662 1376 694"
        stroke="#f4c484"
        opacity=".66"
        strokeWidth="1.5"
        fill="none"
      />
      <path
        d="M0 612Q245 539 488 596T925 602T1376 566M0 629Q245 556 488 613T925 619T1376 583"
        stroke="#ffce87"
        strokeWidth="2"
        fill="none"
        opacity=".42"
      />
      <path d="M685 729l-17 39h45l9-39Z" fill="#ac2f36" />
      <rect x="526" width="324" y="53" height="680" fill="url(#gutter)" />
      <path d="M688 53V738" stroke="#f6c490" strokeWidth="1" opacity=".48" />
      {each(104).map((i) => (
        <use
          key={i}
          href="#spark"
          transform={`translate(${(i * 577) % w} ${68 + ((i * 137) % 600)}) scale(${i % 4 === 0 ? 0.9 : 0.39})`}
        />
      ))}
      <g className="sheet-back">
        {back.map((item, i) => (
          <Standee key={i} {...item} />
        ))}
        <g transform="translate(688 202)">
          <circle r="239" fill="url(#aura)" />
          <g className="sheet-hinge">
            <circle r="161" stroke={hue} strokeWidth="2" strokeDasharray="2 7" fill="none" />
            <circle r="152" stroke={hue} strokeWidth="1" fill="none" />
            <circle r="130" fill="url(#amber)" stroke="#ffe3a5" strokeWidth="4" />
            {safeLight === 'moon' && !traveling && (
              <image
                href={lamps.moon}
                x="-200"
                y="-179"
                width="410"
                height="410"
                clipPath="url(#moon-inlay)"
              />
            )}
            {safeLight !== 'moon' && (
              <image href={lamps[safeLight]} x="-103" y="-105" width="206" height="206" />
            )}
          </g>
        </g>
        {echoed && <CamelliaEchoAccent />}
        <use href="#cloud" transform="translate(396 250)" />
        <use href="#cloud" transform="translate(949 168) scale(-.89 .89)" />
        <Chain />
        <Chain right />
      </g>
      <g className="sheet-middle">
        {middle.map((item, i) => (
          <Standee key={i} {...item} />
        ))}
      </g>
    </>
  );
}

export function Fringe() {
  return (
    <g className="sheet-front">
      {front.map((item, i) => (
        <Standee key={i} {...item} />
      ))}
    </g>
  );
}
