/**
 * KartonStudio - Interactive 2D CAD SVG Viewport
 * Supports smooth pan, mouse-wheel zoom, mm drafting grid, print sheet frame,
 * panel labels, and live technical dimensions.
 */

import { evaluateSheetFit, formatDim, fmtNum } from './dieline.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (text !== null) node.textContent = text;
  return node;
}

export class Dieline2DViewer {
  constructor(container) {
    this.container = container;
    this.svg = el('svg', {
      class: 'cad-svg',
      width: '100%',
      height: '100%',
      role: 'img',
      'aria-label': 'Podgląd 2D wykrojnika kartonu',
    });
    this.container.appendChild(this.svg);

    this.viewBox = { x: -40, y: -60, w: 320, h: 260 };
    this.baseBounds = null;
    this.isDragging = false;
    this.dragStart = { x: 0, y: 0, vx: 0, vy: 0 };
    this.hasUserPanned = false;
    this.lastGeomKey = '';

    this.bindInteractions();
  }

  bindInteractions() {
    this.svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this.isDragging = true;
      this.svg.setPointerCapture(e.pointerId);
      this.dragStart = {
        x: e.clientX,
        y: e.clientY,
        vx: this.viewBox.x,
        vy: this.viewBox.y,
      };
      this.svg.style.cursor = 'grabbing';
    });

    this.svg.addEventListener('pointermove', (e) => {
      if (!this.isDragging) return;
      const rect = this.svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const scale = Math.max(this.viewBox.w / rect.width, this.viewBox.h / rect.height);
      const dx = (e.clientX - this.dragStart.x) * scale;
      const dy = (e.clientY - this.dragStart.y) * scale;
      this.viewBox.x = this.dragStart.vx - dx;
      this.viewBox.y = this.dragStart.vy - dy;
      this.hasUserPanned = true;
      this.applyViewBox();
    });

    const endDrag = () => {
      this.isDragging = false;
      this.svg.style.cursor = 'grab';
    };
    this.svg.addEventListener('pointerup', endDrag);
    this.svg.addEventListener('pointercancel', endDrag);

    this.svg.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY > 0 ? 1.12 : 0.89;
        const rect = this.svg.getBoundingClientRect();
        const mx = (e.clientX - rect.left) / rect.width;
        const my = (e.clientY - rect.top) / rect.height;
        this.zoomAt(factor, mx, my);
      },
      { passive: false }
    );
  }

  zoomAt(factor, relX = 0.5, relY = 0.5) {
    const newW = Math.max(30, Math.min(3500, this.viewBox.w * factor));
    const newH = Math.max(30, Math.min(3500, this.viewBox.h * factor));
    const actualFactorX = newW / this.viewBox.w;
    const actualFactorY = newH / this.viewBox.h;
    this.viewBox.x += this.viewBox.w * relX * (1 - actualFactorX);
    this.viewBox.y += this.viewBox.h * relY * (1 - actualFactorY);
    this.viewBox.w = newW;
    this.viewBox.h = newH;
    this.hasUserPanned = true;
    this.applyViewBox();
  }

  zoomIn() {
    this.zoomAt(0.8);
  }

  zoomOut() {
    this.zoomAt(1.25);
  }

  fitToView() {
    if (!this.baseBounds) return;
    const b = this.baseBounds;
    const padX = Math.max(24, b.w * 0.16);
    const padY = Math.max(24, b.h * 0.18);
    this.viewBox = {
      x: b.x - padX,
      y: b.y - padY,
      w: b.w + padX * 2,
      h: b.h + padY * 2,
    };
    this.hasUserPanned = false;
    this.applyViewBox();
  }

  applyViewBox() {
    this.svg.setAttribute(
      'viewBox',
      `${this.viewBox.x.toFixed(2)} ${this.viewBox.y.toFixed(2)} ${this.viewBox.w.toFixed(2)} ${this.viewBox.h.toFixed(2)}`
    );
  }

  render(geometry, config) {
    const { params, cutPolygon, bleedPolygon, internalCuts, creases, panels, trimBounds, fullBounds } = geometry;
    const fit = evaluateSheetFit(geometry, config.sheetId, config.includeCropMarks);

    // Clear SVG
    while (this.svg.firstChild) this.svg.removeChild(this.svg.firstChild);

    // Defs: subtle drafting grid pattern + paper shadow
    const defs = el('defs');
    const gridSmall = el('pattern', { id: 'cad-grid-sm', width: 10, height: 10, patternUnits: 'userSpaceOnUse' });
    gridSmall.appendChild(
      el('path', { d: 'M 10 0 L 0 0 0 10', fill: 'none', stroke: '#dfe4ec', 'stroke-width': 0.25 })
    );
    const gridLarge = el('pattern', { id: 'cad-grid-lg', width: 50, height: 50, patternUnits: 'userSpaceOnUse' });
    gridLarge.appendChild(el('rect', { width: 50, height: 50, fill: 'url(#cad-grid-sm)' }));
    gridLarge.appendChild(
      el('path', { d: 'M 50 0 L 0 0 0 50', fill: 'none', stroke: '#cbd3df', 'stroke-width': 0.45 })
    );
    defs.appendChild(gridSmall);
    defs.appendChild(gridLarge);

    const dropShadow = el('filter', { id: 'sheet-shadow', x: '-8%', y: '-8%', width: '116%', height: '116%' });
    dropShadow.appendChild(el('feDropShadow', { dx: 0, dy: 2.5, stdDeviation: 3.5, 'flood-color': '#0f172a', 'flood-opacity': 0.09 }));
    defs.appendChild(dropShadow);
    this.svg.appendChild(defs);

    // Background drafting grid
    if (config.showGrid) {
      this.svg.appendChild(
        el('rect', { x: -3000, y: -3000, width: 6000, height: 6000, fill: 'url(#cad-grid-lg)' })
      );
    }

    // Optional target print sheet frame behind the dieline
    let frameBounds = {
      x: fullBounds.minX,
      y: fullBounds.minY,
      w: fullBounds.width,
      h: fullBounds.height,
    };

    if (config.showSheetFrame && !fit.isCustomFit) {
      const sheetX = fullBounds.minX + (fullBounds.width - fit.pageWidth) / 2;
      const sheetY = fullBounds.minY + (fullBounds.height - fit.pageHeight) / 2;

      const sheetGroup = el('g', { class: 'sheet-preview' });
      sheetGroup.appendChild(
        el('rect', {
          x: sheetX,
          y: sheetY,
          width: fit.pageWidth,
          height: fit.pageHeight,
          fill: '#ffffff',
          stroke: fit.fits ? '#94a3b8' : '#ef4444',
          'stroke-width': fit.fits ? 0.5 : 0.85,
          'stroke-dasharray': fit.fits ? 'none' : '3 2',
          filter: 'url(#sheet-shadow)',
        })
      );

      // Sheet corner label
      const sheetLabel = `${fit.sheet.id} (${fit.pageWidth} × ${fit.pageHeight} mm, ${fit.orientation})${fit.fits ? '' : ' (za mały arkusz)'}`;
      sheetGroup.appendChild(
        el(
          'text',
          {
            x: sheetX + 4,
            y: sheetY + 6,
            fill: fit.fits ? '#64748b' : '#dc2626',
            'font-size': Math.max(3.5, Math.min(5.5, fit.pageWidth * 0.018)),
            'font-family': 'IBM Plex Sans, sans-serif',
            'font-weight': 500,
          },
          sheetLabel
        )
      );
      this.svg.appendChild(sheetGroup);

      frameBounds = {
        x: Math.min(frameBounds.x, sheetX),
        y: Math.min(frameBounds.y, sheetY),
        w: Math.max(frameBounds.x + frameBounds.w, sheetX + fit.pageWidth) - Math.min(frameBounds.x, sheetX),
        h: Math.max(frameBounds.y + frameBounds.h, sheetY + fit.pageHeight) - Math.min(frameBounds.y, sheetY),
      };
    }

    // Subtle paper fill inside the bleed/cut shape so the carton reads clearly
    const fillGroup = el('g', { class: 'carton-fill' });
    if (bleedPolygon.length > 2 && config.showBleed) {
      fillGroup.appendChild(
        el('polygon', {
          points: bleedPolygon.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' '),
          fill: '#eef6ff',
          'fill-opacity': 0.55,
        })
      );
    }
    fillGroup.appendChild(
      el('polygon', {
        points: cutPolygon.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' '),
        fill: '#ffffff',
        'fill-opacity': 0.96,
      })
    );
    this.svg.appendChild(fillGroup);

    // Layer 1: Bleed outline
    if (config.showBleed && bleedPolygon.length > 2) {
      const bleedW = Math.max(0.35, Number(config.bleedWidth) || 0.25);
      this.svg.appendChild(
        el('polygon', {
          points: bleedPolygon.map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).join(' '),
          fill: 'none',
          stroke: config.bleedColor,
          'stroke-width': bleedW,
          'stroke-linejoin': 'round',
        })
      );
    }

    // Layer 2: Crease / fold lines (dashed)
    if (config.showCrease) {
      const creaseW = Math.max(0.35, Number(config.creaseWidth) || 0.25);
      const dash = Number(config.creaseDash) || 2.5;
      const gap = Number(config.creaseGap) || 1.8;
      const creaseGroup = el('g', {
        fill: 'none',
        stroke: config.creaseColor,
        'stroke-width': creaseW,
        'stroke-dasharray': `${dash} ${gap}`,
        'stroke-linecap': 'round',
      });
      for (const s of creases) {
        creaseGroup.appendChild(el('line', { x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2 }));
      }
      this.svg.appendChild(creaseGroup);
    }

    // Layer 3: Cut lines (outer perimeter + slit-lock cuts)
    if (config.showCut) {
      const cutW = Math.max(0.4, Number(config.cutWidth) || 0.25);
      const cutGroup = el('g', {
        fill: 'none',
        stroke: config.cutColor,
        'stroke-width': cutW,
        'stroke-linejoin': 'round',
        'stroke-linecap': 'round',
      });
      cutGroup.appendChild(
        el('polygon', {
          points: cutPolygon.map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).join(' '),
        })
      );
      for (const poly of internalCuts) {
        const d = poly.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(3)},${p.y.toFixed(3)}`).join(' ');
        cutGroup.appendChild(el('path', { d }));
      }
      this.svg.appendChild(cutGroup);
    }

    // Optional Panel Labels
    if (config.showPanelLabels) {
      const labelGroup = el('g', {
        'font-family': 'IBM Plex Sans, sans-serif',
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        'pointer-events': 'none',
      });
      for (const p of panels) {
        const minSide = Math.min(p.w, p.h);
        if (minSide < 9) continue;
        const fontSize = Math.max(2.6, Math.min(5.2, minSide * 0.16));
        const g = el('g', {
          transform: p.rotated
            ? `translate(${p.cx.toFixed(2)}, ${p.cy.toFixed(2)}) rotate(-90)`
            : `translate(${p.cx.toFixed(2)}, ${p.cy.toFixed(2)})`,
        });
        g.appendChild(
          el('text', { x: 0, y: minSide > 22 ? -fontSize * 0.55 : 0, fill: '#334155', 'font-size': fontSize, 'font-weight': 600 }, p.label)
        );
        if (minSide > 22) {
          g.appendChild(
            el('text', { x: 0, y: fontSize * 0.72, fill: '#64748b', 'font-size': fontSize * 0.76, 'font-weight': 400 }, p.sub)
          );
        }
        labelGroup.appendChild(g);
      }
      this.svg.appendChild(labelGroup);
    }

    // Optional Live Technical Dimensions
    if (config.showDimensions) {
      this.drawDimensions(geometry, config);
    }

    // Auto-fit when box size / sheet preset changes significantly
    this.baseBounds = frameBounds;
    const geomKey = `${params.W}|${params.D}|${params.H}|${params.bleed}|${config.sheetId}|${config.showSheetFrame}`;
    if (!this.hasUserPanned || this.lastGeomKey !== geomKey) {
      this.fitToView();
      this.lastGeomKey = geomKey;
    } else {
      this.applyViewBox();
    }
  }

  drawDimensions(geometry, config) {
    const { coords, trimBounds, fullBounds, params } = geometry;
    const u = config.unit;
    const g = el('g', {
      class: 'cad-dimensions',
      'font-family': 'IBM Plex Sans, sans-serif',
      'pointer-events': 'none',
    });

    const scaleBase = Math.max(trimBounds.width, trimBounds.height);
    const fs = Math.max(3.2, Math.min(5.2, scaleBase * 0.02));
    const dimColor = '#475569';
    const dimAccent = '#0f52ba';
    const tick = fs * 0.4;

    const drawHDim = (x1, x2, y, text, color = dimColor, extFromY = null) => {
      if (extFromY !== null) {
        g.appendChild(el('line', { x1, y1: extFromY, x2: x1, y2: y, stroke: color, 'stroke-width': 0.25, 'stroke-opacity': 0.45 }));
        g.appendChild(el('line', { x1: x2, y1: extFromY, x2, y2: y, stroke: color, 'stroke-width': 0.25, 'stroke-opacity': 0.45 }));
      }
      g.appendChild(el('line', { x1, y1: y, x2, y2: y, stroke: color, 'stroke-width': 0.35 }));
      g.appendChild(el('line', { x1, y1: y - tick, x2: x1, y2: y + tick, stroke: color, 'stroke-width': 0.4 }));
      g.appendChild(el('line', { x1: x2, y1: y - tick, x2, y2: y + tick, stroke: color, 'stroke-width': 0.4 }));
      const cx = (x1 + x2) / 2;
      g.appendChild(
        el('text', { x: cx, y: y - fs * 0.45, fill: color, 'font-size': fs, 'font-weight': 600, 'text-anchor': 'middle' }, text)
      );
    };

    const drawVDim = (y1, y2, x, text, color = dimColor, extFromX = null) => {
      if (extFromX !== null) {
        g.appendChild(el('line', { x1: extFromX, y1, x2: x, y2: y1, stroke: color, 'stroke-width': 0.25, 'stroke-opacity': 0.45 }));
        g.appendChild(el('line', { x1: extFromX, y1: y2, x2: x, y2, stroke: color, 'stroke-width': 0.25, 'stroke-opacity': 0.45 }));
      }
      g.appendChild(el('line', { x1: x, y1, x2: x, y2, stroke: color, 'stroke-width': 0.35 }));
      g.appendChild(el('line', { x1: x - tick, y1, x2: x + tick, y2: y1, stroke: color, 'stroke-width': 0.4 }));
      g.appendChild(el('line', { x1: x - tick, y1: y2, x2: x + tick, y2, stroke: color, 'stroke-width': 0.4 }));
      const cy = (y1 + y2) / 2;
      g.appendChild(
        el(
          'text',
          {
            x: x - fs * 0.55,
            y: cy,
            fill: color,
            'font-size': fs,
            'font-weight': 600,
            'text-anchor': 'middle',
            transform: `rotate(-90 ${(x - fs * 0.55).toFixed(2)} ${cy.toFixed(2)})`,
          },
          text
        )
      );
    };

    // Total width across top (with bleed if enabled)
    const topY = fullBounds.minY - fs * 2.1;
    const totalWText =
      params.bleed > 0 && config.showBleed
        ? `Szerokość ze spadem: ${formatDim(fullBounds.width, u)} (netto ${formatDim(trimBounds.width, u)})`
        : `Szerokość całkowita: ${formatDim(trimBounds.width, u)}`;
    drawHDim(
      config.showBleed ? fullBounds.minX : trimBounds.minX,
      config.showBleed ? fullBounds.maxX : trimBounds.maxX,
      topY,
      totalWText,
      dimAccent,
      fullBounds.minY
    );

    // Total height along left side
    const leftX = fullBounds.minX - fs * 2.2;
    drawVDim(
      config.showBleed ? fullBounds.minY : trimBounds.minY,
      config.showBleed ? fullBounds.maxY : trimBounds.maxY,
      leftX,
      `Wysokość: ${formatDim(config.showBleed ? fullBounds.height : trimBounds.height, u)}`,
      dimAccent,
      fullBounds.minX
    );

    // Box height H along right side (outside glue flap)
    const rightX = fullBounds.maxX + fs * 2.0;
    drawVDim(0, params.H, rightX, `H = ${formatDim(params.H, u)}`, dimColor, coords.x5);

    // Individual panel widths along bottom
    const botY = fullBounds.maxY + fs * 2.4;
    drawHDim(coords.x0, coords.x1, botY, `D: ${fmtNum(u === 'cm' ? params.D / 10 : params.D)}`, dimColor);
    drawHDim(coords.x1, coords.x2, botY, `W: ${fmtNum(u === 'cm' ? params.W / 10 : params.W)}`, dimColor);
    drawHDim(coords.x2, coords.x3, botY, `D: ${fmtNum(u === 'cm' ? params.D / 10 : params.D)}`, dimColor);
    drawHDim(coords.x3, coords.x4, botY, `W: ${fmtNum(u === 'cm' ? params.W / 10 : params.W)}`, dimColor);
    drawHDim(coords.x4, coords.x5, botY, `G: ${fmtNum(u === 'cm' ? params.glueWidth / 10 : params.glueWidth)}`, dimColor);

    this.svg.appendChild(g);
  }
}
