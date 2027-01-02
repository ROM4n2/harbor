export type StandeePieceProps = {
  href: string;
  x: number;
  y: number;
  width: number;
  height: number;
  flip?: boolean;
  footRatio?: number;
  shadowFilterId?: string;
  tabFill?: string;
  tabStroke?: string;
};

// Shared pop-up standee hinge: feet pin to plate coordinates while the cast
// shadow projects onto the spread page behind the piece.
export function StandeePiece({
  href,
  x,
  y,
  width,
  height,
  flip = false,
  footRatio = 0.37,
  shadowFilterId = 'ink-shadow',
  tabFill = '#9a715a',
  tabStroke = '#ffd184',
}: StandeePieceProps) {
  const shape = (
    <image
      href={href}
      x={-width / 2}
      y={-height}
      width={width}
      height={height}
      preserveAspectRatio="none"
    />
  );
  const foot = width * footRatio;
  return (
    <g transform={`translate(${x} ${y})`}>
      <g
        className="sheet-cast"
        transform="matrix(1 0 -.38 .29 0 0)"
        opacity=".52"
        filter={`url(#${shadowFilterId})`}
      >
        <g transform={flip ? 'scale(-1 1)' : undefined}>{shape}</g>
      </g>
      <ellipse cy="1" rx={foot * 1.28} ry={6} fill="#0e1326" opacity=".62" />
      <path
        d={`M${-foot} -4H${foot}l-10 10H${-foot - 12}Z`}
        fill={tabFill}
        stroke={tabStroke}
        strokeWidth="1"
      />
      <g transform={flip ? 'scale(-1 1)' : undefined}>
        <g className="sheet-hinge">{shape}</g>
      </g>
    </g>
  );
}
