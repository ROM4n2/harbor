interface ConsoleTopologySvgProps {
  bayIndex: 0 | 1 | 2;
  active: boolean;
}

export function ConsoleTopologySvg({ bayIndex, active }: ConsoleTopologySvgProps) {
  const strokeMain = active ? '#FFFFFF' : '#8EA6DD';
  const strokeDim = active ? 'rgba(255,255,255,0.45)' : 'rgba(142,166,221,0.38)';
  const nodeFill = active ? '#FFFFFF' : '#5882E0';

  if (bayIndex === 0) {
    // P01: Radial 443 SNI edge-split topology matching cv-desktop-ref left bay
    return (
      <svg aria-hidden="true" viewBox="0 0 240 120" className="h-full w-full">
        <g stroke={strokeDim} strokeWidth="0.9" fill="none">
          <circle cx="120" cy="60" r="44" strokeDasharray="3 3" />
          <circle cx="120" cy="60" r="24" />
        </g>
        <g stroke={strokeMain} strokeWidth="1.2">
          {[
            [120, 16],
            [168, 28],
            [184, 60],
            [166, 94],
            [120, 104],
            [74, 94],
            [56, 60],
            [72, 28],
          ].map(([x, y], idx) => (
            <g key={idx}>
              <line x1="120" y1="60" x2={x} y2={y} opacity="0.75" />
              <circle cx={x} cy={y} r="3.5" fill={nodeFill} stroke={strokeMain} />
            </g>
          ))}
        </g>
        <rect
          x="104"
          y="48"
          width="32"
          height="24"
          fill={active ? '#0B1E4D' : '#08183F'}
          stroke={strokeMain}
          strokeWidth="1.4"
        />
        <text
          x="120"
          y="63"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="8.5"
          fontFamily="monospace"
          fontWeight="600"
        >
          443 SNI
        </text>
      </svg>
    );
  }

  if (bayIndex === 1) {
    // P02: Layered multi-stage Agent ledger & gate flow matching cv-desktop-ref center bay
    return (
      <svg aria-hidden="true" viewBox="0 0 240 120" className="h-full w-full">
        <g stroke={strokeMain} strokeWidth="1.15" fill="none">
          <line x1="120" y1="24" x2="120" y2="96" />
          <line x1="56" y1="60" x2="184" y2="60" />
          <line x1="56" y1="60" x2="56" y2="92" />
          <line x1="184" y1="60" x2="184" y2="92" />
        </g>
        {[
          { x: 96, y: 12, w: 48, h: 18, label: 'PLAN' },
          { x: 34, y: 51, w: 44, h: 18, label: 'TDD' },
          { x: 98, y: 51, w: 44, h: 18, label: 'LEDGER' },
          { x: 162, y: 51, w: 44, h: 18, label: 'GATE' },
          { x: 34, y: 90, w: 44, h: 18, label: 'WT-A' },
          { x: 98, y: 90, w: 44, h: 18, label: 'EVAL' },
          { x: 162, y: 90, w: 44, h: 18, label: 'WT-B' },
        ].map((box) => (
          <g key={box.label}>
            <rect
              x={box.x}
              y={box.y}
              width={box.w}
              height={box.h}
              fill={active ? 'rgba(11,30,77,0.88)' : 'rgba(10,28,74,0.85)'}
              stroke={strokeMain}
              strokeWidth="1.15"
            />
            <text
              x={box.x + box.w / 2}
              y={box.y + 12}
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="7.5"
              fontFamily="monospace"
            >
              {box.label}
            </text>
          </g>
        ))}
      </svg>
    );
  }

  // P03: Mesh anomaly telemetry & sliding-window rate-limit graph matching cv-desktop-ref right bay
  const nodes: Array<[number, number]> = [
    [60, 26],
    [120, 16],
    [180, 28],
    [42, 62],
    [98, 56],
    [148, 62],
    [198, 64],
    [72, 98],
    [134, 102],
    [176, 94],
  ];
  const edges: Array<[number, number]> = [
    [0, 1],
    [1, 2],
    [0, 3],
    [0, 4],
    [1, 4],
    [1, 5],
    [2, 5],
    [2, 6],
    [3, 4],
    [4, 5],
    [5, 6],
    [3, 7],
    [4, 7],
    [4, 8],
    [5, 8],
    [5, 9],
    [6, 9],
    [7, 8],
    [8, 9],
  ];

  return (
    <svg aria-hidden="true" viewBox="0 0 240 120" className="h-full w-full">
      <g stroke={strokeDim} strokeWidth="0.9">
        {edges.map(([a, b], idx) => (
          <line
            key={idx}
            x1={nodes[a][0]}
            y1={nodes[a][1]}
            x2={nodes[b][0]}
            y2={nodes[b][1]}
          />
        ))}
      </g>
      <g>
        {nodes.map(([x, y], idx) => (
          <circle
            key={idx}
            cx={x}
            cy={y}
            r={idx === 4 || idx === 5 ? 4 : 2.8}
            fill={nodeFill}
            stroke={strokeMain}
            strokeWidth="1"
          />
        ))}
      </g>
    </svg>
  );
}
