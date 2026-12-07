/**
 * KartonStudio - Main Application Controller
 */

import {
  DEFAULT_CONFIG,
  BOX_PRESETS,
  buildDieline,
  evaluateSheetFit,
  formatDim,
  MM_PER_INCH,
  DPI_PRINT,
} from './dieline.js';
import {
  generatePDFBytes,
  generateEPSString,
  generateSVGString,
  generatePNG300Blob,
  buildFilename,
  triggerDownload,
  computeExportLayout,
} from './exporters.js';
import { Dieline2DViewer } from './viewer2d.js';
import { Box3DViewer } from './viewer3d.js';

const state = { ...DEFAULT_CONFIG };
let currentGeometry = null;
let viewer2d = null;
let viewer3d = null;
let toastTimer = null;

// Fields that convert between mm and cm when the user toggles unit
const UNIT_FIELDS = [
  { id: 'input-width', key: 'width', minMm: 15, maxMm: 500, stepMm: 1, stepCm: 0.1 },
  { id: 'input-depth', key: 'depth', minMm: 12, maxMm: 400, stepMm: 1, stepCm: 0.1 },
  { id: 'input-height', key: 'height', minMm: 20, maxMm: 600, stepMm: 1, stepCm: 0.1 },
  { id: 'input-bleed', key: 'bleed', minMm: 0, maxMm: 20, stepMm: 0.5, stepCm: 0.1 },
  { id: 'input-glue', key: 'glueWidth', minMm: 6, maxMm: 45, stepMm: 1, stepCm: 0.1 },
  { id: 'input-dust', key: 'dustLength', minMm: 8, maxMm: 200, stepMm: 1, stepCm: 0.1 },
  { id: 'input-tuck', key: 'tuckLength', minMm: 8, maxMm: 80, stepMm: 1, stepCm: 0.1 },
  { id: 'input-tuck-bevel', key: 'tuckBevel', minMm: 0, maxMm: 30, stepMm: 0.5, stepCm: 0.1 },
];

const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-visible'), 2800);
}

function mmToDisplay(mmVal) {
  if (state.unit === 'cm') return Number((mmVal / 10).toFixed(2));
  return Number(mmVal.toFixed(1));
}

function displayToMm(val) {
  const num = parseFloat(val);
  if (!Number.isFinite(num)) return null;
  return state.unit === 'cm' ? num * 10 : num;
}

function syncUnitInputs() {
  const isCm = state.unit === 'cm';
  document.querySelectorAll('.unit-tag').forEach((tag) => {
    tag.textContent = state.unit;
  });

  for (const f of UNIT_FIELDS) {
    const input = $(f.id);
    if (!input) continue;
    input.min = isCm ? f.minMm / 10 : f.minMm;
    input.max = isCm ? f.maxMm / 10 : f.maxMm;
    input.step = isCm ? f.stepCm : f.stepMm;
    input.value = mmToDisplay(state[f.key]);
  }
}

function updateLegendAndSpecs() {
  const geom = currentGeometry;
  const u = state.unit;
  const layout = computeExportLayout(geom, state);
  const fit = evaluateSheetFit(geom, state.sheetId, state.includeCropMarks);

  $('spec-trim').textContent = `${formatDim(geom.trimBounds.width, u)} × ${formatDim(geom.trimBounds.height, u)}`;
  $('spec-full').textContent = `${formatDim(geom.fullBounds.width, u)} × ${formatDim(geom.fullBounds.height, u)}`;

  const pxW = Math.round((layout.pageW / MM_PER_INCH) * DPI_PRINT);
  const pxH = Math.round((layout.pageH / MM_PER_INCH) * DPI_PRINT);
  $('spec-dpi').textContent = `${pxW} × ${pxH} px`;

  const fitEl = $('spec-fit');
  if (fit.isCustomFit) {
    fitEl.textContent = `${formatDim(layout.pageW, u)} × ${formatDim(layout.pageH, u)}`;
    fitEl.className = 'status-ok';
  } else if (fit.fits) {
    fitEl.textContent = `Mieści się (${fit.orientation})`;
    fitEl.className = 'status-ok';
  } else {
    fitEl.textContent = `Za duży na ${fit.sheet.id} (eksport dopasuje stronę)`;
    fitEl.className = 'status-warn';
  }

  // Update 2D legend swatches
  $('swatch-cut').style.borderTopColor = state.cutColor;
  $('swatch-crease').style.borderTopColor = state.creaseColor;
  $('swatch-bleed').style.borderTopColor = state.bleedColor;
  $('legend-cut').classList.toggle('is-off', !state.showCut);
  $('legend-crease').classList.toggle('is-off', !state.showCrease);
  $('legend-bleed').classList.toggle('is-off', !state.showBleed || geom.params.bleed <= 0);
  $('crease-dash-controls').classList.toggle('is-disabled', !state.showCrease);
}

function updateAll(rebuild3D = true) {
  currentGeometry = buildDieline(state);
  updateLegendAndSpecs();
  if (viewer2d) viewer2d.render(currentGeometry, state);
  if (viewer3d && rebuild3D) viewer3d.rebuild(currentGeometry, state);
}

function applyPreset(presetId) {
  const preset = BOX_PRESETS.find((p) => p.id === presetId);
  if (!preset) return;
  state.width = preset.width;
  state.depth = preset.depth;
  state.height = preset.height;
  state.glueWidth = preset.glueWidth;
  state.tuckLength = preset.tuckLength;
  state.tuckBevel = preset.tuckBevel;
  state.dustLength = preset.dustLength;
  state.closureStyle = preset.closureStyle;

  $('closure-reverse').checked = state.closureStyle === 'reverse';
  $('closure-straight').checked = state.closureStyle === 'straight';
  syncUnitInputs();
  updateAll(true);
}

async function handleExport() {
  const fmt = $('export-format').value;
  const geom = currentGeometry || buildDieline(state);

  try {
    if (fmt === 'pdf') {
      const bytes = generatePDFBytes(geom, state);
      const blob = new Blob([bytes], { type: 'application/pdf' });
      triggerDownload(blob, buildFilename(geom, 'pdf'));
      showToast('Wygenerowano wektorowy plik PDF (skala 1:1, 300 DPI).');
    } else if (fmt === 'eps') {
      const eps = generateEPSString(geom, state);
      const blob = new Blob([eps], { type: 'application/postscript' });
      triggerDownload(blob, buildFilename(geom, 'eps'));
      showToast('Wygenerowano wektorowy plik EPS (EPSF-3.0).');
    } else if (fmt === 'svg') {
      const svg = generateSVGString(geom, state);
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      triggerDownload(blob, buildFilename(geom, 'svg'));
      showToast('Wygenerowano wektorowy plik SVG w skali mm.');
    } else if (fmt === 'png') {
      showToast('Renderowanie obrazu 300 DPI...');
      const blob = await generatePNG300Blob(geom, state);
      triggerDownload(blob, buildFilename(geom, 'png'));
      showToast('Wygenerowano obraz PNG 300 DPI z metadanymi druku.');
    }
  } catch (err) {
    console.error(err);
    showToast('Błąd podczas generowania pliku eksportu.');
  }
}

function bindEvents() {
  // View mode switcher
  document.querySelectorAll('input[name="viewMode"]').forEach((radio) => {
    radio.addEventListener('change', (e) => {
      $('stage-area').dataset.view = e.target.value;
      requestAnimationFrame(() => {
        if (viewer2d) viewer2d.fitToView();
        if (viewer3d) viewer3d.handleResize();
      });
    });
  });

  // Unit switcher (mm / cm)
  document.querySelectorAll('input[name="unit"]').forEach((radio) => {
    radio.addEventListener('change', (e) => {
      state.unit = e.target.value;
      syncUnitInputs();
      updateAll(false);
    });
  });

  // Preset selector
  $('preset-select').addEventListener('change', (e) => {
    if (e.target.value !== 'custom') applyPreset(e.target.value);
  });

  // Dimension inputs (mm/cm aware)
  for (const f of UNIT_FIELDS) {
    const input = $(f.id);
    if (!input) continue;
    input.addEventListener('input', () => {
      const mm = displayToMm(input.value);
      if (mm === null) return;
      state[f.key] = mm;
      if (['width', 'depth', 'height', 'glueWidth', 'tuckLength', 'tuckBevel', 'dustLength'].includes(f.key)) {
        $('preset-select').value = 'custom';
      }
      updateAll(true);
    });
  }

  // Paperboard thickness (always mm)
  $('input-thickness').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v)) {
      state.thickness = v;
      updateAll(true);
    }
  });

  // Closure style
  document.querySelectorAll('input[name="closureStyle"]').forEach((radio) => {
    radio.addEventListener('change', (e) => {
      state.closureStyle = e.target.value;
      $('preset-select').value = 'custom';
      updateAll(true);
    });
  });

  // Slit locks
  $('check-slit-locks').addEventListener('change', (e) => {
    state.slitLocks = e.target.checked;
    updateAll(false);
  });

  // Line toggles, colors, widths, dash
  $('toggle-cut').addEventListener('change', (e) => {
    state.showCut = e.target.checked;
    updateAll(true);
  });
  $('color-cut').addEventListener('input', (e) => {
    state.cutColor = e.target.value;
    updateAll(true);
  });
  $('width-cut').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v)) {
      state.cutWidth = v;
      updateAll(false);
    }
  });

  $('toggle-crease').addEventListener('change', (e) => {
    state.showCrease = e.target.checked;
    updateAll(true);
  });
  $('color-crease').addEventListener('input', (e) => {
    state.creaseColor = e.target.value;
    updateAll(true);
  });
  $('width-crease').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v)) {
      state.creaseWidth = v;
      updateAll(false);
    }
  });
  $('input-dash').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v)) {
      state.creaseDash = v;
      updateAll(true);
    }
  });
  $('input-gap').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v)) {
      state.creaseGap = v;
      updateAll(true);
    }
  });

  $('toggle-bleed').addEventListener('change', (e) => {
    state.showBleed = e.target.checked;
    updateAll(false);
  });
  $('color-bleed').addEventListener('input', (e) => {
    state.bleedColor = e.target.value;
    updateAll(false);
  });
  $('width-bleed').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v)) {
      state.bleedWidth = v;
      updateAll(false);
    }
  });

  // Sheet & print annotations
  $('sheet-select').addEventListener('change', (e) => {
    state.sheetId = e.target.value;
    updateAll(false);
  });
  $('check-crop-marks').addEventListener('change', (e) => {
    state.includeCropMarks = e.target.checked;
    updateAll(false);
  });
  $('check-export-info').addEventListener('change', (e) => {
    state.includeExportInfo = e.target.checked;
    updateAll(false);
  });
  $('check-sheet-frame').addEventListener('change', (e) => {
    state.showSheetFrame = e.target.checked;
    updateAll(false);
  });
  $('check-dims').addEventListener('change', (e) => {
    state.showDimensions = e.target.checked;
    updateAll(false);
  });
  $('check-labels').addEventListener('change', (e) => {
    state.showPanelLabels = e.target.checked;
    updateAll(false);
  });
  $('check-grid').addEventListener('change', (e) => {
    state.showGrid = e.target.checked;
    updateAll(false);
  });

  // 2D Zoom buttons
  $('btn-zoom-in').addEventListener('click', () => viewer2d && viewer2d.zoomIn());
  $('btn-zoom-out').addEventListener('click', () => viewer2d && viewer2d.zoomOut());
  $('btn-zoom-fit').addEventListener('click', () => viewer2d && viewer2d.fitToView());

  // 3D Controls
  const playBtn = $('btn-play-3d');
  const foldSlider = $('slider-fold');
  const foldPct = $('fold-pct');

  const syncPlayBtn = (playing) => {
    playBtn.textContent = playing ? 'Pauza' : 'Animuj';
    playBtn.classList.toggle('is-playing', playing);
  };

  playBtn.addEventListener('click', () => {
    if (!viewer3d) return;
    const playing = viewer3d.togglePlay();
    syncPlayBtn(playing);
  });

  foldSlider.addEventListener('input', (e) => {
    const val = parseFloat(e.target.value) / 100;
    foldPct.textContent = `${Math.round(val * 100)}%`;
    if (viewer3d) {
      viewer3d.pause();
      syncPlayBtn(false);
      viewer3d.setProgress(val);
    }
  });

  $('check-loop-3d').addEventListener('change', (e) => {
    if (viewer3d) viewer3d.loop = e.target.checked;
  });

  $('check-lines-3d').addEventListener('change', (e) => {
    state.showLinesOn3D = e.target.checked;
    if (viewer3d && currentGeometry) viewer3d.rebuild(currentGeometry, state);
  });

  $('select-material').addEventListener('change', (e) => {
    state.materialPreset = e.target.value;
    $('color-box-custom').classList.toggle('hidden', state.materialPreset !== 'custom');
    if (viewer3d && currentGeometry) viewer3d.rebuild(currentGeometry, state);
  });

  $('color-box-custom').addEventListener('input', (e) => {
    state.customBoxColor = e.target.value;
    if (viewer3d && currentGeometry) viewer3d.rebuild(currentGeometry, state);
  });

  $('select-camera').addEventListener('change', (e) => {
    if (viewer3d) viewer3d.setCameraPreset(e.target.value);
  });

  // Export button
  $('btn-export').addEventListener('click', handleExport);

  // Store callback helper
  return { syncPlayBtn, foldSlider, foldPct };
}

function init() {
  const { syncPlayBtn, foldSlider, foldPct } = bindEvents();
  syncUnitInputs();

  viewer2d = new Dieline2DViewer($('viewer-2d-host'));
  viewer3d = new Box3DViewer($('viewer-3d-host'), (progress, playing) => {
    const pct = Math.round(progress * 100);
    foldSlider.value = progress * 100;
    foldPct.textContent = `${pct}%`;
    syncPlayBtn(playing);
  });

  updateAll(true);
}

init();
