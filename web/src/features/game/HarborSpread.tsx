import { geometryManifest } from '@/shared/stage/geometry';
import { StandeePiece, type StandeePieceProps } from './StandeeBase';
import beacon from './paper/harbor/beacon.webp';
import shell from './paper/harbor/shell.webp';
import sail from './paper/harbor/sail.webp';
import lighthouse from './paper/harbor/lighthouse.webp';
import pier from './paper/harbor/pier.webp';
import boathouse from './paper/harbor/boathouse.webp';
import village from './paper/harbor/village.webp';
import waves from './paper/harbor/waves.webp';
import pine from './paper/harbor/pine.webp';
import courier from './paper/harbor/courier.webp';

export const harborTokens: Record<'beacon' | 'shell' | 'sail', string> = {
  beacon,
  shell,
  sail,
};

export const harborCourier: string = courier;

const { width: w, height: h, flat_zones_0deg: zones } = geometryManifest.plates['space-harbor'];
const harborHues: Record<string, string> = {
  beacon: '#ffd784',
  shell: '#87e5df',
  sail: '#ff9d7e',
};
const each = (n: number) => Array.from({ length: n }, (_, i) => i);

const pieces = { lighthouse, pier, boathouse, village, waves, pine };
type HarborPiece = Omit<StandeePieceProps, 'href' | 'shadowFilterId' | 'tabFill' | 'tabStroke'> & {
  art: keyof typeof pieces;
};

const back: HarborPiece[] = [
  { art: 'village', x: 300, y: 312, width: 416, height: 126 },
  { art: 'village', x: 1084, y: 316, width: 420, height: 126, flip: true },
  { art: 'pine', x: 92, y: 404, width: 256, height: 244, footRatio: 0.24 },
  { art: 'pine', x: 1286, y: 406, width: 262, height: 250, flip: true, footRatio: 0.24 },
  { art: 'lighthouse', x: zones.lighthouse.x * w, y: zones.lighthouse.y * h + 210, width: 264, height: 358, footRatio: 0.34 },
  { art: 'boathouse', x: zones.boathouse.x * w, y: zones.boathouse.y * h + 150, width: 350, height: 274, footRatio: 0.38 },
];

const middle: HarborPiece[] = [
  { art: 'waves', x: 256, y: 544, width: 410, height: 122, footRatio: 0.42 },
  { art: 'waves', x: 1126, y: 548, width: 420, height: 124, flip: true, footRatio: 0.42 },
  { art: 'pier', x: zones.pier.x * w, y: zones.pier.y * h + 114, width: 294, height: 224, footRatio: 0.38 },
  { art: 'pine', x: 108, y: 638, width: 290, height: 276, footRatio: 0.24 },
  { art: 'pine', x: 1268, y: 636, width: 292, height: 278, flip: true, footRatio: 0.24 },
];

const front: HarborPiece[] = [
  { art: 'waves', x: 162, y: 766, width: 396, height: 118, footRatio: 0.44 },
  { art: 'waves', x: 1216, y: 766, width: 402, height: 120, flip: true, footRatio: 0.44 },
];

function HarborLamp({ coral = true }: { coral?: boolean }) {
  return (
    <g>
      <circle r="54" fill="url(#harbor-lamp-aura)" />
      <path d="M0 24V36m-3 0h6l2 16H-5Z" fill="#ec8357" stroke="#ffcf88" strokeWidth="1.8" />
      <path d="M-10 -24H10V24H-10Z" fill="#5e3a38" stroke="#f7cf86" strokeWidth="2" />
      <rect
        x="-22"
        y="-22"
        width="44"
        height="44"
        rx="16"
        fill={coral ? 'url(#harbor-coral)' : 'url(#harbor-brass)'}
        stroke="#ffdc98"
        strokeWidth="1.4"
      />
      <path d="M-13 -22H13M-13 22H13" stroke="#ffe7a5" strokeWidth="3" />
    </g>
  );
}

function RopeChain({ right = false }: { right?: boolean }) {
  return (
    <g transform={right ? 'translate(1376 0) scale(-1 1)' : undefined}>
      <g className="sheet-hinge">
        <path d="M-8 -8Q278 128 560 -6" stroke="#c8ab7b" strokeWidth="2.8" fill="none" />
        {each(8).map((i) => {
          const x = 18 + i * 68;
          const y = 268 * (x / 560) * (1 - x / 560) - 8;
          return (
            <g key={i} transform={`translate(${x} ${y})`}>
              <path d="M0 -2V28" stroke="#ead2a4" strokeWidth="1.8" />
              <g transform={`translate(0 35) scale(${i % 3 === 0 ? 0.92 : 0.62})`}>
                <HarborLamp coral={i % 3 !== 1} />
              </g>
            </g>
          );
        })}
      </g>
    </g>
  );
}

function ChanganRabbitEcho({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`} className="harbor-echo-lantern">
      <circle r="48" fill="url(#harbor-echo-glow)" />
      <path d="M-18 26Q0 34 18 26" stroke="#8de2dc" strokeWidth="1.5" fill="none" opacity=".7" />
      <path d="M0 -28V-18" stroke="#ffd88d" strokeWidth="1.8" />
      <rect x="-20" y="-18" width="40" height="40" rx="18" fill="#fff0c6" stroke="#e4a957" strokeWidth="2" />
      <path
        d="M-6 -2C-9 -12 -3 -15 -2 -6C-1 -15 6 -12 3 -2C9 1 11 10 4 14H-6C-13 10 -12 1 -6 -2Z"
        fill="#f6e7cb"
        stroke="#c16c49"
        strokeWidth="1.4"
      />
      <circle cx="-1" cy="2" r="1.4" fill="#8b3328" />
      <path d="M-5 24H5L7 32H-7Z" fill="#e15f49" />
    </g>
  );
}

export function HarborSpread({
  light,
  traveling,
  echoed = false,
}: {
  light: string;
  traveling: boolean;
  echoed?: boolean;
}) {
  const tokenKey = (light in harborTokens ? light : 'beacon') as keyof typeof harborTokens;
  const accent = harborHues[tokenKey];
  return (
    <>
      <defs>
        <clipPath id="harbor-moon-inlay">
          <circle r="126" />
        </clipPath>
        <filter id="harbor-ink-shadow" x="-25%" y="-40%" width="150%" height="180%">
          <feFlood floodColor="#071222" />
          <feComposite in2="SourceAlpha" operator="in" />
          <feGaussianBlur stdDeviation="5" />
        </filter>
        <linearGradient id="harbor-gutter">
          <stop stopColor="#65b8bb" stopOpacity="0" />
          <stop offset=".38" stopColor="#77c7c3" stopOpacity=".14" />
          <stop offset=".495" stopColor="#091628" stopOpacity=".74" />
          <stop offset=".52" stopColor="#0b1a2e" stopOpacity=".62" />
          <stop offset=".75" stopColor="#65b8bb" stopOpacity=".08" />
          <stop offset="1" stopColor="#65b8bb" stopOpacity="0" />
        </linearGradient>
        <path
          id="harbor-page"
          d="M0 28Q320 -16 688 53Q1033 -16 1376 28V708Q994 676 688 739Q308 677 0 708Z"
        />
        <radialGradient id="harbor-page-light" cx=".49" cy=".82" r=".86">
          <stop stopColor={accent} stopOpacity=".46" />
          <stop offset=".45" stopColor="#26546a" stopOpacity=".58" />
          <stop offset="1" stopColor="#0d1b33" stopOpacity=".36" />
        </radialGradient>
        <radialGradient id="harbor-lamp-aura">
          <stop stopColor={accent} stopOpacity=".78" />
          <stop offset=".45" stopColor="#5ec3c0" stopOpacity=".28" />
          <stop offset="1" stopColor="#0d1b33" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="harbor-echo-glow">
          <stop stopColor="#ffe59e" stopOpacity=".85" />
          <stop offset=".48" stopColor="#ff9b75" stopOpacity=".36" />
          <stop offset="1" stopColor="#122742" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="harbor-brass">
          <stop stopColor="#fff7d8" />
          <stop offset=".68" stopColor="#f8cf76" />
          <stop offset="1" stopColor="#c47f3d" />
        </radialGradient>
        <radialGradient id="harbor-coral">
          <stop stopColor="#ffe08b" />
          <stop offset=".55" stopColor="#ee7d58" />
          <stop offset="1" stopColor="#9f332c" />
        </radialGradient>
        <path
          id="harbor-cloud"
          d="M0 0H136Q174 -2 158 -16Q148 -24 132 -18C122 -46 86 -38 82 -21Q56 -30 48 -14H-12Q-30 -8 0 -8H34M-28 8H92"
          fill="none"
          stroke="#9bd2d1"
          strokeWidth="2.6"
          strokeLinecap="round"
          opacity=".68"
        />
      </defs>
      <rect width={w} height={h} fill="#0c192b" />
      {[25, 20, 14, 9, 5].map((y, i) => (
        <use
          key={y}
          y={y}
          href="#harbor-page"
          fill={i % 2 === 0 ? '#5b838c' : '#e6d7b8'}
          stroke="#274051"
          strokeWidth="1.5"
        />
      ))}
      <use href="#harbor-page" fill="#132a42" stroke="#d5b884" strokeWidth="2" />
      <use href="#harbor-page" fill="url(#harbor-page-light)" />
      <path
        d="M0 44Q329 5 688 69Q1047 5 1376 44M0 694Q308 663 688 725Q994 662 1376 694"
        stroke="#8fd0cf"
        opacity=".52"
        strokeWidth="1.5"
        fill="none"
      />
      <path
        d="M0 606Q248 548 492 598T928 602T1376 574M0 626Q248 568 492 618T928 622T1376 594"
        stroke="#7ec9c8"
        strokeWidth="2"
        fill="none"
        opacity=".4"
      />
      <path d="M685 729l-17 39h45l9-39Z" fill="#b84a3d" />
      <rect x="526" width="324" y="53" height="680" fill="url(#harbor-gutter)" />
      <path d="M688 53V738" stroke="#9ad7d5" strokeWidth="1" opacity=".4" />
      <g className="sheet-back">
        {back.map(({ art, ...rest }, i) => (
          <StandeePiece
            key={i}
            href={pieces[art]}
            shadowFilterId="harbor-ink-shadow"
            tabFill="#4d737f"
            tabStroke="#c9e3d9"
            {...rest}
          />
        ))}
        <g transform="translate(688 198)">
          <circle r="236" fill="url(#harbor-lamp-aura)" opacity=".72" />
          <g className="sheet-hinge">
            <circle r="158" stroke={accent} strokeWidth="2" strokeDasharray="3 8" fill="none" />
            <circle r="149" stroke="#a6ddd9" strokeWidth="1" fill="none" opacity=".75" />
            <circle r="128" fill="url(#harbor-brass)" stroke="#f5e2ba" strokeWidth="4" />
            {tokenKey === 'beacon' && !traveling && (
              <image
                href={harborTokens.beacon}
                x="-148"
                y="-144"
                width="296"
                height="296"
                clipPath="url(#harbor-moon-inlay)"
              />
            )}
            {(tokenKey !== 'beacon' || traveling) && (
              <image
                href={harborTokens[traveling ? 'beacon' : tokenKey]}
                x="-106"
                y="-108"
                width="212"
                height="212"
              />
            )}
          </g>
        </g>
        <use href="#harbor-cloud" transform="translate(384 238)" />
        <use href="#harbor-cloud" transform="translate(960 176) scale(-.88 .88)" />
        {echoed && <ChanganRabbitEcho x={zones.echo_spot.x * w} y={zones.echo_spot.y * h} />}
        <RopeChain />
        <RopeChain right />
      </g>
      <g className="sheet-middle">
        {middle.map(({ art, ...rest }, i) => (
          <StandeePiece
            key={i}
            href={pieces[art]}
            shadowFilterId="harbor-ink-shadow"
            tabFill="#4d737f"
            tabStroke="#c9e3d9"
            {...rest}
          />
        ))}
      </g>
    </>
  );
}

export function HarborFringe() {
  return (
    <g className="sheet-front">
      {front.map(({ art, ...rest }, i) => (
        <StandeePiece
          key={i}
          href={pieces[art]}
          shadowFilterId="harbor-ink-shadow"
          tabFill="#4d737f"
          tabStroke="#c9e3d9"
          {...rest}
        />
      ))}
    </g>
  );
}
