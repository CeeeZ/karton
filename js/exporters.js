/**
 * KartonStudio - Print-Ready Exporters (PDF 1.4 with OCG Layers, EPSF-3.0, SVG, 300 DPI PNG with pHYs)
 */

import {
  PT_PER_MM,
  MM_PER_INCH,
  DPI_PRINT,
  evaluateSheetFit,
  hexToRgbNorm,
  fmtNum,
} from './dieline.js';

function num(v) {
  return Number(v.toFixed(4)).toString();
}

function escapePdfText(str) {
  // Keep clean WinAnsi/ASCII for universal PDF Helvetica compatibility
  const normalized = str
    .replace(/×/g, 'x')
    .replace(/ą/g, 'a').replace(/Ą/g, 'A')
    .replace(/ć/g, 'c').replace(/Ć/g, 'C')
    .replace(/ę/g, 'e').replace(/Ę/g, 'E')
    .replace(/ł/g, 'l').replace(/Ł/g, 'L')
    .replace(/ń/g, 'n').replace(/Ń/g, 'N')
    .replace(/ó/g, 'o').replace(/Ó/g, 'O')
    .replace(/ś/g, 's').replace(/Ś/g, 'S')
    .replace(/ź/g, 'z').replace(/Ź/g, 'Z')
    .replace(/ż/g, 'z').replace(/Ż/g, 'Z');
  return normalized.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function estimateHelveticaWidth(text, fontSizePt, bold = false) {
  let units = 0;
  for (const ch of text) {
    if ('ilI1.,|:;! '.includes(ch)) units += 0.29;
    else if ('frtj()[]'.includes(ch)) units += 0.35;
    else if ('mwMW'.includes(ch)) units += 0.84;
    else if (ch >= 'A' && ch <= 'Z') units += 0.68;
    else if (ch >= '0' && ch <= '9') units += 0.56;
    else units += 0.53;
  }
  return units * fontSizePt * (bold ? 1.04 : 1.0);
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Computes physical page size (mm) and translation offset so the dieline is centered cleanly.
 */
export function computeExportLayout(geometry, config) {
  const fit = evaluateSheetFit(geometry, config.sheetId, config.includeCropMarks);
  const infoBand = config.includeExportInfo ? 8 : 0;
  const baseMargin = config.includeCropMarks ? 12 : 6;

  let pageW, pageH;
  if (!fit.isCustomFit && fit.fits) {
    pageW = fit.pageWidth;
    pageH = fit.pageHeight;
  } else {
    pageW = Math.ceil((geometry.fullBounds.width + baseMargin * 2) * 10) / 10;
    pageH = Math.ceil((geometry.fullBounds.height + baseMargin * 2 + infoBand) * 10) / 10;
  }

  // Center fullBounds inside the printable area (leaving room for bottom info text if enabled)
  const usableH = pageH - infoBand;
  const offsetX = (pageW - geometry.fullBounds.width) / 2 - geometry.fullBounds.minX;
  const offsetY = (usableH - geometry.fullBounds.height) / 2 - geometry.fullBounds.minY;

  return {
    pageW,
    pageH,
    offsetX,
    offsetY,
    fit,
    infoBand,
    trimRect: {
      x: geometry.trimBounds.minX + offsetX,
      y: geometry.trimBounds.minY + offsetY,
      w: geometry.trimBounds.width,
      h: geometry.trimBounds.height,
    },
    bleedRect: {
      x: geometry.fullBounds.minX + offsetX,
      y: geometry.fullBounds.minY + offsetY,
      w: geometry.fullBounds.width,
      h: geometry.fullBounds.height,
    },
  };
}

function buildInfoLabel(geometry, config, layout) {
  const { W, D, H, bleed, closureStyle } = geometry.params;
  const styleLabel = closureStyle === 'reverse' ? 'Naprzemienne (RTE)' : 'Proste (STE)';
  const pxW = Math.round((layout.pageW / MM_PER_INCH) * DPI_PRINT);
  const pxH = Math.round((layout.pageH / MM_PER_INCH) * DPI_PRINT);
  return `KartonStudio 1:1 | ${fmtNum(W)}x${fmtNum(D)}x${fmtNum(H)} mm | ${styleLabel} | Spad: ${fmtNum(bleed)} mm | Arkusz: ${fmtNum(layout.pageW)}x${fmtNum(layout.pageH)} mm (${pxW}x${pxH} px @ 300 DPI)`;
}

/**
 * Generates crop mark line segments in mm (SVG Y-down coordinates) around the trim box.
 */
function buildCropMarks(layout) {
  const { x, y, w, h } = layout.trimRect;
  const gap = 2.5;
  const len = 5.5;
  const marks = [
    // Top-left
    { x1: x - gap - len, y1: y, x2: x - gap, y2: y },
    { x1: x, y1: y - gap - len, x2: x, y2: y - gap },
    // Top-right
    { x1: x + w + gap, y1: y, x2: x + w + gap + len, y2: y },
    { x1: x + w, y1: y - gap - len, x2: x + w, y2: y - gap },
    // Bottom-left
    { x1: x - gap - len, y1: y + h, x2: x - gap, y2: y + h },
    { x1: x, y1: y + h + gap, x2: x, y2: y + h + gap + len },
    // Bottom-right
    { x1: x + w + gap, y1: y + h, x2: x + w + gap + len, y2: y + h },
    { x1: x + w, y1: y + h + gap, x2: x + w, y2: y + h + gap + len },
  ];
  // Filter out marks that fall outside the page bounds
  return marks.filter(
    (m) =>
      Math.min(m.x1, m.x2) >= 0.5 &&
      Math.max(m.x1, m.x2) <= layout.pageW - 0.5 &&
      Math.min(m.y1, m.y2) >= 0.5 &&
      Math.max(m.y1, m.y2) <= layout.pageH - 0.5
  );
}

// ============================================================================
// 1. VECTOR PDF 1.4 EXPORTER (with OCG Layers, TrimBox, BleedBox, exact 1:1 pt)
// ============================================================================
export function generatePDFBytes(geometry, config) {
  const layout = computeExportLayout(geometry, config);
  const pageWPt = layout.pageW * PT_PER_MM;
  const pageHPt = layout.pageH * PT_PER_MM;

  const toPdfX = (mmX) => (mmX + layout.offsetX) * PT_PER_MM;
  const toPdfY = (mmY) => (layout.pageH - (mmY + layout.offsetY)) * PT_PER_MM;

  const trimX1 = layout.trimRect.x * PT_PER_MM;
  const trimY1 = (layout.pageH - (layout.trimRect.y + layout.trimRect.h)) * PT_PER_MM;
  const trimX2 = (layout.trimRect.x + layout.trimRect.w) * PT_PER_MM;
  const trimY2 = (layout.pageH - layout.trimRect.y) * PT_PER_MM;

  const bleedX1 = layout.bleedRect.x * PT_PER_MM;
  const bleedY1 = (layout.pageH - (layout.bleedRect.y + layout.bleedRect.h)) * PT_PER_MM;
  const bleedX2 = (layout.bleedRect.x + layout.bleedRect.w) * PT_PER_MM;
  const bleedY2 = (layout.pageH - layout.bleedRect.y) * PT_PER_MM;

  const cmds = [];
  cmds.push('1 J 1 j'); // Round cap & join for clean die corners

  // Layer 1: Bleed
  if (config.showBleed && geometry.bleedPolygon.length > 2) {
    const c = hexToRgbNorm(config.bleedColor);
    const lw = Math.max(0.1, Number(config.bleedWidth) || 0.25) * PT_PER_MM;
    cmds.push('/OC /OCBleed BDC');
    cmds.push(`${num(c.r)} ${num(c.g)} ${num(c.b)} RG`);
    cmds.push(`${num(lw)} w`);
    cmds.push('[] 0 d');
    geometry.bleedPolygon.forEach((pt, idx) => {
      cmds.push(`${num(toPdfX(pt.x))} ${num(toPdfY(pt.y))} ${idx === 0 ? 'm' : 'l'}`);
    });
    cmds.push('s');
    cmds.push('EMC');
  }

  // Layer 2: Crease / Fold Lines (Dashed)
  if (config.showCrease && geometry.creases.length > 0) {
    const c = hexToRgbNorm(config.creaseColor);
    const lw = Math.max(0.1, Number(config.creaseWidth) || 0.25) * PT_PER_MM;
    const dashPt = Math.max(0.5, Number(config.creaseDash) || 2.5) * PT_PER_MM;
    const gapPt = Math.max(0.5, Number(config.creaseGap) || 1.8) * PT_PER_MM;
    cmds.push('/OC /OCCrease BDC');
    cmds.push(`${num(c.r)} ${num(c.g)} ${num(c.b)} RG`);
    cmds.push(`${num(lw)} w`);
    cmds.push(`[${num(dashPt)} ${num(gapPt)}] 0 d`);
    for (const seg of geometry.creases) {
      cmds.push(`${num(toPdfX(seg.x1))} ${num(toPdfY(seg.y1))} m ${num(toPdfX(seg.x2))} ${num(toPdfY(seg.y2))} l S`);
    }
    cmds.push('[] 0 d');
    cmds.push('EMC');
  }

  // Layer 3: Cut Lines (Outer Contour + Internal Slit Locks)
  if (config.showCut && geometry.cutPolygon.length > 2) {
    const c = hexToRgbNorm(config.cutColor);
    const lw = Math.max(0.1, Number(config.cutWidth) || 0.25) * PT_PER_MM;
    cmds.push('/OC /OCCut BDC');
    cmds.push(`${num(c.r)} ${num(c.g)} ${num(c.b)} RG`);
    cmds.push(`${num(lw)} w`);
    cmds.push('[] 0 d');
    geometry.cutPolygon.forEach((pt, idx) => {
      cmds.push(`${num(toPdfX(pt.x))} ${num(toPdfY(pt.y))} ${idx === 0 ? 'm' : 'l'}`);
    });
    cmds.push('s');
    for (const poly of geometry.internalCuts) {
      poly.forEach((pt, idx) => {
        cmds.push(`${num(toPdfX(pt.x))} ${num(toPdfY(pt.y))} ${idx === 0 ? 'm' : 'l'}`);
      });
      cmds.push('S');
    }
    cmds.push('EMC');
  }

  // Layer 4: Panel Labels (when enabled)
  if (config.showPanelLabels && geometry.panels && geometry.panels.length > 0) {
    cmds.push('/OC /OCLabels BDC');
    for (const p of geometry.panels) {
      const minSide = Math.min(p.w, p.h);
      if (minSide < 9) continue;
      const fsMm = Math.max(2.6, Math.min(5.2, minSide * 0.16));
      const fsPt = fsMm * PT_PER_MM;
      const subFsPt = fsPt * 0.76;
      const cxPt = toPdfX(p.cx);
      const cyPt = toPdfY(p.cy);
      const showSub = minSide > 22;

      const labelText = escapePdfText(p.label);
      const subText = escapePdfText(p.sub);
      const wLabel = estimateHelveticaWidth(labelText, fsPt, true);
      const wSub = estimateHelveticaWidth(subText, subFsPt, false);

      cmds.push('q');
      if (p.rotated) {
        cmds.push(`1 0 0 1 ${num(cxPt)} ${num(cyPt)} cm 0 1 -1 0 0 0 cm`);
      } else {
        cmds.push(`1 0 0 1 ${num(cxPt)} ${num(cyPt)} cm`);
      }

      const labelY = showSub ? fsPt * 0.22 : -fsPt * 0.34;
      cmds.push('0.2 0.25 0.33 rg');
      cmds.push('BT');
      cmds.push(`/F2 ${num(fsPt)} Tf`);
      cmds.push(`${num(-wLabel / 2)} ${num(labelY)} Td`);
      cmds.push(`(${labelText}) Tj`);
      cmds.push('ET');

      if (showSub) {
        cmds.push('0.39 0.45 0.55 rg');
        cmds.push('BT');
        cmds.push(`/F1 ${num(subFsPt)} Tf`);
        cmds.push(`${num(-wSub / 2)} ${num(-fsPt * 0.92)} Td`);
        cmds.push(`(${subText}) Tj`);
        cmds.push('ET');
      }
      cmds.push('Q');
    }
    cmds.push('EMC');
  }

  // Layer 5: Crop Marks & Spec Footer
  if (config.includeCropMarks || config.includeExportInfo) {
    cmds.push('/OC /OCMarks BDC');
    cmds.push('0.2 0.2 0.2 RG 0.2 0.2 0.2 rg');
    cmds.push(`${num(0.18 * PT_PER_MM)} w`);
    cmds.push('[] 0 d');

    if (config.includeCropMarks) {
      const marks = buildCropMarks(layout);
      for (const m of marks) {
        cmds.push(
          `${num(m.x1 * PT_PER_MM)} ${num((layout.pageH - m.y1) * PT_PER_MM)} m ${num(m.x2 * PT_PER_MM)} ${num((layout.pageH - m.y2) * PT_PER_MM)} l S`
        );
      }
    }

    if (config.includeExportInfo) {
      const info = escapePdfText(buildInfoLabel(geometry, config, layout));
      const fontSizePt = 7.5;
      cmds.push('BT');
      cmds.push(`/F1 ${fontSizePt} Tf`);
      cmds.push(`${num(6 * PT_PER_MM)} ${num(3.2 * PT_PER_MM)} Td`);
      cmds.push(`(${info}) Tj`);
      cmds.push('ET');
    }
    cmds.push('EMC');
  }

  const streamBody = cmds.join('\n') + '\n';
  const encoder = new TextEncoder();
  const streamBytes = encoder.encode(streamBody);

  // Assemble PDF objects
  // 1: Catalog, 2: Pages, 3: Page, 4: Stream, 5: Helvetica, 6..9: OCGs, 10: Info, 11: OCG Labels, 12: Helvetica-Bold
  const objects = [
    // 1: Catalog
    `<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [6 0 R 7 0 R 8 0 R 11 0 R 9 0 R] /D << /Name (Druk) /Order [6 0 R 7 0 R 8 0 R 11 0 R 9 0 R] /ON [6 0 R 7 0 R 8 0 R 11 0 R 9 0 R] >> >> >>`,
    // 2: Pages
    `<< /Type /Pages /Kids [3 0 R] /Count 1 >>`,
    // 3: Page
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(pageWPt)} ${num(pageHPt)}] /BleedBox [${num(bleedX1)} ${num(bleedY1)} ${num(bleedX2)} ${num(bleedY2)}] /TrimBox [${num(trimX1)} ${num(trimY1)} ${num(trimX2)} ${num(trimY2)}] /Resources << /Font << /F1 5 0 R /F2 12 0 R >> /Properties << /OCBleed 6 0 R /OCCut 7 0 R /OCCrease 8 0 R /OCMarks 9 0 R /OCLabels 11 0 R >> >> /Contents 4 0 R >>`,
    // 4: Stream
    `<< /Length ${streamBytes.length} >>\nstream\n${streamBody}endstream`,
    // 5: Helvetica font
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`,
    // 6..9: OCG Layers
    `<< /Type /OCG /Name (Spad - Bleed) >>`,
    `<< /Type /OCG /Name (Linie ciecia - Cut) >>`,
    `<< /Type /OCG /Name (Linie zgiec - Crease) >>`,
    `<< /Type /OCG /Name (Znaczniki - Marks) >>`,
    // 10: Info
    `<< /Title (Wykrojnik kartonu ${fmtNum(geometry.params.W)}x${fmtNum(geometry.params.D)}x${fmtNum(geometry.params.H)} mm) /Creator (KartonStudio) /Producer (KartonStudio Vector Prepress Engine 300 DPI) >>`,
    // 11: OCG Panel Labels
    `<< /Type /OCG /Name (Etykiety scianek - Labels) >>`,
    // 12: Helvetica-Bold font
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>`,
  ];

  const chunks = [];
  let offset = 0;
  const pushStr = (s) => {
    const b = encoder.encode(s);
    chunks.push(b);
    offset += b.length;
  };

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(offset);
    pushStr(`${i + 1} 0 obj\n${objects[i]}\nendobj\n`);
  }

  const xrefOffset = offset;
  pushStr(`xref\n0 ${objects.length + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i <= objects.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 10 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  // Merge Uint8Arrays
  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

// ============================================================================
// 2. VECTOR EPS EXPORTER (EPSF-3.0)
// ============================================================================
export function generateEPSString(geometry, config) {
  const layout = computeExportLayout(geometry, config);
  const pageWPt = layout.pageW * PT_PER_MM;
  const pageHPt = layout.pageH * PT_PER_MM;

  const toPsX = (mmX) => (mmX + layout.offsetX) * PT_PER_MM;
  const toPsY = (mmY) => (layout.pageH - (mmY + layout.offsetY)) * PT_PER_MM;

  const lines = [
    '%!PS-Adobe-3.0 EPSF-3.0',
    `%%Creator: KartonStudio Vector Prepress Engine`,
    `%%Title: Wykrojnik kartonu ${fmtNum(geometry.params.W)}x${fmtNum(geometry.params.D)}x${fmtNum(geometry.params.H)} mm`,
    `%%BoundingBox: 0 0 ${Math.ceil(pageWPt)} ${Math.ceil(pageHPt)}`,
    `%%HiResBoundingBox: 0.0000 0.0000 ${num(pageWPt)} ${num(pageHPt)}`,
    `%%DocumentData: Clean7Bit`,
    `%%EndComments`,
    `gsave`,
    `1 setlinecap 1 setlinejoin`,
  ];

  // Bleed
  if (config.showBleed && geometry.bleedPolygon.length > 2) {
    const c = hexToRgbNorm(config.bleedColor);
    const lw = Math.max(0.1, Number(config.bleedWidth) || 0.25) * PT_PER_MM;
    lines.push('% Layer: Bleed');
    lines.push(`${num(c.r)} ${num(c.g)} ${num(c.b)} setrgbcolor`);
    lines.push(`${num(lw)} setlinewidth`);
    lines.push('[] 0 setdash');
    lines.push('newpath');
    geometry.bleedPolygon.forEach((pt, idx) => {
      lines.push(`${num(toPsX(pt.x))} ${num(toPsY(pt.y))} ${idx === 0 ? 'moveto' : 'lineto'}`);
    });
    lines.push('closepath stroke');
  }

  // Crease lines
  if (config.showCrease && geometry.creases.length > 0) {
    const c = hexToRgbNorm(config.creaseColor);
    const lw = Math.max(0.1, Number(config.creaseWidth) || 0.25) * PT_PER_MM;
    const dashPt = Math.max(0.5, Number(config.creaseDash) || 2.5) * PT_PER_MM;
    const gapPt = Math.max(0.5, Number(config.creaseGap) || 1.8) * PT_PER_MM;
    lines.push('% Layer: Crease');
    lines.push(`${num(c.r)} ${num(c.g)} ${num(c.b)} setrgbcolor`);
    lines.push(`${num(lw)} setlinewidth`);
    lines.push(`[${num(dashPt)} ${num(gapPt)}] 0 setdash`);
    for (const seg of geometry.creases) {
      lines.push(
        `newpath ${num(toPsX(seg.x1))} ${num(toPsY(seg.y1))} moveto ${num(toPsX(seg.x2))} ${num(toPsY(seg.y2))} lineto stroke`
      );
    }
    lines.push('[] 0 setdash');
  }

  // Cut lines
  if (config.showCut && geometry.cutPolygon.length > 2) {
    const c = hexToRgbNorm(config.cutColor);
    const lw = Math.max(0.1, Number(config.cutWidth) || 0.25) * PT_PER_MM;
    lines.push('% Layer: Cut');
    lines.push(`${num(c.r)} ${num(c.g)} ${num(c.b)} setrgbcolor`);
    lines.push(`${num(lw)} setlinewidth`);
    lines.push('[] 0 setdash');
    lines.push('newpath');
    geometry.cutPolygon.forEach((pt, idx) => {
      lines.push(`${num(toPsX(pt.x))} ${num(toPsY(pt.y))} ${idx === 0 ? 'moveto' : 'lineto'}`);
    });
    lines.push('closepath stroke');

    for (const poly of geometry.internalCuts) {
      lines.push('newpath');
      poly.forEach((pt, idx) => {
        lines.push(`${num(toPsX(pt.x))} ${num(toPsY(pt.y))} ${idx === 0 ? 'moveto' : 'lineto'}`);
      });
      lines.push('stroke');
    }
  }

  // Panel labels (EPS)
  if (config.showPanelLabels && geometry.panels && geometry.panels.length > 0) {
    lines.push('% Layer: Panel Labels');
    for (const p of geometry.panels) {
      const minSide = Math.min(p.w, p.h);
      if (minSide < 9) continue;
      const fsPt = Math.max(2.6, Math.min(5.2, minSide * 0.16)) * PT_PER_MM;
      const subFsPt = fsPt * 0.76;
      const showSub = minSide > 22;
      const labelText = escapePdfText(p.label);
      const subText = escapePdfText(p.sub);

      lines.push('gsave');
      lines.push(`${num(toPsX(p.cx))} ${num(toPsY(p.cy))} translate`);
      if (p.rotated) lines.push('90 rotate');
      lines.push('0.2 0.25 0.33 setrgbcolor');
      lines.push(`/Helvetica-Bold findfont ${num(fsPt)} scalefont setfont`);
      const labelY = showSub ? fsPt * 0.22 : -fsPt * 0.34;
      lines.push(`(${labelText}) dup stringwidth pop -2 div ${num(labelY)} moveto show`);
      if (showSub) {
        lines.push('0.39 0.45 0.55 setrgbcolor');
        lines.push(`/Helvetica findfont ${num(subFsPt)} scalefont setfont`);
        lines.push(`(${subText}) dup stringwidth pop -2 div ${num(-fsPt * 0.92)} moveto show`);
      }
      lines.push('grestore');
    }
  }

  // Crop marks & info
  if (config.includeCropMarks || config.includeExportInfo) {
    lines.push('% Layer: Marks');
    lines.push('0.2 0.2 0.2 setrgbcolor');
    lines.push(`${num(0.18 * PT_PER_MM)} setlinewidth`);
    lines.push('[] 0 setdash');

    if (config.includeCropMarks) {
      const marks = buildCropMarks(layout);
      for (const m of marks) {
        lines.push(
          `newpath ${num(m.x1 * PT_PER_MM)} ${num((layout.pageH - m.y1) * PT_PER_MM)} moveto ${num(m.x2 * PT_PER_MM)} ${num((layout.pageH - m.y2) * PT_PER_MM)} lineto stroke`
        );
      }
    }

    if (config.includeExportInfo) {
      const info = escapePdfText(buildInfoLabel(geometry, config, layout));
      lines.push('/Helvetica findfont 7.5 scalefont setfont');
      lines.push(`${num(6 * PT_PER_MM)} ${num(3.2 * PT_PER_MM)} moveto (${info}) show`);
    }
  }

  lines.push('grestore');
  lines.push('showpage');
  lines.push('%%EOF');
  return lines.join('\n') + '\n';
}

// ============================================================================
// 3. VECTOR SVG EXPORTER (Exact mm physical units)
// ============================================================================
export function generateSVGString(geometry, config) {
  const layout = computeExportLayout(geometry, config);
  const tx = (x) => num(x + layout.offsetX);
  const ty = (y) => num(y + layout.offsetY);

  const pxW = Math.round((layout.pageW / MM_PER_INCH) * DPI_PRINT);
  const pxH = Math.round((layout.pageH / MM_PER_INCH) * DPI_PRINT);

  const parts = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<!-- KartonStudio 1:1 Vector Dieline | 300 DPI equivalent: ${pxW} x ${pxH} px -->`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${num(layout.pageW)}mm" height="${num(layout.pageH)}mm" viewBox="0 0 ${num(layout.pageW)} ${num(layout.pageH)}">`,
    `  <title>Wykrojnik kartonu ${fmtNum(geometry.params.W)}x${fmtNum(geometry.params.D)}x${fmtNum(geometry.params.H)} mm</title>`,
  ];

  // Bleed layer
  if (config.showBleed && geometry.bleedPolygon.length > 2) {
    const pts = geometry.bleedPolygon.map((p) => `${tx(p.x)},${ty(p.y)}`).join(' ');
    parts.push(`  <g id="layer-bleed" fill="none" stroke="${config.bleedColor}" stroke-width="${num(Number(config.bleedWidth) || 0.25)}" stroke-linejoin="round">`);
    parts.push(`    <polygon points="${pts}" />`);
    parts.push(`  </g>`);
  }

  // Crease layer
  if (config.showCrease && geometry.creases.length > 0) {
    const dash = num(Number(config.creaseDash) || 2.5);
    const gap = num(Number(config.creaseGap) || 1.8);
    parts.push(`  <g id="layer-crease" fill="none" stroke="${config.creaseColor}" stroke-width="${num(Number(config.creaseWidth) || 0.25)}" stroke-dasharray="${dash} ${gap}" stroke-linecap="round">`);
    for (const seg of geometry.creases) {
      parts.push(`    <line x1="${tx(seg.x1)}" y1="${ty(seg.y1)}" x2="${tx(seg.x2)}" y2="${ty(seg.y2)}" />`);
    }
    parts.push(`  </g>`);
  }

  // Cut layer
  if (config.showCut && geometry.cutPolygon.length > 2) {
    const pts = geometry.cutPolygon.map((p) => `${tx(p.x)},${ty(p.y)}`).join(' ');
    parts.push(`  <g id="layer-cut" fill="none" stroke="${config.cutColor}" stroke-width="${num(Number(config.cutWidth) || 0.25)}" stroke-linejoin="round" stroke-linecap="round">`);
    parts.push(`    <polygon points="${pts}" />`);
    for (const poly of geometry.internalCuts) {
      const d = poly.map((p, i) => `${i === 0 ? 'M' : 'L'}${tx(p.x)},${ty(p.y)}`).join(' ');
      parts.push(`    <path d="${d}" />`);
    }
    parts.push(`  </g>`);
  }

  // Panel labels layer (SVG)
  if (config.showPanelLabels && geometry.panels && geometry.panels.length > 0) {
    parts.push(`  <g id="layer-labels" font-family="IBM Plex Sans, Helvetica, Arial, sans-serif" text-anchor="middle" dominant-baseline="central">`);
    for (const p of geometry.panels) {
      const minSide = Math.min(p.w, p.h);
      if (minSide < 9) continue;
      const fs = Math.max(2.6, Math.min(5.2, minSide * 0.16));
      const showSub = minSide > 22;
      const transform = p.rotated
        ? `translate(${tx(p.cx)},${ty(p.cy)}) rotate(-90)`
        : `translate(${tx(p.cx)},${ty(p.cy)})`;
      parts.push(`    <g transform="${transform}">`);
      parts.push(
        `      <text x="0" y="${showSub ? num(-fs * 0.55) : '0'}" font-size="${num(fs)}" font-weight="600" fill="#334155">${escapeXml(p.label)}</text>`
      );
      if (showSub) {
        parts.push(
          `      <text x="0" y="${num(fs * 0.72)}" font-size="${num(fs * 0.76)}" font-weight="400" fill="#64748b">${escapeXml(p.sub)}</text>`
        );
      }
      parts.push(`    </g>`);
    }
    parts.push(`  </g>`);
  }

  // Crop marks & info
  if (config.includeCropMarks || config.includeExportInfo) {
    parts.push(`  <g id="layer-marks">`);
    if (config.includeCropMarks) {
      const marks = buildCropMarks(layout);
      parts.push(`    <g fill="none" stroke="#333333" stroke-width="0.18">`);
      for (const m of marks) {
        parts.push(`      <line x1="${num(m.x1)}" y1="${num(m.y1)}" x2="${num(m.x2)}" y2="${num(m.y2)}" />`);
      }
      parts.push(`    </g>`);
    }
    if (config.includeExportInfo) {
      const info = buildInfoLabel(geometry, config, layout)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      parts.push(
        `    <text x="6" y="${num(layout.pageH - 3.2)}" font-family="IBM Plex Sans, Helvetica, Arial, sans-serif" font-size="2.7" fill="#333333">${info}</text>`
      );
    }
    parts.push(`  </g>`);
  }

  parts.push(`</svg>`);
  return parts.join('\n') + '\n';
}

// ============================================================================
// 4. RASTER 300 DPI PNG EXPORTER (with injected pHYs 300 DPI chunk + CRC32)
// ============================================================================
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Injects a PNG pHYs chunk specifying exact 300 DPI (11811 pixels per meter).
 */
function injectPng300Dpi(pngBytes) {
  // PNG signature is 8 bytes, IHDR chunk is 25 bytes (4 len + 4 type + 13 data + 4 crc) = 33 bytes
  const insertPos = 33;
  const ppm = Math.round(DPI_PRINT / (MM_PER_INCH / 1000)); // 11811 px/m
  const chunk = new Uint8Array(4 + 4 + 9 + 4);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9); // length
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // 'pHYs'
  view.setUint32(8, ppm); // X pixels per meter
  view.setUint32(12, ppm); // Y pixels per meter
  chunk[16] = 1; // Unit = meter
  const crc = crc32(chunk.subarray(4, 17));
  view.setUint32(17, crc);

  const result = new Uint8Array(pngBytes.length + chunk.length);
  result.set(pngBytes.subarray(0, insertPos), 0);
  result.set(chunk, insertPos);
  result.set(pngBytes.subarray(insertPos), insertPos + chunk.length);
  return result;
}

export async function generatePNG300Blob(geometry, config) {
  const layout = computeExportLayout(geometry, config);
  const pxPerMm = DPI_PRINT / MM_PER_INCH;
  const widthPx = Math.round(layout.pageW * pxPerMm);
  const heightPx = Math.round(layout.pageH * pxPerMm);

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');

  // Crisp white print sheet background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, widthPx, heightPx);

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const toPxX = (mmX) => (mmX + layout.offsetX) * pxPerMm;
  const toPxY = (mmY) => (mmY + layout.offsetY) * pxPerMm;

  // Bleed
  if (config.showBleed && geometry.bleedPolygon.length > 2) {
    ctx.save();
    ctx.strokeStyle = config.bleedColor;
    ctx.lineWidth = Math.max(1.2, (Number(config.bleedWidth) || 0.25) * pxPerMm);
    ctx.setLineDash([]);
    ctx.beginPath();
    geometry.bleedPolygon.forEach((p, i) => {
      if (i === 0) ctx.moveTo(toPxX(p.x), toPxY(p.y));
      else ctx.lineTo(toPxX(p.x), toPxY(p.y));
    });
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  // Crease
  if (config.showCrease && geometry.creases.length > 0) {
    ctx.save();
    ctx.strokeStyle = config.creaseColor;
    ctx.lineWidth = Math.max(1.2, (Number(config.creaseWidth) || 0.25) * pxPerMm);
    ctx.setLineDash([
      (Number(config.creaseDash) || 2.5) * pxPerMm,
      (Number(config.creaseGap) || 1.8) * pxPerMm,
    ]);
    for (const seg of geometry.creases) {
      ctx.beginPath();
      ctx.moveTo(toPxX(seg.x1), toPxY(seg.y1));
      ctx.lineTo(toPxX(seg.x2), toPxY(seg.y2));
      ctx.stroke();
    }
    ctx.restore();
  }

  // Cut
  if (config.showCut && geometry.cutPolygon.length > 2) {
    ctx.save();
    ctx.strokeStyle = config.cutColor;
    ctx.lineWidth = Math.max(1.2, (Number(config.cutWidth) || 0.25) * pxPerMm);
    ctx.setLineDash([]);
    ctx.beginPath();
    geometry.cutPolygon.forEach((p, i) => {
      if (i === 0) ctx.moveTo(toPxX(p.x), toPxY(p.y));
      else ctx.lineTo(toPxX(p.x), toPxY(p.y));
    });
    ctx.closePath();
    ctx.stroke();

    for (const poly of geometry.internalCuts) {
      ctx.beginPath();
      poly.forEach((p, i) => {
        if (i === 0) ctx.moveTo(toPxX(p.x), toPxY(p.y));
        else ctx.lineTo(toPxX(p.x), toPxY(p.y));
      });
      ctx.stroke();
    }
    ctx.restore();
  }

  // Panel labels (PNG 300 DPI)
  if (config.showPanelLabels && geometry.panels && geometry.panels.length > 0) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const p of geometry.panels) {
      const minSide = Math.min(p.w, p.h);
      if (minSide < 9) continue;
      const fsMm = Math.max(2.6, Math.min(5.2, minSide * 0.16));
      const fsPx = fsMm * pxPerMm;
      const showSub = minSide > 22;

      ctx.save();
      ctx.translate(toPxX(p.cx), toPxY(p.cy));
      if (p.rotated) ctx.rotate(-Math.PI / 2);
      ctx.fillStyle = '#334155';
      ctx.font = `600 ${Math.round(fsPx)}px "IBM Plex Sans", Helvetica, Arial, sans-serif`;
      ctx.fillText(p.label, 0, showSub ? -fsPx * 0.55 : 0);
      if (showSub) {
        ctx.fillStyle = '#64748b';
        ctx.font = `400 ${Math.round(fsPx * 0.76)}px "IBM Plex Sans", Helvetica, Arial, sans-serif`;
        ctx.fillText(p.sub, 0, fsPx * 0.72);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // Crop marks & info
  if (config.includeCropMarks) {
    ctx.save();
    ctx.strokeStyle = '#333333';
    ctx.lineWidth = Math.max(1, 0.18 * pxPerMm);
    for (const m of buildCropMarks(layout)) {
      ctx.beginPath();
      ctx.moveTo(m.x1 * pxPerMm, m.y1 * pxPerMm);
      ctx.lineTo(m.x2 * pxPerMm, m.y2 * pxPerMm);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (config.includeExportInfo) {
    ctx.save();
    ctx.fillStyle = '#333333';
    ctx.font = `${Math.round(2.7 * pxPerMm)}px "IBM Plex Sans", Helvetica, Arial, sans-serif`;
    ctx.fillText(buildInfoLabel(geometry, config, layout), 6 * pxPerMm, (layout.pageH - 3.2) * pxPerMm);
    ctx.restore();
  }

  const rawBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  const rawBuffer = await rawBlob.arrayBuffer();
  const withDpi = injectPng300Dpi(new Uint8Array(rawBuffer));
  return new Blob([withDpi], { type: 'image/png' });
}

/**
 * Triggers a browser file download with a standardized filename.
 */
export function buildFilename(geometry, ext) {
  const { W, D, H, bleed } = geometry.params;
  return `karton-${fmtNum(W)}x${fmtNum(D)}x${fmtNum(H)}mm-spad${fmtNum(bleed)}mm-300dpi.${ext}`;
}

export function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
