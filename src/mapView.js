import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { BANGKOK_CENTER } from './geometry.js';

/**
 * Creates and manages the interactive Leaflet plot drawing / editing map.
 */
export function createMapView(containerEl, { onPlotChange, onDrawModeChange, onHint }) {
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

  const plotPolygon = L.polygon([], {
    color: '#1d4e89',
    weight: 2.5,
    fillColor: '#1d4e89',
    fillOpacity: 0.22,
  }).addTo(map);

  const draftPolyline = L.polyline([], {
    color: '#1d4e89',
    weight: 2,
    dashArray: '6 5',
  }).addTo(map);

  const envelopePolygon = L.polygon([], {
    color: '#b05a3a',
    weight: 1.75,
    dashArray: '5 4',
    fill: false,
    interactive: false,
  }).addTo(map);

  let points = [];
  let isDrawing = false;
  let markers = [];

  const vertexIcon = L.divIcon({
    className: 'plot-vertex-icon',
    html: '<div class="plot-vertex-dot"></div>',
    iconSize: [14, 14],
    iconAnchor: [7, 7],
  });

  function emitChange() {
    onPlotChange(points.map((p) => ({ lat: p.lat, lng: p.lng })));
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
    markers = points.map((pt, index) => {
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
          onHint('Minimum 3 points required for a plot polygon.', 'warning');
          return;
        }
        points.splice(index, 1);
        renderAll();
        emitChange();
        if (points.length < 3 && points.length > 0) {
          onHint(`Added ${points.length} point${points.length === 1 ? '' : 's'}. Minimum 3 points needed.`, 'drawing');
        } else if (!isDrawing) {
          onHint('Drag markers to edit plot. Right-click a marker to delete (min 3 points).', 'normal');
        }
      });

      marker.bindTooltip(`P${index + 1}`, {
        direction: 'top',
        offset: [0, -8],
        opacity: 0.85,
      });

      marker.addTo(markerLayer);
      return marker;
    });
  }

  function renderAll() {
    updateShapesOnly();
    rebuildMarkers();
  }

  map.on('click', (evt) => {
    if (!isDrawing) return;
    points.push({ lat: evt.latlng.lat, lng: evt.latlng.lng });
    renderAll();
    emitChange();
    if (points.length < 3) {
      const remaining = 3 - points.length;
      onHint(
        `Draw mode active: ${points.length} point${points.length === 1 ? '' : 's'} placed. Click to add ${remaining} more (min 3 points).`,
        'drawing',
      );
    } else {
      onHint(
        `Draw mode active (${points.length} points). Click to add more, drag to adjust, or click "Finish drawing".`,
        'drawing',
      );
    }
  });

  // Disable browser context menu on map container so right-clicking markers feels native
  containerEl.addEventListener('contextmenu', (evt) => {
    if (evt.target.closest('.plot-vertex-icon')) {
      evt.preventDefault();
    }
  });

  function setDrawingMode(active, { resetPoints = false } = {}) {
    isDrawing = Boolean(active);
    containerEl.classList.toggle('is-drawing', isDrawing);
    if (resetPoints) {
      points = [];
      envelopePolygon.setLatLngs([]);
      renderAll();
      emitChange();
    }
    onDrawModeChange(isDrawing);
    if (isDrawing) {
      if (points.length < 3) {
        onHint(
          'Draw mode active: click the map to add vertices (minimum 3 points).',
          'drawing',
        );
      } else {
        onHint(
          `Draw mode active (${points.length} points). Click to add more or click "Finish drawing".`,
          'drawing',
        );
      }
    } else {
      if (points.length > 0 && points.length < 3) {
        onHint('Minimum 3 points required to calculate zoning. Click "Draw new plot" to continue.', 'warning');
      } else if (points.length === 0) {
        onHint('No plot yet. Click "Draw new plot" or "Reset sample".', 'normal');
      } else {
        onHint('Drag markers to edit plot. Right-click a marker to delete (min 3 points).', 'normal');
      }
    }
  }

  function setPoints(newPoints, { fit = false } = {}) {
    points = newPoints.map((p) => ({ lat: p.lat, lng: p.lng }));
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
    if (points.length < 3 && points.length > 0) {
      onHint(`${points.length} point${points.length === 1 ? '' : 's'} remaining. Minimum 3 points needed.`, 'warning');
    } else if (points.length === 0) {
      envelopePolygon.setLatLngs([]);
      onHint('All points removed. Click "Draw new plot" or "Reset sample".', 'normal');
    } else {
      onHint('Last point removed. Drag markers to edit or right-click to delete.', 'normal');
    }
  }

  function clear() {
    points = [];
    envelopePolygon.setLatLngs([]);
    setDrawingMode(false);
    renderAll();
    emitChange();
    onHint('Plot cleared. Click "Draw new plot" to add at least 3 points or "Reset sample".', 'normal');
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

  // Ensure crisp layout after initial paint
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
    invalidateSize,
    destroy: () => {
      resizeObserver.disconnect();
      map.remove();
    },
  };
}
