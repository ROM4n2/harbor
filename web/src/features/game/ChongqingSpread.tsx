import { geometryManifest } from '@/shared/stage/geometry';
import { StandeePiece, type StandeePieceProps } from './StandeeBase';
import tram from './paper/chongqing/tram.webp';
import camellia from './paper/chongqing/camellia.webp';
import bridge from './paper/chongqing/bridge.webp';
import cableway from './paper/chongqing/cableway.webp';
import stilthouse from './paper/chongqing/stilthouse.webp';
import bridgeArch from './paper/chongqing/bridge_arch.webp';
import hills from './paper/chongqing/hills.webp';
import stairs from './paper/chongqing/stairs.webp';
import camelliaBush from './paper/chongqing/camellia_bush.webp';
import courier from './paper/chongqing/courier.webp';

export const chongqingTokens: Record<'tram' | 'camellia' | 'bridge', string> = {
  tram,
  camellia,
  bridge,
};

export const chongqingCourier: string = courier;

const { width: w, height: h, flat_zones_0deg: zones } = geometryManifest.plates['space-chongqing'];
const cqHues: Record<string, string> = {
  tram: '#ffb96a',
  camellia: '#ff7d78',
  bridge: '#ffd982',
};
const each = (n: number) => Array.from({ length: n }, (_, i) => i);

const pieces = { cableway, stilthouse, bridgeArch, hills, stairs, camelliaBush };
type CqPiece = Omit<StandeePieceProps, 'href' | 'shadowFilterId' | 'tabFill' | 'tabStroke'> & {
  art: keyof typeof pieces;
};

const back: CqPiece[] = [
  { art: 'hills', x: 274, y: 312, width: 416, height: 172 },
  { art: 'hills', x: 1096, y: 316, width: 424, height: 174, flip: true },
  { art: 'cableway', x: zones.cableway.x * w, y: zones.cableway.y * h + 186, width: 326, height: 246, footRatio: 0.36 },
  { art: 'stilthouse', x: zones.stilthouse.x * w, y: zones.stilthouse.y * h + 186, width: 332, height: 286, footRatio: 0.38 },
];

const middle: CqPiece[] = [
  { art: 'hills', x: 1208, y: 530, width: 388, height: 160 },
  { art: 'bridgeArch', x: zones.bridge.x * w, y: zones.bridge.y * h + 96, width: 336, height: 182, footRatio: 0.42 },
  { art: 'stairs', x: 122, y: 632, width: 224, height: 168, footRatio: 0.36 },
  { art: 'stairs', x: 1246, y: 632, width: 228, height: 172, flip: true, footRatio: 0.36 },
  { art: 'camelliaBush', x: 966, y: 576, width: 174, height: 112, flip: true },
];

const front: CqPiece[] = [
  { art: 'camelliaBush', x: 112, y: 766, width: 294, height: 188 },
  { art: 'camelliaBush', x: 302, y: 774, width: 196, height: 125, flip: true },
  { art: 'camelliaBush', x: 1272, y: 766, width: 294, height: 188, flip: true },
  { art: 'camelliaBush', x: 1094, y: 774, width: 188, height: 120 },
];

function CqLamp({ red = true }: { red?: boolean }) {
  return (
    <g>
      <circle r="54" fill="url(#cq-lamp-aura)" />
      <path d="M0 24V36m-3 0h6l2 16H-5Z" fill="#d94e3f" stroke="#ffd282" strokeWidth="1.8" />
      <path d="M-10 -24H10V24H-10Z" fill="#6d2324" stroke="#f7cf86" strokeWidth="2" />
      <rect
        x="-21"
        y="-22"
        width="42"
        height="44"
        rx="16"
        fill={red ? 'url(#cq-vermilion)' : 'url(#cq-amber)'}
        stroke="#ffdb92"
        strokeWidth="1.4"
      />
      <path d="M-13 -22H13M-13 22H13" stroke="#ffe7a5" strokeWidth="3" />
    </g>
  );
}

function CableFestoon({ right = false }: { right?: boolean }) {
  return (
    <g transform={right ? 'translate(1376 0) scale(-1 1)' : undefined}>
      <g className="sheet-hinge">
        <path d="M-8 -10Q276 124 558 -6" stroke="#d9a55d" strokeWidth="2.8" fill="none" />
        {each(7).map((i) => {
          const x = 28 + i * 76;
          const y = 262 * (x / 558) * (1 - x / 558) - 8;
          return (
            <g key={i} transform={`translate(${x} ${y})`}>
              <path d="M0 -2V26" stroke="#f5d599" strokeWidth="1.8" />
              <g transform={`translate(0 33) scale(${i % 2 === 0 ? 0.88 : 0.62})`}>
                <CqLamp red={i % 3 !== 1} />
              </g>
            </g>
          );
        })}
      </g>
    </g>
  );
}

function HarborGullEcho({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`} className="cq-echo-gull">
      <circle r="46" fill="url(#cq-echo-glow)" />
      <path
        d="M-28 6L-4 -8L24 -2L6 10L-12 20L-10 4Z"
        fill="#effaf8"
        stroke="#62c9c2"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M-4 -8L-16 -24L6 -6Z" fill="#d5f2ef" stroke="#5dbcb6" strokeWidth="1.3" />
      <path d="M-12 20L28 -14" stroke="#8de6de" strokeWidth="1" strokeDasharray="3 4" opacity=".65" />
      <circle cx="14" cy="2" r="2.2" fill="#ffd982" />
    </g>
  );
}

export function ChongqingSpread({
  light,
  traveling,
  echoed = false,
}: {
  light: string;
  traveling: boolean;
  echoed?: boolean;
}) {
  const tokenKey = (light in chongqingTokens ? light : 'tram') as keyof typeof chongqingTokens;
  const accent = cqHues[tokenKey];
  return (
    <>
      <defs>
        <clipPath id="cq-moon-inlay">
          <circle r="126" />
        </clipPath>
        <filter id="cq-ink-shadow" x="-25%" y="-40%" width="150%" height="180%">
          <feFlood floodColor="#120c1c" />
          <feComposite in2="SourceAlpha" operator="in" />
          <feGaussianBlur stdDeviation="5" />
        </filter>
        <linearGradient id="cq-gutter">
          <stop stopColor="#d96b50" stopOpacity="0" />
          <stop offset=".38" stopColor="#e58c64" stopOpacity=".14" />
          <stop offset=".495" stopColor="#121124" stopOpacity=".74" />
          <stop offset=".52" stopColor="#161429" stopOpacity=".62" />
          <stop offset=".75" stopColor="#c45646" stopOpacity=".08" />
          <stop offset="1" stopColor="#c45646" stopOpacity="0" />
        </linearGradient>
        <path
          id="cq-page"
          d="M0 28Q320 -16 688 53Q1033 -16 1376 28V708Q994 676 688 739Q308 677 0 708Z"
        />
        <radialGradient id="cq-page-light" cx=".49" cy=".82" r=".86">
          <stop stopColor={accent} stopOpacity=".48" />
          <stop offset=".46" stopColor="#583c52" stopOpacity=".52" />
          <stop offset="1" stopColor="#162138" stopOpacity=".38" />
        </radialGradient>
        <radialGradient id="cq-lamp-aura">
          <stop stopColor={accent} stopOpacity=".78" />
          <stop offset=".45" stopColor="#dc5e45" stopOpacity=".28" />
          <stop offset="1" stopColor="#162138" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="cq-echo-glow">
          <stop stopColor="#9ff4e9" stopOpacity=".82" />
          <stop offset=".48" stopColor="#60bfb9" stopOpacity=".32" />
          <stop offset="1" stopColor="#162138" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="cq-amber">
          <stop stopColor="#fff8dc" />
          <stop offset=".7" stopColor="#ffd16b" />
          <stop offset="1" stopColor="#da763a" />
        </radialGradient>
        <radialGradient id="cq-vermilion">
          <stop stopColor="#ffe17c" />
          <stop offset=".56" stopColor="#e5563e" />
          <stop offset="1" stopColor="#8d1e2b" />
        </radialGradient>
        <path
          id="cq-mist"
          d="M0 0H148Q192 -3 176 -18Q162 -28 142 -20C128 -50 86 -42 82 -22Q54 -34 46 -15H-14Q-34 -8 0 -8H40"
          fill="none"
          stroke="#d9cbb9"
          strokeWidth="2.8"
          strokeLinecap="round"
          opacity=".62"
        />
      </defs>
      <rect width={w} height={h} fill="#161b2f" />
      {[25, 20, 14, 9, 5].map((y, i) => (
        <use
          key={y}
          y={y}
          href="#cq-page"
          fill={i % 2 === 0 ? '#8c4b41' : '#e8cf9d'}
          stroke="#4d2d30"
          strokeWidth="1.5"
        />
      ))}
      <use href="#cq-page" fill="#1e2a45" stroke="#e4bc78" strokeWidth="2" />
      <use href="#cq-page" fill="url(#cq-page-light)" />
      <path
        d="M0 44Q329 5 688 69Q1047 5 1376 44M0 694Q308 663 688 725Q994 662 1376 694"
        stroke="#e6b877"
        opacity=".56"
        strokeWidth="1.5"
        fill="none"
      />
      <path
        d="M0 612Q248 548 492 598T928 602T1376 574M0 630Q248 566 492 616T928 620T1376 592"
        stroke="#e29a6b"
        strokeWidth="2"
        fill="none"
        opacity=".38"
      />
      <path d="M685 729l-17 39h45l9-39Z" fill="#9c2427" />
      <rect x="526" width="324" y="53" height="680" fill="url(#cq-gutter)" />
      <path d="M688 53V738" stroke="#f0c88a" strokeWidth="1" opacity=".4" />
      <g className="sheet-back">
        {back.map(({ art, ...rest }, i) => (
          <StandeePiece
            key={i}
            href={pieces[art]}
            shadowFilterId="cq-ink-shadow"
            tabFill="#7a4c45"
            tabStroke="#efc582"
            {...rest}
          />
        ))}
        <g transform="translate(688 198)">
          <circle r="236" fill="url(#cq-lamp-aura)" opacity=".72" />
          <g className="sheet-hinge">
            <circle r="158" stroke={accent} strokeWidth="2" strokeDasharray="3 8" fill="none" />
            <circle r="149" stroke="#f2ca82" strokeWidth="1" fill="none" opacity=".78" />
            <circle r="128" fill="url(#cq-amber)" stroke="#ffe5a9" strokeWidth="4" />
            {tokenKey === 'tram' && !traveling && (
              <image
                href={chongqingTokens.tram}
                x="-148"
                y="-144"
                width="296"
                height="296"
                clipPath="url(#cq-moon-inlay)"
              />
            )}
            {(tokenKey !== 'tram' || traveling) && (
              <image
                href={chongqingTokens[traveling ? 'tram' : tokenKey]}
                x="-106"
                y="-108"
                width="212"
                height="212"
              />
            )}
          </g>
        </g>
        <use href="#cq-mist" transform="translate(382 232)" />
        <use href="#cq-mist" transform="translate(960 166) scale(-.9 .9)" />
        {echoed && <HarborGullEcho x={zones.echo_spot.x * w} y={zones.echo_spot.y * h} />}
        <CableFestoon />
        <CableFestoon right />
      </g>
      <g className="sheet-middle">
        {middle.map(({ art, ...rest }, i) => (
          <StandeePiece
            key={i}
            href={pieces[art]}
            shadowFilterId="cq-ink-shadow"
            tabFill="#7a4c45"
            tabStroke="#efc582"
            {...rest}
          />
        ))}
      </g>
    </>
  );
}

export function ChongqingFringe() {
  return (
    <g className="sheet-front">
      {front.map(({ art, ...rest }, i) => (
        <StandeePiece
          key={i}
          href={pieces[art]}
          shadowFilterId="cq-ink-shadow"
          tabFill="#7a4c45"
          tabStroke="#efc582"
          {...rest}
        />
      ))}
    </g>
  );
}
