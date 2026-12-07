/**
 * KartonStudio - Packaging Dieline Geometry & Prepress Engine
 * All internal coordinates are in millimeters (mm), origin near top-left of panels.
 * Y-axis points downward (SVG screen space); exporters convert as needed.
 */

export const MM_PER_INCH = 25.4;
export const PT_PER_MM = 72 / MM_PER_INCH;
export const DPI_PRINT = 300;

export const PAPER_SHEETS = [
  { id: 'fit', label: 'Dopasowany do wykrojnika', width: 0, height: 0 },
  { id: 'A4', label: 'A4 (210 × 297 mm)', width: 210, height: 297 },
  { id: 'A3', label: 'A3 (297 × 420 mm)', width: 297, height: 420 },
  { id: 'SRA3', label: 'SRA3 (320 × 450 mm)', width: 320, height: 450 },
  { id: 'B3', label: 'B3 (353 × 500 mm)', width: 353, height: 500 },
  { id: 'B2', label: 'B2 (500 × 707 mm)', width: 500, height: 707 },
];

export const BOX_PRESETS = [
  {
    id: 'pharma',
    name: 'Pudełko na leki / suplementy',
    width: 55,
    depth: 30,
    height: 105,
    glueWidth: 13,
    tuckLength: 16,
    tuckBevel: 5,
    dustLength: 20,
    closureStyle: 'reverse',
  },
  {
    id: 'cosmetic',
    name: 'Kosmetyk / flakon perfum',
    width: 52,
    depth: 52,
    height: 130,
    glueWidth: 15,
    tuckLength: 20,
    tuckBevel: 6,
    dustLength: 32,
    closureStyle: 'reverse',
  },
  {
    id: 'mug',
    name: 'Pudełko na kubek / świecę',
    width: 90,
    depth: 90,
    height: 105,
    glueWidth: 18,
    tuckLength: 24,
    tuckBevel: 7,
    dustLength: 52,
    closureStyle: 'straight',
  },
  {
    id: 'flat',
    name: 'Płaskie opakowanie (akcesoria)',
    width: 110,
    depth: 26,
    height: 155,
    glueWidth: 15,
    tuckLength: 16,
    tuckBevel: 5,
    dustLength: 18,
    closureStyle: 'reverse',
  },
  {
    id: 'mini',
    name: 'Małe etui / karty',
    width: 64,
    depth: 22,
    height: 92,
    glueWidth: 12,
    tuckLength: 15,
    tuckBevel: 4,
    dustLength: 15,
    closureStyle: 'straight',
  },
];

export const DEFAULT_CONFIG = {
  unit: 'mm', // 'mm' | 'cm'
  width: 55,
  depth: 30,
  height: 105,
  glueWidth: 13,
  tuckLength: 16,
  tuckBevel: 5,
  dustLength: 20,
  thickness: 0.4,
  bleed: 3,
  closureStyle: 'reverse', // 'reverse' | 'straight'
  slitLocks: true,
  // Cut lines
  showCut: true,
  cutColor: '#0284c7',
  cutWidth: 0.25, // mm
  // Crease / fold lines (dashed)
  showCrease: true,
  creaseColor: '#dc2626',
  creaseWidth: 0.25, // mm
  creaseDash: 2.5, // mm
  creaseGap: 1.8, // mm
  // Bleed contour
  showBleed: true,
  bleedColor: '#111827',
  bleedWidth: 0.25, // mm
  // Extras / annotations
  sheetId: 'A4',
  showSheetFrame: true,
  showDimensions: true,
  showPanelLabels: true,
  showGrid: true,
  includeCropMarks: true,
  includeExportInfo: true,
  // 3D appearance
  materialPreset: 'white', // 'white' | 'kraft' | 'black' | 'custom'
  customBoxColor: '#2563eb',
  showLinesOn3D: true,
};

/**
 * Clamp and sanitize user box parameters so geometry is always valid.
 */
export function sanitizeParams(cfg) {
  const W = clamp(Number(cfg.width) || 65, 15, 500);
  const D = clamp(Number(cfg.depth) || 35, 12, 400);
  const H = clamp(Number(cfg.height) || 115, 20, 600);
  const glueWidth = clamp(Number(cfg.glueWidth) || 14, 6, Math.min(45, D * 0.95, W * 0.6));
  const tuckLength = clamp(Number(cfg.tuckLength) || 18, 8, Math.min(80, H * 0.45));
  const tuckBevel = clamp(Number(cfg.tuckBevel) ?? 5, 0, Math.min(W * 0.3, tuckLength * 0.9));
  const dustLength = clamp(Number(cfg.dustLength) || Math.round(D * 0.65), 8, Math.min(D * 0.95, W * 0.85));
  const bleed = clamp(Number(cfg.bleed) ?? 3, 0, 20);
  const thickness = clamp(Number(cfg.thickness) || 0.4, 0.15, 2.5);
  const closureStyle = cfg.closureStyle === 'straight' ? 'straight' : 'reverse';
  const slitLocks = Boolean(cfg.slitLocks);

  return {
    W,
    D,
    H,
    glueWidth,
    tuckLength,
    tuckBevel,
    dustLength,
    bleed,
    thickness,
    closureStyle,
    slitLocks,
  };
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * Intersect two infinite lines given by point + unit direction or two points each.
 */
function intersectLines(p1, p2, p3, p4) {
  const x1 = p1.x, y1 = p1.y;
  const x2 = p2.x, y2 = p2.y;
  const x3 = p3.x, y3 = p3.y;
  const x4 = p4.x, y4 = p4.y;
  const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(denom) < 1e-8) {
    return { x: (p2.x + p3.x) / 2, y: (p2.y + p3.y) / 2 };
  }
  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
  return {
    x: x1 + t * (x2 - x1),
    y: y1 + t * (y2 - y1),
  };
}

/**
 * Outward offset for a clockwise polygon in Y-down coordinates.
 * Handles narrow valley bridges cleanly when points carry valley metadata.
 */
function offsetClockwisePolygon(points, dist) {
  if (dist <= 0.001 || points.length < 3) {
    return points.map((p) => ({ x: p.x, y: p.y }));
  }

  // First remove consecutive near-duplicate points
  const pts = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 1e-4) {
      pts.push(p);
    }
  }
  if (pts.length > 2 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 1e-4) {
    pts.pop();
  }

  // Build offset segments (outward normal for CW polygon in Y-down is (dy/L, -dx/L))
  const edges = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-5) continue;
    const nx = dy / len;
    const ny = -dx / len;
    edges.push({
      p1: { x: a.x + nx * dist, y: a.y + ny * dist },
      p2: { x: b.x + nx * dist, y: b.y + ny * dist },
      nx,
      ny,
      origA: a,
      origB: b,
    });
  }

  const out = [];
  const m = edges.length;
  const miterLimit = 3.2;

  for (let i = 0; i < m; i++) {
    const e1 = edges[(i - 1 + m) % m];
    const e2 = edges[i];
    const inter = intersectLines(e1.p1, e1.p2, e2.p1, e2.p2);
    const v = e2.origA;
    const miterDist = Math.hypot(inter.x - v.x, inter.y - v.y);

    // Check if corner is convex (cross > 0 for CW in Y-down)
    const d1x = e1.p2.x - e1.p1.x;
    const d1y = e1.p2.y - e1.p1.y;
    const d2x = e2.p2.x - e2.p1.x;
    const d2y = e2.p2.y - e2.p1.y;
    const cross = d1x * d2y - d1y * d2x;

    if (cross > 0 && miterDist > dist * miterLimit) {
      // Bevel extremely sharp convex corners
      out.push({ x: e1.p2.x, y: e1.p2.y });
      out.push({ x: e2.p1.x, y: e2.p1.y });
    } else {
      out.push(inter);
    }
  }

  return out;
}

/**
 * Generates the complete geometric description of the folding carton dieline.
 */
export function buildDieline(rawConfig) {
  const p = sanitizeParams(rawConfig);
  const { W, D, H, glueWidth, tuckLength, tuckBevel, dustLength, bleed, closureStyle, slitLocks } = p;

  // Horizontal panel boundaries
  const x0 = 0;
  const x1 = D;
  const x2 = D + W;
  const x3 = D + W + D;
  const x4 = D + W + D + W;
  const x5 = x4 + glueWidth;

  // Structural clearances and chamfers (matching real folding-carton engineering)
  const glueChamfer = Math.min(glueWidth * 0.42, H * 0.12, 8);
  const innerGap = Math.min(1.6, D * 0.06); // clearance between dust flap and main lid
  const innerReliefY = Math.min(2.2, dustLength * 0.14);
  const shoulder = Math.min(dustLength * 0.24, 5.5);
  const outerTaper = Math.min(D * 0.22, dustLength * 0.42, 8);

  // Slit lock parameters on the tuck flap crease line
  const slitLen = slitLocks ? Math.min(W * 0.11, 7.5) : 0;
  const slitNotch = slitLocks ? Math.min(2.0, tuckLength * 0.14) : 0;

  // Build clockwise outer cut contour (exact structural cut perimeter).
  // We also construct a bleed-friendly perimeter that cleanly bridges narrow dust-flap/lid
  // valleys when bleed >= innerGap * 0.45 so the bleed line never self-intersects.
  const collapseValley = bleed >= innerGap * 0.45;

  function buildContour(forBleed) {
    const pts = [];
    const add = (x, y) => pts.push({ x, y });

    // --- LEFT EDGE (going UP from bottom-left of Left Side to top-left) ---
    add(x0, H);
    add(x0, 0);

    // --- TOP-LEFT DUST FLAP (above Left Side [x0, x1], adjacent to Top Lid on x1) ---
    add(x0, -shoulder);
    add(x0 + outerTaper, -dustLength);
    if (!forBleed || !collapseValley) {
      add(x1 - innerGap, -dustLength);
      add(x1 - innerGap, -innerReliefY);
      add(x1, 0);
    } else {
      add(x1, -dustLength);
    }

    // --- TOP LID + ANGULAR TUCK FLAP (above Front [x1, x2]) ---
    add(x1, -D);
    add(x1 + tuckBevel, -D - tuckLength);
    add(x2 - tuckBevel, -D - tuckLength);
    add(x2, -D);

    // --- TOP-RIGHT DUST FLAP (above Right Side [x2, x3], adjacent to Top Lid on x2) ---
    if (!forBleed || !collapseValley) {
      add(x2, 0);
      add(x2 + innerGap, -innerReliefY);
      add(x2 + innerGap, -dustLength);
    } else {
      add(x2, -dustLength);
    }
    add(x3 - outerTaper, -dustLength);
    add(x3, -shoulder);
    add(x3, 0);

    // --- TOP OF BACK PANEL [x3, x4] ---
    add(x4, 0);

    // --- GLUE FLAP along right vertical edge [x4, x5] ---
    add(x5, glueChamfer);
    add(x5, H - glueChamfer);
    add(x4, H);

    // --- BOTTOM CLOSURE (Reverse Tuck vs Straight Tuck) ---
    if (closureStyle === 'reverse') {
      // Bottom Lid + Angular Tuck Flap under Back [x3, x4]
      add(x4, H + D);
      add(x4 - tuckBevel, H + D + tuckLength);
      add(x3 + tuckBevel, H + D + tuckLength);
      add(x3, H + D);

      // Bottom-Right Dust Flap under Right Side [x2, x3] (adjacent to Back bottom lid on x3)
      if (!forBleed || !collapseValley) {
        add(x3, H);
        add(x3 - innerGap, H + innerReliefY);
        add(x3 - innerGap, H + dustLength);
      } else {
        add(x3, H + dustLength);
      }
      add(x2 + outerTaper, H + dustLength);
      add(x2, H + shoulder);
      add(x2, H);

      // Bottom of Front [x1, x2]
      add(x1, H);

      // Bottom-Left Dust Flap under Left Side [x0, x1] (tapers on right side next to tuck-in slot)
      add(x1, H + shoulder);
      add(x1 - outerTaper, H + dustLength);
      add(x0, H + dustLength);
    } else {
      // STRAIGHT TUCK: Bottom Lid + Tuck Flap under Front [x1, x2]
      // Bottom of Back [x3, x4]
      add(x3, H);

      // Bottom-Right Dust Flap under Right Side [x2, x3] (adjacent to Front bottom lid on x2)
      add(x3, H + shoulder);
      add(x3 - outerTaper, H + dustLength);
      if (!forBleed || !collapseValley) {
        add(x2 + innerGap, H + dustLength);
        add(x2 + innerGap, H + innerReliefY);
        add(x2, H);
      } else {
        add(x2, H + dustLength);
      }

      // Bottom Lid + Angular Tuck Flap under Front [x1, x2]
      add(x2, H + D);
      add(x2 - tuckBevel, H + D + tuckLength);
      add(x1 + tuckBevel, H + D + tuckLength);
      add(x1, H + D);

      // Bottom-Left Dust Flap under Left Side [x0, x1] (adjacent to Front bottom lid on x1)
      if (!forBleed || !collapseValley) {
        add(x1, H);
        add(x1 - innerGap, H + innerReliefY);
        add(x1 - innerGap, H + dustLength);
      } else {
        add(x1, H + dustLength);
      }
      add(x0 + outerTaper, H + dustLength);
      add(x0, H + shoulder);
    }

    return pts;
  }

  const cutPolygon = buildContour(false);
  const bleedBasePolygon = buildContour(true);
  const bleedPolygon = bleed > 0 ? offsetClockwisePolygon(bleedBasePolygon, bleed) : [];

  // Internal slit-lock cut lines (notches along lid-to-tuck creases so the flap locks securely)
  const internalCuts = [];
  if (slitLocks && slitLen > 1) {
    // Top tuck lock slits at y = -D
    internalCuts.push(
      [
        { x: x1, y: -D },
        { x: x1 + slitLen, y: -D },
        { x: x1 + slitLen, y: -D + slitNotch },
      ],
      [
        { x: x2, y: -D },
        { x: x2 - slitLen, y: -D },
        { x: x2 - slitLen, y: -D + slitNotch },
      ]
    );

    // Bottom tuck lock slits at y = H + D
    const bx1 = closureStyle === 'reverse' ? x3 : x1;
    const bx2 = closureStyle === 'reverse' ? x4 : x2;
    internalCuts.push(
      [
        { x: bx1, y: H + D },
        { x: bx1 + slitLen, y: H + D },
        { x: bx1 + slitLen, y: H + D - slitNotch },
      ],
      [
        { x: bx2, y: H + D },
        { x: bx2 - slitLen, y: H + D },
        { x: bx2 - slitLen, y: H + D - slitNotch },
      ]
    );
  }

  // Crease / fold lines (all dashed)
  const creases = [
    // Vertical body creases
    { x1: x1, y1: 0, x2: x1, y2: H },
    { x1: x2, y1: 0, x2: x2, y2: H },
    { x1: x3, y1: 0, x2: x3, y2: H },
    { x1: x4, y1: 0, x2: x4, y2: H },
    // Top flap creases
    { x1: x0, y1: 0, x2: x1, y2: 0 }, // Top-left dust flap
    { x1: x1, y1: 0, x2: x2, y2: 0 }, // Top lid
    { x1: x2, y1: 0, x2: x3, y2: 0 }, // Top-right dust flap
    // Top tuck crease (shortened by slitLen on each side when slitLocks enabled)
    { x1: x1 + slitLen, y1: -D, x2: x2 - slitLen, y2: -D },
    // Bottom flap creases
    { x1: x0, y1: H, x2: x1, y2: H }, // Bottom-left dust flap
    { x1: x2, y1: H, x2: x3, y2: H }, // Bottom-right dust flap
  ];

  if (closureStyle === 'reverse') {
    creases.push(
      { x1: x3, y1: H, x2: x4, y2: H }, // Bottom lid on Back
      { x1: x3 + slitLen, y1: H + D, x2: x4 - slitLen, y2: H + D } // Bottom tuck crease
    );
  } else {
    creases.push(
      { x1: x1, y1: H, x2: x2, y2: H }, // Bottom lid on Front
      { x1: x1 + slitLen, y1: H + D, x2: x2 - slitLen, y2: H + D } // Bottom tuck crease
    );
  }

  // Bounding boxes (trim = cut only, bleed = with bleed)
  const trimBounds = computeBounds(cutPolygon);
  const fullBounds = bleed > 0 ? computeBounds(bleedPolygon) : trimBounds;

  // Panel label anchor positions (for optional 2D annotations)
  const bottomLidCenterX = closureStyle === 'reverse' ? (x3 + x4) / 2 : (x1 + x2) / 2;
  const panels = [
    { id: 'left', label: 'Bok L', sub: `${fmtNum(D)} × ${fmtNum(H)}`, cx: (x0 + x1) / 2, cy: H / 2, w: D, h: H },
    { id: 'front', label: 'Przód', sub: `${fmtNum(W)} × ${fmtNum(H)}`, cx: (x1 + x2) / 2, cy: H / 2, w: W, h: H },
    { id: 'right', label: 'Bok P', sub: `${fmtNum(D)} × ${fmtNum(H)}`, cx: (x2 + x3) / 2, cy: H / 2, w: D, h: H },
    { id: 'back', label: 'Tył', sub: `${fmtNum(W)} × ${fmtNum(H)}`, cx: (x3 + x4) / 2, cy: H / 2, w: W, h: H },
    { id: 'glue', label: 'Klejenie', sub: `${fmtNum(glueWidth)}`, cx: (x4 + x5) / 2, cy: H / 2, w: glueWidth, h: H, rotated: true },
    { id: 'topLid', label: 'Klapa górna', sub: `${fmtNum(W)} × ${fmtNum(D)}`, cx: (x1 + x2) / 2, cy: -D / 2, w: W, h: D },
    { id: 'topTuck', label: 'Język', sub: `${fmtNum(tuckLength)}`, cx: (x1 + x2) / 2, cy: -D - tuckLength / 2, w: W, h: tuckLength },
    { id: 'bottomLid', label: 'Klapa dolna', sub: `${fmtNum(W)} × ${fmtNum(D)}`, cx: bottomLidCenterX, cy: H + D / 2, w: W, h: D },
    { id: 'bottomTuck', label: 'Język', sub: `${fmtNum(tuckLength)}`, cx: bottomLidCenterX, cy: H + D + tuckLength / 2, w: W, h: tuckLength },
  ];

  // Exact 300 DPI pixel sizes
  const pxTrimW = Math.round((trimBounds.width / MM_PER_INCH) * DPI_PRINT);
  const pxTrimH = Math.round((trimBounds.height / MM_PER_INCH) * DPI_PRINT);
  const pxFullW = Math.round((fullBounds.width / MM_PER_INCH) * DPI_PRINT);
  const pxFullH = Math.round((fullBounds.height / MM_PER_INCH) * DPI_PRINT);

  return {
    params: p,
    coords: { x0, x1, x2, x3, x4, x5, glueChamfer, innerGap, innerReliefY, shoulder, outerTaper, slitLen, slitNotch },
    cutPolygon,
    bleedPolygon,
    internalCuts,
    creases,
    panels,
    trimBounds,
    fullBounds,
    dpi300: {
      trimWidthPx: pxTrimW,
      trimHeightPx: pxTrimH,
      fullWidthPx: pxFullW,
      fullHeightPx: pxFullH,
    },
  };
}

function computeBounds(pts) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Evaluate how the dieline (with bleed & optional print margin) fits on a standard paper sheet.
 */
export function evaluateSheetFit(geometry, sheetId, includeCropMarks = true) {
  const sheet = PAPER_SHEETS.find((s) => s.id === sheetId) || PAPER_SHEETS[0];
  const margin = includeCropMarks ? 10 : 5;
  const reqW = geometry.fullBounds.width + margin * 2;
  const reqH = geometry.fullBounds.height + margin * 2;

  if (sheet.id === 'fit') {
    return {
      sheet,
      fits: true,
      orientation: reqW >= reqH ? 'Pozioma' : 'Pionowa',
      pageWidth: Math.ceil(reqW * 10) / 10,
      pageHeight: Math.ceil(reqH * 10) / 10,
      margin,
      isCustomFit: true,
    };
  }

  // Test portrait and landscape
  const fitsPortrait = reqW <= sheet.width && reqH <= sheet.height;
  const fitsLandscape = reqW <= sheet.height && reqH <= sheet.width;

  // Choose best orientation
  let pageWidth, pageHeight, orientation, fits;
  if (fitsLandscape && (!fitsPortrait || reqW >= reqH)) {
    pageWidth = sheet.height;
    pageHeight = sheet.width;
    orientation = 'Pozioma';
    fits = true;
  } else if (fitsPortrait) {
    pageWidth = sheet.width;
    pageHeight = sheet.height;
    orientation = 'Pionowa';
    fits = true;
  } else {
    // Does not fit: orient along longer side for visual comparison
    if (reqW >= reqH) {
      pageWidth = sheet.height;
      pageHeight = sheet.width;
      orientation = 'Pozioma';
    } else {
      pageWidth = sheet.width;
      pageHeight = sheet.height;
      orientation = 'Pionowa';
    }
    fits = false;
  }

  return {
    sheet,
    fits,
    orientation,
    pageWidth,
    pageHeight,
    margin,
    isCustomFit: false,
  };
}

export function fmtNum(val) {
  return Number(val.toFixed(1)).toString();
}

export function formatDim(mmValue, unit) {
  if (unit === 'cm') {
    return `${Number((mmValue / 10).toFixed(2))} cm`;
  }
  return `${Number(mmValue.toFixed(1))} mm`;
}

export function hexToRgbNorm(hex) {
  const clean = (hex || '#000000').replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}
