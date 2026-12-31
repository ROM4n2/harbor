import { useEffect, useRef } from 'react';
import { ViewportStage } from '@/shared/stage/ViewportStage';
import { Spread, Fringe } from './ChanganSpread';
import rabbit from './paper/courier.webp';
import { Travelers } from './Travelers';
import { hues, places, chapter, type Place, type Light } from './changan';
import { tripTime, type Snapshot } from './journey';

const plate = chapter.plate;
const { width: w, height: h, flat_zones_0deg: zones } = plate;
const duo = zones.travelers;
const paper =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1376" height="768"><rect width="100%" height="100%" fill="#11162e"/></svg>',
  );
const each = (n: number) => Array.from({ length: n }, (_, i) => i);
const leapFrames = [0, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 4, 5, 0, 0];
const colors = { moon: '#f4aa64', fish: '#4ec7c9', flower: '#eb657e' };

function Ink({ light }: { light: Light }) {
  return (
    <defs>
      <radialGradient id="aura">
        <stop stopColor={hues[light]} stopOpacity=".85" />
        <stop offset=".4" stopColor={colors[light]} stopOpacity=".38" />
        <stop offset="1" stopColor={colors[light]} stopOpacity="0" />
      </radialGradient>
      <radialGradient id="amber">
        <stop stopColor="#fffad8" />
        <stop offset=".7" stopColor="#ffd36b" />
        <stop offset="1" stopColor="#ed8240" />
      </radialGradient>
      <radialGradient id="vermilion">
        <stop stopColor="#ffdf72" />
        <stop offset=".57" stopColor="#ff7742" />
        <stop offset="1" stopColor="#bc2239" />
      </radialGradient>
      <filter id="cut" x="-15%" y="-12%" width="130%" height="130%">
        <feMorphology operator="dilate" radius="3" in="SourceAlpha" result="edge" />
        <feFlood floodColor="#ffdf9c" />
        <feComposite in2="edge" operator="in" />
        <feMerge>
          <feMergeNode />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      <filter id="fibres">
        <feTurbulence baseFrequency=".49" numOctaves="3" stitchTiles="stitch" type="fractalNoise" />
      </filter>
      <pattern id="grain" width="165" height="165" patternUnits="userSpaceOnUse">
        <rect width="165" height="165" filter="url(#fibres)" />
      </pattern>
      <path
        id="cloud"
        d="M0 0H140Q181 -1 166 -18Q157 -28 140 -22C129 -54 89 -44 86 -25Q58 -35 52 -16H-14Q-34 -10 0 -9H38M-34 9H98"
        fill="none"
        stroke="#f1b978"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path id="spark" d="M0 -8L2 -2L8 0L2 2L0 8L-2 2L-8 0L-2 -2Z" fill="#ffe7a4" />
    </defs>
  );
}

// Only light and paper dust use a canvas. Fixed logical size matches the stage;
// all positions are functions of the latest UTC sample, never of frame count.
function Stardust({ data, light }: { data: Snapshot; light: Light }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !window.CanvasRenderingContext2D) return;
    const c = canvas.getContext('2d');
    if (!c) return;
    let frame: number;
    const draw = () => {
      const t = (Date.parse(data.serverTime) + performance.now() - data.sampled) / 1000;
      c.clearRect(0, 0, w, h);
      for (let i = 0; i < 50; i++) {
        const x = (i * 281 + 21 * Math.sin(t * 0.7 + i) + w) % w;
        const y = h - ((t * ((i % 4) + 1) * 6 + 177 * i) % h);
        const pulse = Math.sin(t * 1.8 + i) * 0.5 + 0.5;
        c.fillStyle = i % 3 ? '#fff9b6' : hues[light];
        c.globalAlpha = 0.32 + pulse * 0.6;
        c.beginPath();
        c.ellipse(x, y, 1.4 + pulse, i % 4 === 0 ? 6 : 2, t + i, 0, 2 * Math.PI);
        c.fill();
      }
      if (data.stars === 3 || data.phase === 'returned') {
        for (let burst = 0; burst < 2; burst++) {
          const age = (t / 3 + burst * 0.5) % 1;
          c.globalAlpha = (1 - age) ** 2;
          c.lineWidth = 3;
          c.strokeStyle = burst ? hues[light] : '#ffe98c';
          const x = w * (burst ? 0.68 : 0.32);
          for (let j = 0; j < 22; j++) {
            const a = (j * Math.PI) / 11;
            const r = Math.sqrt(age) * (j % 2 ? 133 : 96);
            c.beginPath();
            c.moveTo(x + Math.cos(a) * r * 0.76, 207 + Math.sin(a) * r * 0.76 + age * 52);
            c.lineTo(x + Math.cos(a) * r, 207 + Math.sin(a) * r + age * 52);
            c.stroke();
          }
        }
      }
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [data, light]);
  return (
    <canvas
      className="absolute inset-0 h-full w-full pointer-events-none z-[1]"
      width={w}
      height={h}
      ref={ref}
      aria-hidden
    />
  );
}

function Courier({ data, light, reduced }: { data: Snapshot; light: Light; reduced: boolean }) {
  const ref = useRef<SVGGElement>(null);
  const strip = useRef<SVGImageElement>(null);
  const flight = data.phase === 'traveling';
  const active = flight || data.phase === 'returned';
  const other = data.other || light;
  const altitude = flight
    ? 362 + (Object.keys(colors).indexOf(light) + Object.keys(colors).indexOf(other)) * 11
    : 0;
  useEffect(() => {
    const el = ref.current;
    if (!el || !flight || reduced) return;
    let frame: number;
    const animate = () => {
      const { progress: p } = tripTime(data);
      // A six-pose leap, followed by a short glide. Pick the cel by trip time
      // so even a throttled tab resumes on the right pose, not the next one.
      const elapsed = p * (Date.parse(data.returnsAt!) - Date.parse(data.departedAt!));
      const phase = (elapsed % 1850) / 1850;
      const frameId = leapFrames[Math.floor(phase * leapFrames.length)];
      if (strip.current && strip.current.dataset.pose !== String(frameId)) {
        strip.current.dataset.pose = String(frameId);
        strip.current.setAttribute('x', String(-(frameId % 3) * 276));
        strip.current.setAttribute('y', String(-Math.floor(frameId / 3) * 276));
      }
      const x = 439 + 507 * p;
      const y = 646 - 4 * p * (1 - p) * altitude - 17 * Math.sin(phase * Math.PI) ** 2;
      el.setAttribute('transform', `translate(${x} ${y}) rotate(${(p - 0.5) * 48})`);
      if (p < 1) frame = requestAnimationFrame(animate);
    };
    animate();
    return () => cancelAnimationFrame(frame);
  }, [data, flight, altitude, reduced]);
  return (
    <g>
      {flight && (
        <path
          d={`M439 646Q692.5 ${646 - altitude * 2} 946 646`}
          stroke={hues[light]}
          fill="none"
          strokeDasharray="2 13"
          strokeLinecap="round"
          strokeWidth="3"
        />
      )}
      <g
        key={String(reduced) + data.phase}
        ref={ref}
        transform={
          data.phase === 'returned'
            ? 'translate(946 646)'
            : flight
              ? 'translate(692 250)'
              : 'translate(439 646)'
        }
      >
        <circle r="113" fill="url(#aura)" />
        <svg
          x={active ? -86 : -73}
          y={active ? -117 : -114}
          width={active ? 172 : 146}
          height={active ? 172 : 146}
          viewBox="0 0 276 276"
          overflow="hidden"
        >
          <image ref={strip} href={rabbit} x={flight ? -552 : 0} y={0} width="828" height="552" />
        </svg>
      </g>
    </g>
  );
}

function Foreground({ data, light, reduced }: { data: Snapshot; light: Light; reduced: boolean }) {
  return (
    <>
      <ellipse cx="686" cy="630" rx="413" ry="132" fill="url(#aura)" opacity=".64" />
      <g
        transform={`translate(${(duo.x + duo.w / 2) * w} ${(duo.y + duo.h) * h}) scale(${(duo.h * h) / 365})`}
      >
        <g className="sheet-hinge">
          <Travelers />
        </g>
      </g>
      <g className="sheet-hinge">
        <Courier data={data} light={light} reduced={reduced} />
      </g>
      {each(30).map((i) => (
        <use
          key={i}
          href="#spark"
          transform={`translate(${(i * 157) % w} ${510 + ((i * 83) % 215)}) scale(${i % 3 === 0 ? 1.18 : 0.54})`}
        />
      ))}
      <Fringe />
      <rect
        width={w}
        height={h}
        opacity=".72"
        fill="url(#grain)"
        style={{ mixBlendMode: 'soft-light' }}
      />
    </>
  );
}

export function NightStage({
  data,
  light,
  seek,
  busy,
  folded,
}: {
  data: Snapshot;
  light: Light;
  seek: (spot: Place) => void;
  busy: boolean;
  folded: boolean;
}) {
  const hunting = data.phase === 'traveling' && data.stars < 3;
  return (
    <ViewportStage
      plateSrc={paper}
      plateAlt={chapter.alt}
      mode="contain-width"
      plateWidth={w}
      plateHeight={h}
      backdropColor="#11162e"
      renderStageOverlay={({ reducedMotion }) => (
        <>
          {!folded && !reducedMotion && <Stardust data={data} light={light} />}
          {!folded &&
            hunting &&
            (Object.keys(places) as Place[]).map((id) => (
              <button
                type="button"
                key={id}
                className="lantern-star"
                aria-label={places[id]}
                title={places[id]}
                onClick={() => seek(id)}
                disabled={busy}
                style={{ left: zones[id].x * 100 + '%', top: zones[id].y * 100 + '%' }}
              >
                <svg viewBox="0 0 48 48" aria-hidden>
                  <circle cx="24" cy="24" r="20" fill="#361631" stroke="#ffe294" strokeWidth="2" />
                  <path
                    d="M24 7L28 19L41 24L28 28L24 41L20 28L7 24L20 19Z"
                    fill="#ffce58"
                    stroke="#fffae0"
                    strokeWidth="2"
                  />
                </svg>
              </button>
            ))}
        </>
      )}
      renderSvgOverlay={({ reducedMotion }) => (
        <>
          <Ink light={light} />
          <Spread
            traveling={data.phase === 'traveling'}
            light={data.phase === 'traveling' ? 'moon' : light}
          />
          <Foreground data={data} light={light} reduced={reducedMotion || folded} />
        </>
      )}
    />
  );
}
