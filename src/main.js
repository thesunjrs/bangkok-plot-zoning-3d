import './style.css';
import {
  ZONE_PRESETS,
  calcZoning,
  formatOneDecimal,
  getSamplePlot,
} from './calc.js';
import { createMapView } from './map.js';
import { createScene3D } from './scene3d.js';

// Single source of truth state matching the addendum contract
const state = {
  polygonLatLngs: getSamplePlot(),
  zone: 'mid-rise',
  roadWidth: 12,
  buildingType: 'mixed',
  far: 4,
  osr: 10,
  setbacks: {
    front: 6,
    side: 3,
    rear: 3,
  },
  maxHeight: '',
};

// UI-only selection state
let selectedDesignId = 'B';
let wasSelfIntersecting = false;

// DOM references
const el = {
  zonePreset: document.getElementById('zone-preset'),
  roadWidth: document.getElementById('road-width'),
  buildingType: document.getElementById('building-type'),
  far: document.getElementById('input-far'),
  osr: document.getElementById('input-osr'),
  setbackFront: document.getElementById('setback-front'),
  setbackSide: document.getElementById('setback-side'),
  setbackRear: document.getElementById('setback-rear'),
  maxHeight: document.getElementById('max-height'),
  inputHint: document.getElementById('input-hint'),

  inlineWarnings: document.getElementById('inline-warnings'),
  resultsEmpty: document.getElementById('results-empty'),
  resultsGrid: document.getElementById('results-grid'),
  resultsStatus: document.getElementById('results-status'),
  resPlotArea: document.getElementById('res-plot-area'),
  resMaxGfa: document.getElementById('res-max-gfa'),
  resOsr: document.getElementById('res-osr'),
  resEnvelopeArea: document.getElementById('res-envelope-area'),
  resMaxFootprint: document.getElementById('res-max-footprint'),
  resHeightLimit: document.getElementById('res-height-limit'),
  resBindingRule: document.getElementById('res-binding-rule'),
  resMaxFloors: document.getElementById('res-max-floors'),
  resFloorHeightNote: document.getElementById('res-floor-height-note'),

  designCards: document.getElementById('design-cards'),

  btnDraw: document.getElementById('btn-draw'),
  btnUndo: document.getElementById('btn-undo'),
  btnClear: document.getElementById('btn-clear'),
  btnReset: document.getElementById('btn-reset'),
  mapAreaReadout: document.getElementById('map-area-readout'),
  mapHint: document.getElementById('map-hint'),
  mapContainer: document.getElementById('leaflet-map'),

  threeContainer: document.getElementById('three-container'),
  overlayDesignName: document.getElementById('overlay-design-name'),
  overlayUtilisation: document.getElementById('overlay-utilisation'),
  overlayFloors: document.getElementById('overlay-floors'),
  overlayHeight: document.getElementById('overlay-height'),
  overlayGfa: document.getElementById('overlay-gfa'),
};

function setHint(message, mode = 'normal') {
  el.mapHint.textContent = message;
  el.mapHint.classList.remove('is-drawing', 'is-warning', 'is-error');
  if (mode === 'drawing') el.mapHint.classList.add('is-drawing');
  if (mode === 'warning') el.mapHint.classList.add('is-warning');
  if (mode === 'error') el.mapHint.classList.add('is-error');
}

// Initialize Leaflet map and Three.js scene
const mapView = createMapView(el.mapContainer, {
  onPlotChange(nextLatLngs) {
    state.polygonLatLngs = nextLatLngs;
    render();
  },
  onDrawModeChange(isDrawing) {
    el.btnDraw.textContent = isDrawing ? 'Finish drawing' : 'Draw new plot';
    el.btnDraw.classList.toggle('is-active', isDrawing);
  },
  onHint: setHint,
});

const scene3D = createScene3D(el.threeContainer);

function renderWarnings(calc) {
  const warnings = Array.isArray(calc.warnings) ? calc.warnings : [];

  // Show clamped-input warnings directly under inputs
  const clampWarnings = warnings.filter((msg) => /clamped|negative|invalid|ignored/i.test(msg));
  if (clampWarnings.length > 0) {
    el.inputHint.hidden = false;
    el.inputHint.textContent = clampWarnings.join(' ');
  } else {
    el.inputHint.hidden = true;
    el.inputHint.textContent = '';
  }

  // Show all active warnings in the Zoning Results alert container
  if (warnings.length === 0) {
    el.inlineWarnings.hidden = true;
    el.inlineWarnings.innerHTML = '';
    return;
  }

  const frag = document.createDocumentFragment();
  for (const msg of warnings) {
    const item = document.createElement('div');
    const isError = /self-intersecting|exceeds|lower than 1 floor|no buildable envelope/i.test(msg);
    item.className = `warning-item${isError ? ' is-error' : ''}`;
    item.textContent = msg;
    frag.appendChild(item);
  }
  el.inlineWarnings.innerHTML = '';
  el.inlineWarnings.appendChild(frag);
  el.inlineWarnings.hidden = false;
}

function renderResults(calc) {
  el.btnUndo.disabled = state.polygonLatLngs.length === 0;

  if (!calc.valid) {
    el.mapAreaReadout.textContent =
      state.polygonLatLngs.length > 0 ? `${state.polygonLatLngs.length}/3 pts` : '—';
    el.resultsEmpty.hidden = false;
    el.resultsGrid.hidden = true;
    el.resultsStatus.textContent = 'Needs 3+ pts';
    return;
  }

  el.resultsEmpty.hidden = true;
  el.resultsGrid.hidden = false;
  el.resultsStatus.textContent = calc.isSelfIntersecting ? 'Self-intersecting' : 'Live';

  const areaText = `${formatOneDecimal(calc.plotArea)} m²`;
  el.mapAreaReadout.textContent = areaText;
  el.resPlotArea.textContent = areaText;
  el.resMaxGfa.textContent = `${formatOneDecimal(calc.maxGFA)} m²`;
  el.resOsr.textContent = `${formatOneDecimal(calc.requiredOpenSpace)} m²`;
  el.resEnvelopeArea.textContent = `${formatOneDecimal(calc.envelopeArea)} m²`;
  el.resMaxFootprint.textContent = `${formatOneDecimal(calc.maxFootprint)} m²`;
  el.resHeightLimit.textContent = `${formatOneDecimal(calc.heightLimit)} m`;
  el.resBindingRule.textContent = `Binding: ${calc.bindingHeightRule}`;
  el.resMaxFloors.textContent = `${calc.maxFloors} floors`;
  el.resFloorHeightNote.textContent = `${calc.buildingTypeLabel} floor height: ${formatOneDecimal(calc.floorHeight)} m`;
}

function renderDesignCards(designs) {
  const frag = document.createDocumentFragment();

  for (const d of designs) {
    const isSelected = d.id === selectedDesignId;
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `design-card${isSelected ? ' is-selected' : ''}`;
    card.setAttribute('aria-pressed', String(isSelected));
    card.dataset.designId = d.id;

    const pctLabel = `${Math.round(d.ratio * 100)}% max fp`;

    const checksHtml = d.valid
      ? d.checks
          .map(
            (c) => `
            <li class="check-item ${c.pass ? 'is-pass' : 'is-fail'}">
              <span class="check-main">${c.pass ? '✓' : '✕'} ${c.label}</span>
              <span class="check-detail">${c.detail}</span>
            </li>`,
          )
          .join('')
      : `<li class="check-item is-fail"><span class="check-main">No valid plot yet</span><span class="check-detail">Min 3 points</span></li>`;

    card.innerHTML = `
      <div class="design-card-head">
        <div class="design-title-wrap">
          <span class="design-swatch" style="background:${d.accentHex}"></span>
          <span class="design-title">${d.name}</span>
          <span class="design-ratio">(${pctLabel})</span>
        </div>
        <span class="design-util-badge">${d.valid ? `${formatOneDecimal(d.utilisation)}% GFA` : '—'}</span>
      </div>
      <div class="design-stats-grid">
        <div>
          <span class="dstat-label">Footprint</span>
          <span class="dstat-val">${d.valid ? `${formatOneDecimal(d.footprint)} m²` : '—'}</span>
        </div>
        <div>
          <span class="dstat-label">Floors</span>
          <span class="dstat-val">${d.valid ? d.floors : '—'}</span>
        </div>
        <div>
          <span class="dstat-label">Height</span>
          <span class="dstat-val">${d.valid ? `${formatOneDecimal(d.height)} m` : '—'}</span>
        </div>
        <div>
          <span class="dstat-label">GFA</span>
          <span class="dstat-val">${d.valid ? `${formatOneDecimal(d.gfa)} m²` : '—'}</span>
        </div>
        <div>
          <span class="dstat-label">Open space</span>
          <span class="dstat-val">${d.valid ? `${formatOneDecimal(d.openSpaceLeft)} m²` : '—'}</span>
        </div>
        <div>
          <span class="dstat-label">Status</span>
          <span class="dstat-val">${d.valid ? (d.allPass ? 'All pass' : 'Check fail') : '—'}</span>
        </div>
      </div>
      <ul class="checklist">${checksHtml}</ul>
    `;

    card.addEventListener('click', () => {
      selectedDesignId = d.id;
      render();
    });

    frag.appendChild(card);
  }

  el.designCards.innerHTML = '';
  el.designCards.appendChild(frag);
}

function renderOverlay(selectedDesign, calc) {
  if (!selectedDesign || !selectedDesign.valid) {
    el.overlayDesignName.textContent = 'No plot drawn';
    el.overlayUtilisation.textContent = '—';
    el.overlayFloors.textContent = '—';
    el.overlayHeight.textContent = '—';
    el.overlayGfa.textContent = '—';
    return;
  }

  if (calc.isSelfIntersecting) {
    el.overlayDesignName.textContent = 'Self-intersecting plot';
    el.overlayUtilisation.textContent = 'Fix edges';
    el.overlayFloors.textContent = '—';
    el.overlayHeight.textContent = '—';
    el.overlayGfa.textContent = '—';
    return;
  }

  el.overlayDesignName.textContent = selectedDesign.name;
  el.overlayUtilisation.textContent = `${formatOneDecimal(selectedDesign.utilisation)}% GFA`;
  el.overlayFloors.textContent = `${selectedDesign.floors}`;
  el.overlayHeight.textContent = `${formatOneDecimal(selectedDesign.height)} m`;
  el.overlayGfa.textContent = `${formatOneDecimal(selectedDesign.gfa)} m²`;
}

// Single unidirectional render pass: state -> calcZoning -> UI + Map + 3D
function render() {
  const calc = calcZoning(state);
  const selectedDesign =
    calc.designs.find((d) => d.id === selectedDesignId) || calc.designs[0];

  renderWarnings(calc);
  renderResults(calc);
  renderDesignCards(calc.designs);
  renderOverlay(selectedDesign, calc);

  mapView.setPlotStyle({ selfIntersecting: calc.isSelfIntersecting });
  mapView.setEnvelope(calc.isSelfIntersecting ? [] : calc.envelopeLatLngs);
  if (calc.isSelfIntersecting) {
    setHint('Self-intersecting polygon detected: edges cross. Drag markers to fix.', 'error');
    wasSelfIntersecting = true;
  } else if (wasSelfIntersecting) {
    wasSelfIntersecting = false;
    if (mapView.isDrawingMode()) {
      setHint(
        `Draw mode active (${state.polygonLatLngs.length} points). Click to add more or click "Finish drawing".`,
        'drawing',
      );
    } else if (state.polygonLatLngs.length >= 3) {
      setHint('Drag markers to edit plot. Right-click a marker to delete (min 3 points).', 'normal');
    }
  }

  scene3D.update(calc, selectedDesign);
}

// Wire form inputs (mutate state -> render)
el.zonePreset.addEventListener('change', () => {
  const presetKey = el.zonePreset.value;
  state.zone = presetKey;
  const preset = ZONE_PRESETS[presetKey];
  if (preset && presetKey !== 'custom') {
    state.far = preset.far;
    state.osr = preset.osr;
    el.far.value = String(preset.far);
    el.osr.value = String(preset.osr);
  }
  render();
});

function bindTopLevelInput(inputEl, key, { switchPresetToCustom = false } = {}) {
  inputEl.addEventListener('input', () => {
    state[key] = inputEl.value;
    if (switchPresetToCustom && state.zone !== 'custom') {
      state.zone = 'custom';
      el.zonePreset.value = 'custom';
    }
    render();
  });
}

function bindSetbackInput(inputEl, edge) {
  inputEl.addEventListener('input', () => {
    state.setbacks[edge] = inputEl.value;
    render();
  });
}

bindTopLevelInput(el.roadWidth, 'roadWidth');
bindTopLevelInput(el.far, 'far', { switchPresetToCustom: true });
bindTopLevelInput(el.osr, 'osr', { switchPresetToCustom: true });
bindSetbackInput(el.setbackFront, 'front');
bindSetbackInput(el.setbackSide, 'side');
bindSetbackInput(el.setbackRear, 'rear');
bindTopLevelInput(el.maxHeight, 'maxHeight');

el.buildingType.addEventListener('change', () => {
  state.buildingType = el.buildingType.value;
  render();
});

// Wire map toolbar buttons
el.btnDraw.addEventListener('click', () => {
  if (mapView.isDrawingMode()) {
    mapView.setDrawingMode(false);
  } else {
    mapView.setDrawingMode(true, { resetPoints: true });
  }
});

el.btnUndo.addEventListener('click', () => {
  mapView.undoPoint();
});

el.btnClear.addEventListener('click', () => {
  mapView.clear();
});

el.btnReset.addEventListener('click', () => {
  mapView.setDrawingMode(false);
  const sample = getSamplePlot();
  state.polygonLatLngs = sample;
  mapView.setPoints(sample, { fit: true });
  setHint('Sample 40 m × 30 m plot loaded. Drag markers to edit or right-click to delete.', 'normal');
  render();
});

// Initial load: sample plot centered near Sukhumvit
mapView.setPoints(state.polygonLatLngs, { fit: true });
render();
