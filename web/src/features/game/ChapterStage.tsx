import { useEffect, useRef } from 'react';
import { Check, Lock, Radio, Sparkles } from 'lucide-react';
import { ViewportStage } from '@/shared/stage/ViewportStage';
import {
  drawChanganAmbiance,
  drawChongqingAmbiance,
  drawHarborAmbiance,
  type AmbianceCtx,
} from './ambiance';
import { Fringe as ChanganFringe, Spread as ChanganSpread } from './ChanganSpread';
import { ChongqingFringe, ChongqingSpread, chongqingCourier } from './ChongqingSpread';
import { HarborFringe, HarborSpread, harborCourier } from './HarborSpread';
import { tripTime } from './journey';
import { CHAPTERS, ECHOES, getPlateGeometry, getZonePoint, getZoneRect } from './registry';
import { Travelers } from './Travelers';
import type { ChapterId, Snapshot } from './types';
import rabbitCourier from './paper/courier.webp';

const each = (n: number) => Array.from({ length: n }, (_, i) => i);
const LEAP_FRAMES = [0, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 4, 5, 0, 0];
const GLIDE_FRAMES = [0, 1, 2, 3, 4, 5];
const CABLE_FRAMES = [0, 1, 2, 3, 4, 5, 4, 3, 2, 1];

const COURIER_SHEETS: Readonly<Record<ChapterId, string>> = {
  changan: rabbitCourier,
  harbor: harborCourier,
  chongqing: chongqingCourier,
};

const AMBIANCE_DRAWERS: Readonly<Record<ChapterId, (ctx: AmbianceCtx) => void>> = {
  changan: drawChanganAmbiance,
  harbor: drawHarborAmbiance,
  chongqing: drawChongqingAmbiance,
};

function makePaperBackdrop(fill: string, width: number, height: number): string {
  return (
    'data:image/svg+xml,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${fill}"/></svg>`,
    )
  );
}

function Ink({ chapterId, light }: { chapterId: ChapterId; light: string }) {
  const cfg = CHAPTERS[chapterId];
  const hue = cfg.tokenHues[light] ?? cfg.theme.auraWarm;
  const glow = cfg.tokenGlows[light] ?? cfg.theme.auraAmber;

  return (
    <defs>
      <radialGradient id="aura">
        <stop stopColor={hue} stopOpacity=".85" />
        <stop offset=".4" stopColor={glow} stopOpacity=".38" />
        <stop offset="1" stopColor={glow} stopOpacity="0" />
      </radialGradient>
      <radialGradient id="amber">
        <stop stopColor="#fffad8" />
        <stop offset=".7" stopColor={cfg.theme.auraAmber} />
        <stop offset="1" stopColor={cfg.theme.auraVermilion} />
      </radialGradient>
      <radialGradient id="vermilion">
        <stop stopColor="#ffdf72" />
        <stop offset=".57" stopColor={cfg.theme.auraVermilion} />
        <stop offset="1" stopColor="#8b2032" />
      </radialGradient>
      <filter id="cut" x="-15%" y="-12%" width="130%" height="130%">
        <feMorphology operator="dilate" radius="3" in="SourceAlpha" result="edge" />
        <feFlood floodColor={cfg.theme.cutStroke} />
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

// Canvas 2D ambiance driven purely by latest UTC sample time, never frame count.
function AmbianceLayer({
  data,
  light,
  width,
  height,
  echoed,
}: {
  data: Snapshot;
  light: string;
  width: number;
  height: number;
  echoed: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !window.CanvasRenderingContext2D) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cfg = CHAPTERS[data.chapter];
    const accentHex = cfg.tokenHues[light] ?? cfg.theme.auraWarm;
    const drawScene = AMBIANCE_DRAWERS[data.chapter];
    const celebrating = data.stars === 3 || data.phase === 'returned';

    let frame = 0;
    const draw = () => {
      const timeSec = (Date.parse(data.serverTime) + performance.now() - data.sampled) / 1000;
      drawScene({ ctx, width, height, timeSec, accentHex, celebrating, echoed });
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [data, light, width, height, echoed]);

  return (
    <canvas
      className="absolute inset-0 h-full w-full pointer-events-none z-[1]"
      width={width}
      height={height}
      ref={ref}
      aria-hidden
    />
  );
}

function Courier({
  data,
  light,
  reduced,
}: {
  data: Snapshot;
  light: string;
  reduced: boolean;
}) {
  const ref = useRef<SVGGElement>(null);
  const strip = useRef<SVGImageElement>(null);
  const cfg = CHAPTERS[data.chapter];
  const hue = cfg.tokenHues[light] ?? cfg.theme.auraWarm;
  const flight = data.phase === 'traveling';
  const active = flight || data.phase === 'returned';
  const other = data.other || light;
  const idxA = Math.max(0, cfg.tokenOrder.indexOf(light));
  const idxB = Math.max(0, cfg.tokenOrder.indexOf(other));
  const altitude = flight ? 362 + (idxA + idxB) * 11 : 0;

  useEffect(() => {
    const el = ref.current;
    if (!el || !flight || reduced) return;
    let frame = 0;
    const animate = () => {
      const { progress: p } = tripTime(data);
      const totalMs = Math.max(1, Date.parse(data.returnsAt!) - Date.parse(data.departedAt!));
      const elapsed = p * totalMs;
      let x = 439 + 507 * p;
      let y = 646;
      let angle = 0;
      let frameId = 0;

      if (cfg.courierMotion === 'glide') {
        const phase = (elapsed % 1600) / 1600;
        frameId = GLIDE_FRAMES[Math.floor(phase * GLIDE_FRAMES.length)];
        x = 240 + 896 * p;
        y = 330 - Math.sin(p * Math.PI) * 110 + Math.sin(phase * Math.PI * 2) * 14;
        angle = Math.cos(p * Math.PI) * -10 + Math.sin(phase * Math.PI * 2) * 4;
      } else if (cfg.courierMotion === 'cable') {
        const phase = (elapsed % 2400) / 2400;
        frameId = CABLE_FRAMES[Math.floor(phase * CABLE_FRAMES.length)];
        x = 250 + 876 * p;
        y = 266 + 86 * p + Math.sin(p * Math.PI) * 48;
        angle = Math.sin(phase * Math.PI * 2) * 3.5;
      } else {
        const phase = (elapsed % 1850) / 1850;
        frameId = LEAP_FRAMES[Math.floor(phase * LEAP_FRAMES.length)];
        x = 439 + 507 * p;
        y = 646 - 4 * p * (1 - p) * altitude - 17 * Math.sin(phase * Math.PI) ** 2;
        angle = (p - 0.5) * 48;
      }

      if (strip.current && strip.current.dataset.pose !== String(frameId)) {
        strip.current.dataset.pose = String(frameId);
        strip.current.setAttribute('x', String(-(frameId % 3) * 276));
        strip.current.setAttribute('y', String(-Math.floor(frameId / 3) * 276));
      }
      el.setAttribute('transform', `translate(${x} ${y}) rotate(${angle})`);
      if (p < 1) frame = requestAnimationFrame(animate);
    };
    animate();
    return () => cancelAnimationFrame(frame);
  }, [data, flight, altitude, reduced, cfg.courierMotion]);

  const routePath =
    cfg.courierMotion === 'glide'
      ? 'M240 330Q688 120 1136 330'
      : cfg.courierMotion === 'cable'
        ? 'M250 266Q688 380 1126 352'
        : `M439 646Q692.5 ${646 - altitude * 2} 946 646`;

  const restingTransform =
    cfg.courierMotion === 'glide'
      ? data.phase === 'returned'
        ? 'translate(1060 330)'
        : flight
          ? 'translate(688 235)'
          : 'translate(320 340)'
      : cfg.courierMotion === 'cable'
        ? data.phase === 'returned'
          ? 'translate(1070 350)'
          : flight
            ? 'translate(688 338)'
            : 'translate(290 278)'
        : data.phase === 'returned'
          ? 'translate(946 646)'
          : flight
            ? 'translate(692 250)'
            : 'translate(439 646)';

  return (
    <g>
      {flight && (
        <path
          d={routePath}
          stroke={cfg.courierMotion === 'cable' ? '#f6d29c' : hue}
          fill="none"
          strokeDasharray={cfg.courierMotion === 'cable' ? '6 5' : '2 13'}
          strokeLinecap="round"
          strokeWidth={cfg.courierMotion === 'cable' ? '2.4' : '3'}
        />
      )}
      <g key={`${data.chapter}-${String(reduced)}-${data.phase}`} ref={ref} transform={restingTransform}>
        <circle r="113" fill="url(#aura)" />
        <svg
          x={active ? -86 : -73}
          y={active ? -117 : -114}
          width={active ? 172 : 146}
          height={active ? 172 : 146}
          viewBox="0 0 276 276"
          overflow="hidden"
        >
          <image
            ref={strip}
            href={COURIER_SHEETS[data.chapter]}
            x={flight ? -552 : 0}
            y={0}
            width="828"
            height="552"
          />
        </svg>
      </g>
    </g>
  );
}

function Foreground({
  data,
  light,
  reduced,
}: {
  data: Snapshot;
  light: string;
  reduced: boolean;
}) {
  const plate = getPlateGeometry(data.chapter);
  const { width: w, height: h } = plate;
  const duo = getZoneRect(data.chapter, 'travelers', { x: 0.4, y: 0.42, w: 0.2, h: 0.46 });

  return (
    <>
      <ellipse cx="686" cy="630" rx="413" ry="132" fill="url(#aura)" opacity=".64" />
      <g
        transform={`translate(${(duo.x + duo.w / 2) * w} ${(duo.y + duo.h) * h}) scale(${(duo.h * h) / 365})`}
      >
        <g className="sheet-hinge">
          <Travelers chapterId={data.chapter} />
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
      {data.chapter === 'harbor' ? (
        <HarborFringe />
      ) : data.chapter === 'chongqing' ? (
        <ChongqingFringe />
      ) : (
        <ChanganFringe />
      )}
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

export function ChapterStage({
  data,
  light,
  seek,
  collectKeepsake,
  resonate,
  busy,
  folded,
  echoed,
  pendingEcho,
}: {
  data: Snapshot;
  light: string;
  seek: (spot: string) => void;
  collectKeepsake: (keepsakeId: string, locked: boolean, hintText: string) => void;
  resonate: () => void;
  busy: boolean;
  folded: boolean;
  echoed: boolean;
  pendingEcho: boolean;
}) {
  const cfg = CHAPTERS[data.chapter];
  const plate = getPlateGeometry(data.chapter);
  const { width: w, height: h } = plate;
  const hunting = data.phase === 'traveling' && data.stars < 3;
  const hasChapterPostcard = data.albums[data.chapter].length > 0;
  const echoPoint = getZonePoint(data.chapter, 'echo_spot', { x: 0.5, y: 0.24 });
  const incomingSpec = ECHOES[cfg.incomingEcho];

  return (
    <ViewportStage
      plateSrc={makePaperBackdrop(cfg.theme.backdrop, w, h)}
      plateAlt={cfg.alt}
      mode="contain-width"
      plateWidth={w}
      plateHeight={h}
      backdropColor={cfg.theme.backdrop}
      renderStageOverlay={({ reducedMotion }) => (
        <>
          {!folded && !reducedMotion && (
            <AmbianceLayer data={data} light={light} width={w} height={h} echoed={echoed} />
          )}

          {!folded &&
            hunting &&
            cfg.placeOrder.map((id) => {
              const point = getZonePoint(data.chapter, id, { x: 0.5, y: 0.5 });
              return (
                <button
                  type="button"
                  key={id}
                  className="lantern-star"
                  aria-label={cfg.places[id]}
                  title={cfg.places[id]}
                  onClick={() => seek(id)}
                  disabled={busy}
                  style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
                >
                  <svg viewBox="0 0 48 48" aria-hidden>
                    <circle cx="24" cy="24" r="20" fill="#361631" stroke="#ffe294" strokeWidth="2" />
                    <path
                      d="M24 7L28 19L41 24L28 28L24 41L20 28L7 24L20 19Z"
                      fill={cfg.theme.starFill}
                      stroke={cfg.theme.starStroke}
                      strokeWidth="2"
                    />
                  </svg>
                </button>
              );
            })}

          {!folded &&
            cfg.keepsakes.map((spec, idx) => {
              const found = data.keepsakes.some(
                (k) => k.chapter === data.chapter && k.id === spec.id,
              );
              const locked = !found && spec.requiresPostcard && !hasChapterPostcard;
              const point = getZonePoint(data.chapter, spec.id, {
                x: 0.2 + idx * 0.3,
                y: 0.72,
              });
              return (
                <button
                  type="button"
                  key={spec.id}
                  className="lantern-keepsake"
                  data-state={found ? 'found' : locked ? 'locked' : 'available'}
                  aria-label={`${spec.name}${found ? '（已收集）' : locked ? '（未解锁）' : '（可拾取）'}`}
                  title={found ? spec.description : spec.hint}
                  disabled={busy || found}
                  onClick={() => collectKeepsake(spec.id, locked, spec.hint)}
                  style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
                >
                  {found ? (
                    <Check size={13} aria-hidden />
                  ) : locked ? (
                    <Lock size={13} aria-hidden />
                  ) : (
                    <Sparkles size={13} aria-hidden />
                  )}
                  <span>{spec.name}</span>
                </button>
              );
            })}

          {!folded && pendingEcho && (
            <button
              type="button"
              className="lantern-echo-beacon"
              aria-label={incomingSpec.beaconLabel}
              title={incomingSpec.message}
              disabled={busy}
              onClick={resonate}
              style={{ left: `${echoPoint.x * 100}%`, top: `${echoPoint.y * 100}%` }}
            >
              <Radio size={15} aria-hidden />
              <span>{incomingSpec.beaconLabel}</span>
            </button>
          )}
        </>
      )}
      renderSvgOverlay={({ reducedMotion }) => (
        <>
          <Ink chapterId={data.chapter} light={light} />
          {data.chapter === 'harbor' ? (
            <HarborSpread
              traveling={data.phase === 'traveling'}
              light={data.phase === 'traveling' ? 'beacon' : light}
              echoed={echoed}
            />
          ) : data.chapter === 'chongqing' ? (
            <ChongqingSpread
              traveling={data.phase === 'traveling'}
              light={data.phase === 'traveling' ? 'tram' : light}
              echoed={echoed}
            />
          ) : (
            <ChanganSpread
              traveling={data.phase === 'traveling'}
              light={data.phase === 'traveling' ? 'moon' : light}
              echoed={echoed}
            />
          )}
          <Foreground data={data} light={light} reduced={reducedMotion || folded} />
        </>
      )}
    />
  );
}
