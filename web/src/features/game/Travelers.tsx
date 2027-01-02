import { useEffect, useState } from 'react';
import { CHAPTERS } from './registry';
import type { ChapterId } from './types';

/**
 * Loads the private illustrated standee from the authenticated API.
 * Changan preserves the legacy /api/v1/game/assets/travelers endpoint.
 * Falls back to a minimal generic paper-cutout silhouette when the private
 * pack is absent (e.g. local dev without staged media).
 */
export function Travelers({ chapterId = 'changan' }: { chapterId?: ChapterId }) {
  const [fallback, setFallback] = useState(false);
  const url = CHAPTERS[chapterId].travelersUrl;

  useEffect(() => {
    setFallback(false);
  }, [url]);

  if (!fallback) {
    return (
      <image
        href={url}
        x={-160}
        y={-365}
        width={320}
        height={385}
        onError={() => setFallback(true)}
      />
    );
  }

  const coatLeft = chapterId === 'harbor' ? '#3f6d82' : chapterId === 'chongqing' ? '#9e3e52' : '#ae5837';
  const coatRight = chapterId === 'harbor' ? '#2c4152' : chapterId === 'chongqing' ? '#2d3748' : '#383047';
  const baseFill = chapterId === 'harbor' ? '#8caea8' : chapterId === 'chongqing' ? '#c98e7c' : '#d79c65';

  return (
    <g stroke="#472638" strokeLinejoin="round" strokeLinecap="round" strokeWidth="2.4">
      <ellipse cx="0" cy="1" rx="146" ry="12" fill="#110f2d" stroke="none" opacity=".56" />
      <path d="M-137 -2H120L111 8H-120Z" fill={baseFill} />
      <g filter="url(#cut)">
        <g transform="translate(-52 0)">
          <rect x="-36" y="-175" width="72" height="173" rx="22" fill={coatLeft} />
          <circle cx="0" cy="-222" r="36" fill="#ffcf9b" />
        </g>
        <g transform="translate(48 0)">
          <rect x="-38" y="-190" width="76" height="188" rx="24" fill={coatRight} />
          <circle cx="0" cy="-238" r="38" fill="#fbc18d" />
        </g>
      </g>
    </g>
  );
}
