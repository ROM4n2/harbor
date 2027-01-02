export interface AmbianceCtx {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  timeSec: number;
  accentHex: string;
  celebrating: boolean;
  echoed: boolean;
}

function drawRadialBursts(
  ctx: CanvasRenderingContext2D,
  w: number,
  t: number,
  accentHex: string,
  cy: number,
  goldHex: string,
) {
  for (let burst = 0; burst < 2; burst++) {
    const age = (t / 3 + burst * 0.5) % 1;
    ctx.globalAlpha = (1 - age) ** 2;
    ctx.lineWidth = 3;
    ctx.strokeStyle = burst ? accentHex : goldHex;
    const x = w * (burst ? 0.68 : 0.32);
    for (let j = 0; j < 22; j++) {
      const a = (j * Math.PI) / 11;
      const r = Math.sqrt(age) * (j % 2 ? 133 : 96);
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r * 0.76, cy + Math.sin(a) * r * 0.76 + age * 52);
      ctx.lineTo(x + Math.cos(a) * r, cy + Math.sin(a) * r + age * 52);
      ctx.stroke();
    }
  }
}

export function drawChanganAmbiance({
  ctx,
  width: w,
  height: h,
  timeSec: t,
  accentHex,
  celebrating,
  echoed,
}: AmbianceCtx): void {
  ctx.clearRect(0, 0, w, h);
  for (let i = 0; i < 50; i++) {
    const x = (i * 281 + 21 * Math.sin(t * 0.7 + i) + w) % w;
    const y = h - ((t * ((i % 4) + 1) * 6 + 177 * i) % h);
    const pulse = Math.sin(t * 1.8 + i) * 0.5 + 0.5;
    ctx.fillStyle = i % 3 ? '#fff9b6' : accentHex;
    ctx.globalAlpha = 0.32 + pulse * 0.6;
    ctx.beginPath();
    ctx.ellipse(x, y, 1.4 + pulse, i % 4 === 0 ? 6 : 2, t + i, 0, 2 * Math.PI);
    ctx.fill();
  }
  // Chongqing echo easter egg: crimson camellia petals drifting across the moonlit spread.
  if (echoed) {
    for (let i = 0; i < 16; i++) {
      const speed = 18 + (i % 5) * 4;
      const px = ((i * 197 + t * 22 + Math.sin(t * 0.9 + i * 1.7) * 28) % (w + 60)) - 30;
      const py = ((t * speed + i * 97) % (h + 40)) - 20;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(t * 0.8 + i * 1.1);
      ctx.globalAlpha = 0.52 + 0.25 * Math.sin(t * 2 + i);
      ctx.fillStyle = i % 3 === 0 ? '#f06e65' : '#cf383c';
      ctx.beginPath();
      ctx.ellipse(0, 0, 7.5, 4.2, 0.3, 0, 2 * Math.PI);
      ctx.fill();
      ctx.restore();
    }
  }
  if (celebrating) {
    drawRadialBursts(ctx, w, t, accentHex, 207, '#ffe98c');
  }
  ctx.globalAlpha = 1;
}

export function drawHarborAmbiance({
  ctx,
  width: w,
  height: h,
  timeSec: t,
  accentHex,
  celebrating,
  echoed,
}: AmbianceCtx): void {
  ctx.clearRect(0, 0, w, h);

  // Rotating warm brass lighthouse beam sweeping softly from the left headland lantern room.
  const lx = w * 0.195;
  const ly = h * 0.37;
  const sweep = -0.22 + Math.sin(t * 0.55) * 0.26;
  const beamLen = w * 0.78;
  ctx.save();
  ctx.translate(lx, ly);
  ctx.rotate(sweep);
  const beamGrad = ctx.createLinearGradient(0, 0, beamLen, 0);
  beamGrad.addColorStop(0, 'rgba(255, 224, 146, 0.34)');
  beamGrad.addColorStop(0.45, 'rgba(255, 210, 128, 0.11)');
  beamGrad.addColorStop(1, 'rgba(255, 210, 128, 0)');
  ctx.fillStyle = beamGrad;
  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.lineTo(beamLen, -92);
  ctx.lineTo(beamLen, 92);
  ctx.lineTo(0, 10);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Seafoam & gold horizon wave shimmer along lower bay water band.
  for (let i = 0; i < 36; i++) {
    const wx = ((i * 173 + t * (10 + (i % 4) * 4)) % (w + 80)) - 40;
    const wy = h * 0.61 + ((i * 29) % (h * 0.24));
    const shimmer = Math.sin(t * 2.1 + i * 0.9) * 0.5 + 0.5;
    ctx.globalAlpha = 0.18 + shimmer * 0.36;
    ctx.fillStyle = i % 3 === 0 ? '#ffd796' : '#9ee5e2';
    ctx.beginPath();
    ctx.roundRect(wx, wy, 14 + (i % 5) * 7, 2.2, 1.1);
    ctx.fill();
  }

  // Subtle sea-spray specks & harbor stars drifting gently upward.
  for (let i = 0; i < 28; i++) {
    const x = (i * 257 + Math.sin(t * 0.6 + i) * 18 + w) % w;
    const y = h * 0.72 - ((t * (4 + (i % 3) * 3) + i * 71) % (h * 0.72));
    const twinkle = Math.sin(t * 1.9 + i * 1.4) * 0.5 + 0.5;
    ctx.globalAlpha = 0.22 + twinkle * 0.45;
    ctx.fillStyle = i % 2 ? '#e6faf8' : accentHex;
    ctx.beginPath();
    ctx.arc(x, y, 1.2 + twinkle * 1.1, 0, 2 * Math.PI);
    ctx.fill();
  }

  // Changan echo easter egg: warm lantern fireflies around the floating rabbit lantern on the bay.
  if (echoed) {
    const ex = w * 0.66;
    const ey = h * 0.28;
    for (let i = 0; i < 14; i++) {
      const a = t * 0.75 + i * 0.45;
      const rad = 26 + (i % 4) * 18 + Math.sin(t * 1.5 + i) * 7;
      const fx = ex + Math.cos(a) * rad * 1.25;
      const fy = ey + Math.sin(a * 1.3) * rad * 0.65;
      const glow = Math.sin(t * 2.8 + i) * 0.5 + 0.5;
      ctx.globalAlpha = 0.35 + glow * 0.55;
      ctx.fillStyle = i % 2 ? '#ffe092' : '#ff9d7a';
      ctx.beginPath();
      ctx.arc(fx, fy, 1.8 + glow * 1.8, 0, 2 * Math.PI);
      ctx.fill();
    }
  }

  if (celebrating) {
    drawRadialBursts(ctx, w, t, accentHex, 198, '#ffd485');
  }
  ctx.globalAlpha = 1;
}

export function drawChongqingAmbiance({
  ctx,
  width: w,
  height: h,
  timeSec: t,
  accentHex,
  celebrating,
  echoed,
}: AmbianceCtx): void {
  ctx.clearRect(0, 0, w, h);

  // Layered Yangtze river mist ribbons gliding smoothly across the gorge.
  for (let band = 0; band < 4; band++) {
    const by = h * (0.42 + band * 0.088);
    const amp = 10 + band * 3;
    const phase = t * (0.22 + band * 0.08) + band * 1.9;
    const alpha = 0.08 + band * 0.025;
    ctx.fillStyle = band % 2 ? `rgba(218, 224, 238, ${alpha})` : `rgba(244, 232, 210, ${alpha})`;
    ctx.beginPath();
    ctx.moveTo(-20, by + 56);
    for (let x = -20; x <= w + 20; x += 64) {
      const y = by + Math.sin((x / w) * Math.PI * 3 + phase) * amp;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w + 20, by + 56);
    ctx.closePath();
    ctx.fill();
  }

  // Shimmering vermilion & amber stilt-house reflections on the misty Yangtze surface.
  for (let i = 0; i < 24; i++) {
    const rx = w * (0.14 + ((i * 0.031) % 0.74)) + Math.sin(t * 0.8 + i) * 6;
    const ry = h * 0.67 + ((i * 19) % (h * 0.16));
    const pulse = Math.sin(t * 2.0 + i * 1.2) * 0.5 + 0.5;
    ctx.globalAlpha = 0.16 + pulse * 0.28;
    ctx.fillStyle = i % 3 === 0 ? '#ef6d52' : '#ffcf7a';
    ctx.beginPath();
    ctx.roundRect(rx, ry, 18 + (i % 4) * 10, 2.4, 1.2);
    ctx.fill();
  }

  // Rising warm mountain-city lantern sparks drifting into the fog.
  for (let i = 0; i < 36; i++) {
    const sx = (i * 233 + Math.sin(t * 0.75 + i) * 24 + w) % w;
    const sy = h - ((t * (12 + (i % 4) * 6) + i * 113) % h);
    const flicker = Math.sin(t * 2.6 + i * 0.8) * 0.5 + 0.5;
    ctx.globalAlpha = 0.28 + flicker * 0.56;
    ctx.fillStyle = i % 3 === 0 ? accentHex : i % 2 ? '#ffdb8a' : '#ff8668';
    ctx.beginPath();
    ctx.arc(sx, sy, 1.3 + flicker * 1.4, 0, 2 * Math.PI);
    ctx.fill();
  }

  // Harbor echo easter egg: sea-glass glints shimmering around the origami gull echo point.
  if (echoed) {
    const gx = w * 0.36;
    const gy = h * 0.23;
    for (let i = 0; i < 14; i++) {
      const drift = t * 0.65 + i * 0.45;
      const sx = gx + Math.cos(drift) * (24 + (i % 3) * 22);
      const sy = gy + Math.sin(drift * 1.4) * (16 + (i % 4) * 10);
      const glint = Math.sin(t * 3.1 + i) * 0.5 + 0.5;
      ctx.globalAlpha = 0.3 + glint * 0.58;
      ctx.fillStyle = i % 2 ? '#8cf0e4' : '#e0fbf8';
      ctx.beginPath();
      ctx.ellipse(sx, sy, 2.2 + glint * 2, 1.1 + glint, drift, 0, 2 * Math.PI);
      ctx.fill();
    }
  }

  if (celebrating) {
    drawRadialBursts(ctx, w, t, accentHex, 188, '#ffd480');
  }
  ctx.globalAlpha = 1;
}
