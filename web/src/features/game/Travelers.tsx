import { useState } from 'react';
import { travelersAssetUrl } from './changan';

/**
 * Loads the private illustrated standee from the authenticated API.
 * Falls back to a minimal generic paper-cutout silhouette when the private
 * pack is absent (e.g. local dev without staged media).
 */
export function Travelers() {
  const [fallback, setFallback] = useState(false);

  if (!fallback) {
    return (
      <image
        href={travelersAssetUrl}
        x={-160}
        y={-365}
        width={320}
        height={385}
        onError={() => setFallback(true)}
      />
    );
  }

  return (
    <g stroke="#472638" strokeLinejoin="round" strokeLinecap="round" strokeWidth="2.4">
      <ellipse cx="0" cy="1" rx="146" ry="12" fill="#110f2d" stroke="none" opacity=".56" />
      <path d="M-137 -2H120L111 8H-120Z" fill="#d79c65" />
      <g filter="url(#cut)">
        <g transform="translate(-52 0)">
          <rect x="-36" y="-175" width="72" height="173" rx="22" fill="#ae5837" />
          <circle cx="0" cy="-222" r="36" fill="#ffcf9b" />
        </g>
        <g transform="translate(48 0)">
          <rect x="-38" y="-190" width="76" height="188" rx="24" fill="#383047" />
          <circle cx="0" cy="-238" r="38" fill="#fbc18d" />
        </g>
      </g>
    </g>
  );
}
