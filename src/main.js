import './style.css';
import { getSamplePlot } from './geometry.js';
import {
  ZONE_PRESETS,
  calculateZoning,
  formatOneDecimal,
  generateDesigns,
} from './zoning.js';
import { createMapView } from './mapView.js';
import { createScene3D } from './scene3d.js';

// Application state
const state = {
  plotLatLngs: getSamplePlot(),
  selectedDesignId: 'B',
  inputs: {
    zonePreset: 'mid-rise',
    roadWidth: 12,
    buildingType: 'mixed',
    far: 4,
    osr: 10,
    setbackFront: 6,
    setbackSide: 3,
    setbackRear: 3,
    maxHeight: '',
  },
};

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
  el.mapHint.classList.remove('is-drawing', 'is-warning');
  if (mode === 'drawing') el.mapHint.classList.add('is-drawing');
  if (mode === 'warning') el.mapHint.classList.add('is-warning');
}

// Initialize Map & 3D scene
const mapView = createMapView(el.mapContainer, {
  onPlotChange(nextLatLngs) {
    state.plotLatLngs = nextLatLngs;
    updateAll();
  },
  onDrawModeChange(isDrawing) {
    el.btnDraw.textContent = isDrawing ? 'Finish drawing' : 'Draw new plot';
    el.btnDraw.classList.toggle('is-active', isDrawing);
  },
  onHint: setHint,
});

const scene3D = createScene3D(el.threeContainer);

// Render results, cards, envelope, and 3D scene
function renderResults(calc) {
  el.btnUndo.disabled = state.plotLatLngs.length === 0;

  if (!calc.valid) {
    el.mapAreaReadout.textContent =
      state.plotLatLngs.length > 0 ? `${state.plotLatLngs.length}/3 pts` : '—';
    el.resultsEmpty.hidden = false;
    el.resultsGrid.hidden = true;
    el.resultsStatus.textContent = 'Needs 3+ pts';
    return;
  }

  el.resultsEmpty.hidden = true;
  el.resultsGrid.hidden = false;
  el.resultsStatus.textContent = 'Live';

  const areaText = `${formatOneDecimal(calc.plotArea)} m²`;
  el.mapAreaReadout.textContent = areaText;
  el.resPlotArea.textContent = areaText;
  el.resMaxGfa.textContent = `${formatOneDecimal(calc.maxGfa)} m²`;
  el.resOsr.textContent = `${formatOneDecimal(calc.requiredOpenSpace)} m²`;
  el.resEnvelopeArea.textContent = `${formatOneDecimal(calc.envelopeArea)} m²`;
  el.resMaxFootprint.textContent = `${formatOneDecimal(calc.maxFootprint)} m²`;
  el.resHeightLimit.textContent = `${formatOneDecimal(calc.heightLimit)} m`;
  el.resBindingRule.textContent = `Binding: ${calc.bindingRuleLabel}`;
  el.resMaxFloors.textContent = `${calc.maxFloors} floors`;
  el.resFloorHeightNote.textContent = `${calc.buildingTypeLabel} floor height: ${formatOneDecimal(calc.floorHeight)} m`;
}

function renderDesignCards(designs) {
  const frag = document.createDocumentFragment();

  for (const d of designs) {
    const isSelected = d.id === state.selectedDesignId;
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
      state.selectedDesignId = d.id;
      updateAll();
    });

    frag.appendChild(card);
  }

  el.designCards.innerHTML = '';
  el.designCards.appendChild(frag);
}

function renderOverlay(selectedDesign) {
  if (!selectedDesign || !selectedDesign.valid) {
    el.overlayDesignName.textContent = 'No plot drawn';
    el.overlayUtilisation.textContent = '—';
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

function updateAll() {
  const calc = calculateZoning(state.plotLatLngs, state.inputs);
  const designs = generateDesigns(calc);
  const selectedDesign =
    designs.find((d) => d.id === state.selectedDesignId) || designs[0];

  renderResults(calc);
  renderDesignCards(designs);
  renderOverlay(selectedDesign);
  mapView.setEnvelope(calc.envelopeLatLngs);
  scene3D.update(calc, selectedDesign);
}

// Wire form inputs
el.zonePreset.addEventListener('change', () => {
  const presetKey = el.zonePreset.value;
  state.inputs.zonePreset = presetKey;
  const preset = ZONE_PRESETS[presetKey];
  if (preset && presetKey !== 'custom') {
    state.inputs.far = preset.far;
    state.inputs.osr = preset.osr;
    el.far.value = String(preset.far);
    el.osr.value = String(preset.osr);
  }
  updateAll();
});

function bindNumericInput(inputEl, key, { switchPresetToCustom = false } = {}) {
  inputEl.addEventListener('input', () => {
    state.inputs[key] = inputEl.value;
    if (switchPresetToCustom && state.inputs.zonePreset !== 'custom') {
      state.inputs.zonePreset = 'custom';
      el.zonePreset.value = 'custom';
    }
    updateAll();
  });
}

bindNumericInput(el.roadWidth, 'roadWidth');
bindNumericInput(el.far, 'far', { switchPresetToCustom: true });
bindNumericInput(el.osr, 'osr', { switchPresetToCustom: true });
bindNumericInput(el.setbackFront, 'setbackFront');
bindNumericInput(el.setbackSide, 'setbackSide');
bindNumericInput(el.setbackRear, 'setbackRear');
bindNumericInput(el.maxHeight, 'maxHeight');

el.buildingType.addEventListener('change', () => {
  state.inputs.buildingType = el.buildingType.value;
  updateAll();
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
  state.plotLatLngs = sample;
  mapView.setPoints(sample, { fit: true });
  setHint('Sample 40 m × 30 m plot loaded. Drag markers to edit or right-click to delete.', 'normal');
  updateAll();
});

// Initial load: sample plot centered near Sukhumvit so everything renders immediately
mapView.setPoints(state.plotLatLngs, { fit: true });
updateAll();
