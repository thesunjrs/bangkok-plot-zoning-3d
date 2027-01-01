import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  BANGKOK_CENTER,
  getSamplePlot,
  projectToLocalMeters,
  polygonArea,
  hasSelfIntersection,
} from './calc.js';

export { getSamplePlot, projectToLocalMeters, polygonArea, hasSelfIntersection };

const PLOT_STYLE_NORMAL = {
  color: '#1d4e89',
  weight: 2.5,
  dashArray: null,
  fillColor: '#1d4e89',
  fillOpacity: 0.22,
};

const PLOT_STYLE_SELF_INTERSECTING = {
  color: '#c2410c',
  weight: 2.5,
  dashArray: '6 5',
  fillColor: '#dc2626',
  fillOpacity: 0.16,
};

const DRAFT_STYLE = {
  color: '#1d4e89',
  weight: 2,
  dashArray: '6 5',
};

const ENVELOPE_STYLE = {
  color: '#b05a3a',
  weight: 1.75,
  dashArray: '5 4',
  fill: false,
  interactive: false,
};

/**
 * Creates and manages the interactive Leaflet plot drawing / editing map.
 * Only emits raw plot vertex changes and displays externally computed geometry.
 */
export function createMapView(
  containerEl,
  { onPlotChange, onDrawModeChange, onHint } = {},
) {
  const map = L.map(containerEl, {
    center: [BANGKOK_CENTER.lat, BANGKOK_CENTER.lng],
    zoom: 18,
    minZoom: 12,
    maxZoom: 21,
    zoomControl: true,
  });

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 21,
    maxNativeZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);

  const markerLayer = L.layerGroup().addTo(map);
  const plotPolygon = L.polygon([], { ...PLOT_STYLE_NORMAL }).addTo(map);
  const draftPolyline = L.polyline([], { ...DRAFT_STYLE }).addTo(map);
  const envelopePolygon = L.polygon([], { ...ENVELOPE_STYLE }).addTo(map);

  let points = [];
  let isDrawing = false;
  let isSelfIntersecting = false;

  const vertexIcon = L.divIcon({
    className: 'plot-vertex-icon',
    html: '<div class="plot-vertex-dot"></div>',
    iconSize: [14, 14],
    iconAnchor: [7, 7],
  });

  function emitHint(message, level = 'normal') {
    if (typeof onHint === 'function') {
      onHint(message, level);
    }
  }

  function emitChange() {
    if (typeof onPlotChange === 'function') {
      onPlotChange(points.map((p) => ({ lat: p.lat, lng: p.lng })));
    }
  }

  function applyPlotStyle() {
    plotPolygon.setStyle(
      isSelfIntersecting ? PLOT_STYLE_SELF_INTERSECTING : PLOT_STYLE_NORMAL,
    );
  }

  function updateShapesOnly() {
    const latLngTuples = points.map((p) => [p.lat, p.lng]);
    if (points.length >= 3) {
      plotPolygon.setLatLngs(latLngTuples);
      draftPolyline.setLatLngs([]);
    } else {
      plotPolygon.setLatLngs([]);
      draftPolyline.setLatLngs(latLngTuples);
    }
  }

  function rebuildMarkers() {
    markerLayer.clearLayers();
    points.forEach((pt, index) => {
      const marker = L.marker([pt.lat, pt.lng], {
        icon: vertexIcon,
        draggable: true,
        autoPan: true,
      });

      marker.on('drag', (evt) => {
        const next = evt.target.getLatLng();
        points[index] = { lat: next.lat, lng: next.lng };
        updateShapesOnly();
        emitChange();
      });

      marker.on('contextmenu', (evt) => {
        L.DomEvent.stopPropagation(evt);
        L.DomEvent.preventDefault(evt);
        if (!isDrawing && points.length <= 3) {
          emitHint('Minimum 3 points required for a plot polygon.', 'warning');
          return;
        }
        points.splice(index, 1);
        renderAll();
        emitChange();
        if (points.length === 0) {
          envelopePolygon.setLatLngs([]);
          setPlotStyle({ selfIntersecting: false });
          emitHint('All points removed. Click "Draw new plot" or "Reset sample".', 'normal');
        } else if (points.length < 3) {
          setPlotStyle({ selfIntersecting: false });
          emitHint(
            `Added ${points.length} point${points.length === 1 ? '' : 's'}. Minimum 3 points needed.`,
            'drawing',
          );
        } else if (!isDrawing) {
          emitHint(
            'Drag markers to edit plot. Right-click a marker to delete (min 3 points).',
            'normal',
          );
        }
      });

      marker.bindTooltip(`P${index + 1}`, {
        direction: 'top',
        offset: [0, -8],
        opacity: 0.85,
      });

      marker.addTo(markerLayer);
    });
  }

  function renderAll() {
    updateShapesOnly();
    rebuildMarkers();
  }

  function handleMapClick(evt) {
    if (!isDrawing) return;
    points.push({ lat: evt.latlng.lat, lng: evt.latlng.lng });
    renderAll();
    emitChange();
    if (points.length < 3) {
      const remaining = 3 - points.length;
      emitHint(
        `Draw mode active: ${points.length} point${points.length === 1 ? '' : 's'} placed. Click to add ${remaining} more (min 3 points).`,
        'drawing',
      );
    } else {
      emitHint(
        `Draw mode active (${points.length} points). Click to add more, drag to adjust, or click "Finish drawing".`,
        'drawing',
      );
    }
  }

  // Disable browser context menu on vertex markers so right-click deletion feels native.
  function handleContextMenu(evt) {
    if (evt.target && evt.target.closest('.plot-vertex-icon')) {
      evt.preventDefault();
    }
  }

  map.on('click', handleMapClick);
  containerEl.addEventListener('contextmenu', handleContextMenu);

  function setPlotStyle({ selfIntersecting = false } = {}) {
    isSelfIntersecting = Boolean(selfIntersecting);
    applyPlotStyle();
  }

  function setDrawingMode(active, { resetPoints = false } = {}) {
    isDrawing = Boolean(active);
    containerEl.classList.toggle('is-drawing', isDrawing);
    if (resetPoints) {
      points = [];
      envelopePolygon.setLatLngs([]);
      setPlotStyle({ selfIntersecting: false });
      renderAll();
      emitChange();
    }
    if (typeof onDrawModeChange === 'function') {
      onDrawModeChange(isDrawing);
    }
    if (isDrawing) {
      if (points.length < 3) {
        emitHint(
          'Draw mode active: click the map to add vertices (minimum 3 points).',
          'drawing',
        );
      } else {
        emitHint(
          `Draw mode active (${points.length} points). Click to add more or click "Finish drawing".`,
          'drawing',
        );
      }
    } else if (points.length > 0 && points.length < 3) {
      emitHint(
        'Minimum 3 points required to calculate zoning. Click "Draw new plot" to continue.',
        'warning',
      );
    } else if (points.length === 0) {
      emitHint('No plot yet. Click "Draw new plot" or "Reset sample".', 'normal');
    } else {
      emitHint(
        'Drag markers to edit plot. Right-click a marker to delete (min 3 points).',
        'normal',
      );
    }
  }

  function setPoints(newPoints, { fit = false } = {}) {
    points = Array.isArray(newPoints)
      ? newPoints.map((p) => ({ lat: p.lat, lng: p.lng }))
      : [];
    renderAll();
    if (fit && points.length >= 2) {
      const bounds = L.latLngBounds(points.map((p) => [p.lat, p.lng]));
      map.fitBounds(bounds.pad(0.85), { maxZoom: 19, animate: true });
    }
  }

  function undoPoint() {
    if (points.length === 0) return;
    points.pop();
    renderAll();
    emitChange();
    if (points.length === 0) {
      envelopePolygon.setLatLngs([]);
      setPlotStyle({ selfIntersecting: false });
      emitHint('All points removed. Click "Draw new plot" or "Reset sample".', 'normal');
    } else if (points.length < 3) {
      setPlotStyle({ selfIntersecting: false });
      emitHint(
        `${points.length} point${points.length === 1 ? '' : 's'} remaining. Minimum 3 points needed.`,
        'warning',
      );
    } else {
      emitHint('Last point removed. Drag markers to edit or right-click to delete.', 'normal');
    }
  }

  function clear() {
    points = [];
    envelopePolygon.setLatLngs([]);
    setPlotStyle({ selfIntersecting: false });
    setDrawingMode(false);
    renderAll();
    emitChange();
    emitHint(
      'Plot cleared. Click "Draw new plot" to add at least 3 points or "Reset sample".',
      'normal',
    );
  }

  function setEnvelope(envelopeLatLngs) {
    if (Array.isArray(envelopeLatLngs) && envelopeLatLngs.length >= 3) {
      envelopePolygon.setLatLngs(envelopeLatLngs.map((p) => [p.lat, p.lng]));
    } else {
      envelopePolygon.setLatLngs([]);
    }
  }

  function invalidateSize() {
    map.invalidateSize();
  }

  const resizeObserver = new ResizeObserver(() => {
    map.invalidateSize({ animate: false });
  });
  resizeObserver.observe(containerEl);

  return {
    setDrawingMode,
    isDrawingMode: () => isDrawing,
    setPoints,
    undoPoint,
    clear,
    setEnvelope,
    setPlotStyle,
    invalidateSize,
    destroy: () => {
      resizeObserver.disconnect();
      map.off('click', handleMapClick);
      containerEl.removeEventListener('contextmenu', handleContextMenu);
      markerLayer.clearLayers();
      map.remove();
    },
  };
}
