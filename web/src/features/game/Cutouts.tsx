import { useEffect, useState } from 'react';
import type { ChapterId } from './types';
import moon from './paper/moon.webp';
import fish from './paper/fish.webp';
import flower from './paper/flower.webp';
import hall from './paper/hall.webp';
import tower from './paper/tower.webp';
import tree from './paper/tree.webp';
import peony from './paper/peony.webp';
import city from './paper/city.webp';
import cat from './paper/cat.webp';

export const lamps = { moon, fish, flower };

function FallbackEmblem({ light, chapter }: { light: string; chapter: ChapterId }) {
  const palette: Record<string, string> = {
    moon: '#ffdd90',
    fish: '#74ded7',
    flower: '#ffa3ac',
    beacon: '#ffe099',
    shell: '#9be7dc',
    sail: '#ffc1a3',
    tram: '#ffd18a',
    camellia: '#ff8ea0',
    bridge: '#8be0df',
  };
  const fill = palette[light] ?? '#ffe0a3';
  const stroke = chapter === 'harbor' ? '#1c4257' : chapter === 'chongqing' ? '#562233' : '#6c3b28';
  return (
    <svg className="lantern-emblem" viewBox="0 0 64 64" width={64} height={64} aria-hidden>
      <circle cx="32" cy="32" r="24" fill={fill} stroke={stroke} strokeWidth="2.5" />
      <circle cx="32" cy="32" r="16" fill="none" stroke={stroke} strokeWidth="1.2" opacity=".55" />
      <path d="M32 14L35 28L49 32L35 36L32 50L29 36L15 32L29 28Z" fill="#fffaf0" opacity=".88" />
    </svg>
  );
}

export function Emblem({
  light,
  chapter = 'changan',
  srcMap,
}: {
  light: string;
  chapter?: ChapterId;
  srcMap?: Readonly<Record<string, string>>;
}) {
  const src = srcMap?.[light] ?? (chapter === 'changan' ? lamps[light as keyof typeof lamps] : undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return <FallbackEmblem light={light} chapter={chapter} />;
  }

  return (
    <img
      className="lantern-emblem"
      alt=""
      src={src}
      width={64}
      height={64}
      onError={() => setFailed(true)}
    />
  );
}

const pieces = { hall, tower, tree, peony, city, cat };
export type PopUp = {
  art: keyof typeof pieces;
  x: number;
  y: number;
  width: number;
  height: number;
  flip?: boolean;
};

// Feet are pinned to plate coordinates. The face and cast shadow share the same
// die-cut alpha, but the shadow is projected onto the page, never onto the sky.
export function Standee({ art, x, y, width, height, flip }: PopUp) {
  const shape = (
    <image
      href={pieces[art]}
      x={-width / 2}
      y={-height}
      width={width}
      height={height}
      preserveAspectRatio="none"
    />
  );
  const foot = width * (art === 'tree' ? 0.17 : 0.37);
  return (
    <g transform={`translate(${x} ${y})`}>
      <g
        className="sheet-cast"
        transform="matrix(1 0 -.38 .29 0 0)"
        opacity=".54"
        filter="url(#ink-shadow)"
      >
        <g transform={flip ? 'scale(-1 1)' : undefined}>{shape}</g>
      </g>
      <ellipse cy="1" rx={foot * 1.28} ry={6} fill="#110e27" opacity=".65" />
      <path
        d={`M${-foot} -4H${foot}l-10 10H${-foot - 12}Z`}
        fill="#9a715a"
        stroke="#ffd184"
        strokeWidth="1"
      />
      <g transform={flip ? 'scale(-1 1)' : undefined}>
        <g className="sheet-hinge">{shape}</g>
      </g>
    </g>
  );
}

export function Lamp({ red = true }: { red?: boolean }) {
  return (
    <g>
      <circle r="77" fill="url(#aura)" />
      <path d="M0 29V41m-4 0h8l2 22H-6Z" fill="#ed7140" stroke="#ffaf53" strokeWidth="2.5" />
      <path d="M-12 -32H12V32H-12Z" fill="#8d342f" stroke="#ffca62" strokeWidth="3" />
      <rect
        x="-27"
        y="-27"
        width="54"
        height="54"
        rx="21"
        fill={red ? 'url(#vermilion)' : 'url(#amber)'}
        stroke="#ffbf61"
        strokeWidth="1.6"
      />
      <path
        d="M-9 -27Q-26 0 -9 27M9 -27Q26 0 9 27M0 -27V27"
        stroke="#a53321"
        strokeWidth="1.6"
        opacity=".6"
        fill="none"
      />
      <path d="M-16 -27H16M-16 27H16" stroke="#ffdd81" strokeWidth="4" />
    </g>
  );
}
