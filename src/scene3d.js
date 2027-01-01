import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ensureCCW, getBounds2D } from './calc.js';

const BASE_Y = 0.04;
const PLOT_OUTLINE_COLOR = 0x1d4e89;
const PLOT_FILL_COLOR = 0xdce7f4;
const PLOT_INVALID_OUTLINE_COLOR = 0xdc2626;
const PLOT_INVALID_FILL_COLOR = 0xf5d0d0;
const ENVELOPE_OUTLINE_COLOR = 0xb05a3a;

/**
 * Deterministic PRNG (Mulberry32) so surrounding grey context buildings
 * stay stable across input edits and redraws.
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Keep only finite 2D points and drop consecutive duplicates so Three.js
 * Shape / BufferGeometry / LineDashedMaterial never receive NaN or zero-length segments.
 */
function sanitizeRing(points) {
  if (!Array.isArray(points)) return [];
  const out = [];
  for (const p of points) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 1e-6) {
      out.push(p);
    }
  }
  if (out.length >= 2) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) <= 1e-6) {
      out.pop();
    }
  }
  return out;
}

function safeRoadWidth(roadWidth) {
  const n = Number(roadWidth);
  return Number.isFinite(n) && n > 0 ? Math.max(2, n) : 2;
}

/**
 * Build a THREE.Shape in local (x=East, y=North) meter coords.
 * When rotated by rotateX(-Math.PI / 2):
 *   x -> +X (East), y -> -Z (North), extrusion depth +z -> +Y (Up).
 */
function createShapeFromPoints(points) {
  const ccw = ensureCCW(points);
  const shape = new THREE.Shape();
  ccw.forEach((p, idx) => {
    if (idx === 0) shape.moveTo(p.x, p.y);
    else shape.lineTo(p.x, p.y);
  });
  shape.closePath();
  return shape;
}

/**
 * Dispose all unique geometries and materials inside a group recursively.
 */
function disposeGroup(group) {
  const disposedGeometries = new Set();
  const disposedMaterials = new Set();

  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    child.traverse((obj) => {
      if (obj.geometry && !disposedGeometries.has(obj.geometry)) {
        disposedGeometries.add(obj.geometry);
        if (typeof obj.geometry.dispose === 'function') {
          obj.geometry.dispose();
        }
      }
      if (obj.material) {
        const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of materials) {
          if (mat && !disposedMaterials.has(mat)) {
            disposedMaterials.add(mat);
            if (typeof mat.dispose === 'function') {
              mat.dispose();
            }
          }
        }
      }
    });
  }
}

/**
 * Creates and manages the Three.js 3D zoning viewport.
 */
export function createScene3D(containerEl) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf3f5f8);
  scene.fog = new THREE.Fog(0xf3f5f8, 160, 420);

  const width = Math.max(containerEl.clientWidth, 1);
  const height = Math.max(containerEl.clientHeight, 1);

  const camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 1000);
  camera.position.set(58, 48, 72);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(width, height);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  containerEl.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 16;
  controls.maxDistance = 300;
  controls.maxPolarAngle = Math.PI / 2 - 0.035;
  controls.target.set(0, 6, 0);
  controls.update();

  // Lighting: Hemisphere + soft Directional sun
  const hemiLight = new THREE.HemisphereLight(0xf8fbff, 0xd8dfe8, 1.25);
  hemiLight.position.set(0, 80, 0);
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight(0xfffcf5, 1.25);
  dirLight.position.set(55, 85, 50);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.width = 2048;
  dirLight.shadow.mapSize.height = 2048;
  dirLight.shadow.camera.near = 10;
  dirLight.shadow.camera.far = 280;
  const shadowExtent = 95;
  dirLight.shadow.camera.left = -shadowExtent;
  dirLight.shadow.camera.right = shadowExtent;
  dirLight.shadow.camera.top = shadowExtent;
  dirLight.shadow.camera.bottom = -shadowExtent;
  dirLight.shadow.bias = -0.0005;
  dirLight.shadow.radius = 2.5;
  scene.add(dirLight);

  // Subtle ambient ground plane + architectural grid
  const groundGeo = new THREE.PlaneGeometry(500, 500);
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0xebeff4,
    roughness: 0.96,
    metalness: 0.0,
  });
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.y = -0.02;
  groundMesh.receiveShadow = true;
  scene.add(groundMesh);

  const gridHelper = new THREE.GridHelper(260, 52, 0xd2d9e2, 0xe1e6ed);
  gridHelper.position.y = 0;
  scene.add(gridHelper);

  // Dynamic group cleared and properly disposed on every redraw
  const contentGroup = new THREE.Group();
  scene.add(contentGroup);

  let hasFramedOnce = false;

  function addContextBuildings(group, plotBounds, roadWidth) {
    const rng = mulberry32(20130516); // deterministic Bangkok context seed
    const contextMat = new THREE.MeshStandardMaterial({
      color: 0xc9d0d9,
      roughness: 0.88,
      metalness: 0.02,
    });
    const edgeMat = new THREE.LineBasicMaterial({
      color: 0x9aa4b2,
      transparent: true,
      opacity: 0.5,
    });

    const southEdgeZ = -plotBounds.minY; // south edge in Three.js +Z
    const northEdgeZ = -plotBounds.maxY; // north edge in Three.js -Z
    const westEdgeX = plotBounds.minX;
    const eastEdgeX = plotBounds.maxX;
    const roadW = safeRoadWidth(roadWidth);
    const roadFarZ = southEdgeZ + Math.max(4, roadW);

    // 10 deterministic surrounding context boxes arranged around the plot
    const slots = [
      // West side
      { x: westEdgeX - 18, z: (southEdgeZ + northEdgeZ) * 0.5 - 8 },
      { x: westEdgeX - 21, z: (southEdgeZ + northEdgeZ) * 0.5 + 14 },
      // East side
      { x: eastEdgeX + 19, z: (southEdgeZ + northEdgeZ) * 0.5 - 10 },
      { x: eastEdgeX + 18, z: (southEdgeZ + northEdgeZ) * 0.5 + 12 },
      // North side
      { x: westEdgeX + plotBounds.width * 0.15, z: northEdgeZ - 20 },
      { x: westEdgeX + plotBounds.width * 0.58, z: northEdgeZ - 23 },
      { x: eastEdgeX + 10, z: northEdgeZ - 22 },
      // Across the front (south) road — keep clear view of front edge & building
      { x: westEdgeX - 18, z: roadFarZ + 19 },
      { x: (westEdgeX + eastEdgeX) * 0.5 + 3, z: roadFarZ + 28 },
      { x: eastEdgeX + 20, z: roadFarZ + 19 },
    ];

    slots.forEach((slot, idx) => {
      const w = 10 + rng() * 14;
      const d = 10 + rng() * 12;
      // Keep the box directly across the road slightly lower so the subject building reads cleanly
      const h = idx >= 7 ? 6 + rng() * 10 : 7 + rng() * 24;

      const boxGeo = new THREE.BoxGeometry(w, h, d);
      const mesh = new THREE.Mesh(boxGeo, contextMat);
      mesh.position.set(slot.x + (rng() - 0.5) * 4, h / 2, slot.z + (rng() - 0.5) * 3);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);

      const edgesGeo = new THREE.EdgesGeometry(boxGeo);
      const lines = new THREE.LineSegments(edgesGeo, edgeMat);
      lines.position.copy(mesh.position);
      group.add(lines);
    });
  }

  function addRoadStrip(group, plotBounds, roadWidth) {
    const southEdgeZ = -plotBounds.minY; // local minY -> world +Z front edge
    const safeRoadW = safeRoadWidth(roadWidth);
    const safePlotW = Number.isFinite(plotBounds.width) && plotBounds.width > 0 ? plotBounds.width : 0;
    const roadLength = Math.min(Math.max(safePlotW * 3.4, 150), 800);
    const centerX = (plotBounds.minX + plotBounds.maxX) / 2;
    const roadCenterZ = southEdgeZ + safeRoadW / 2;

    // Road asphalt slab
    const roadGeo = new THREE.PlaneGeometry(roadLength, safeRoadW);
    const roadMat = new THREE.MeshStandardMaterial({
      color: 0x4f5763,
      roughness: 0.92,
      metalness: 0.0,
    });
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.position.set(centerX, 0.01, roadCenterZ);
    roadMesh.receiveShadow = true;
    group.add(roadMesh);

    // Sidewalk curbs on north & south edge of road
    const curbGeo = new THREE.BoxGeometry(roadLength, 0.14, 0.45);
    const curbMat = new THREE.MeshStandardMaterial({
      color: 0xb8c0ca,
      roughness: 0.9,
    });
    const northCurb = new THREE.Mesh(curbGeo, curbMat);
    northCurb.position.set(centerX, 0.06, southEdgeZ + 0.15);
    northCurb.receiveShadow = true;
    group.add(northCurb);

    const southCurb = new THREE.Mesh(curbGeo, curbMat);
    southCurb.position.set(centerX, 0.06, southEdgeZ + safeRoadW - 0.15);
    southCurb.receiveShadow = true;
    group.add(southCurb);

    // Dashed centerline markings (single shared geometry & material)
    if (safeRoadW >= 3) {
      const dashLen = 3.2;
      const gapLen = 3.0;
      const dashGeo = new THREE.PlaneGeometry(dashLen, 0.22);
      const dashMat = new THREE.MeshBasicMaterial({ color: 0xebeff4 });
      const startX = centerX - roadLength / 2 + 2;
      const endX = centerX + roadLength / 2 - 2;
      for (let x = startX; x + dashLen <= endX; x += dashLen + gapLen) {
        const dash = new THREE.Mesh(dashGeo, dashMat);
        dash.rotation.x = -Math.PI / 2;
        dash.position.set(x + dashLen / 2, 0.025, roadCenterZ);
        group.add(dash);
      }
    }
  }

  function addPolygonOutline(group, points, yLevel, color, { dashed = false } = {}) {
    const ring = sanitizeRing(points);
    if (ring.length < 3) return;
    const ccw = ensureCCW(ring);
    const verts = ccw.map((p) => new THREE.Vector3(p.x, yLevel, -p.y));
    verts.push(verts[0].clone()); // close loop
    const lineGeo = new THREE.BufferGeometry().setFromPoints(verts);
    let line;
    if (dashed) {
      const mat = new THREE.LineDashedMaterial({
        color,
        dashSize: 1.5,
        gapSize: 1.0,
        scale: 1,
      });
      line = new THREE.Line(lineGeo, mat);
      line.computeLineDistances();
    } else {
      const mat = new THREE.LineBasicMaterial({ color });
      line = new THREE.Line(lineGeo, mat);
    }
    group.add(line);
  }

  function update(calc, selectedDesign) {
    disposeGroup(contentGroup);

    const plotRing = sanitizeRing(calc?.localPts);
    if (!calc || plotRing.length < 3) {
      return;
    }

    const plotBounds = getBounds2D(plotRing);
    if (
      !Number.isFinite(plotBounds.minX) ||
      !Number.isFinite(plotBounds.maxX) ||
      !Number.isFinite(plotBounds.minY) ||
      !Number.isFinite(plotBounds.maxY)
    ) {
      return;
    }

    const isSelfIntersecting = Boolean(calc.isSelfIntersecting);
    const roadW = safeRoadWidth(calc.roadWidth);
    const plotCenterX = (plotBounds.minX + plotBounds.maxX) / 2;
    const plotCenterZ = -(plotBounds.minY + plotBounds.maxY) / 2;

    // 1. Road strip along the front (south) edge
    addRoadStrip(contentGroup, plotBounds, roadW);

    // 2. Plot ground polygon shape + solid outline (red/amber warning if self-intersecting)
    const plotShape = createShapeFromPoints(plotRing);
    const plotGeo = new THREE.ShapeGeometry(plotShape);
    plotGeo.rotateX(-Math.PI / 2);
    const plotMat = new THREE.MeshStandardMaterial({
      color: isSelfIntersecting ? PLOT_INVALID_FILL_COLOR : PLOT_FILL_COLOR,
      roughness: 0.9,
      metalness: 0.0,
      side: isSelfIntersecting ? THREE.DoubleSide : THREE.FrontSide,
    });
    const plotMesh = new THREE.Mesh(plotGeo, plotMat);
    plotMesh.position.y = 0.03;
    plotMesh.receiveShadow = true;
    contentGroup.add(plotMesh);

    addPolygonOutline(
      contentGroup,
      plotRing,
      0.055,
      isSelfIntersecting ? PLOT_INVALID_OUTLINE_COLOR : PLOT_OUTLINE_COLOR,
    );

    // 3. Approximate setback envelope outline (dashed)
    const envRing = sanitizeRing(calc.envelopePts);
    if (envRing.length >= 3) {
      addPolygonOutline(contentGroup, envRing, 0.08, ENVELOPE_OUTLINE_COLOR, { dashed: true });
    }

    // 4. Surrounding context buildings (deterministic, grey, context only)
    addContextBuildings(contentGroup, plotBounds, roadW);

    // 5. Extrude selected design directly from selectedDesign.buildingPts
    const bldgRing = sanitizeRing(selectedDesign?.buildingPts);
    const bldgHeight = Number(selectedDesign?.height);
    const canRenderBuilding = Boolean(
      calc.valid &&
        !isSelfIntersecting &&
        selectedDesign &&
        selectedDesign.valid !== false &&
        bldgRing.length >= 3 &&
        Number.isFinite(bldgHeight) &&
        bldgHeight > 0.01,
    );

    if (canRenderBuilding) {
      const bldgShape = createShapeFromPoints(bldgRing);

      const extrudeGeo = new THREE.ExtrudeGeometry(bldgShape, {
        depth: bldgHeight,
        bevelEnabled: false,
      });
      extrudeGeo.rotateX(-Math.PI / 2);

      const facadeMat = new THREE.MeshStandardMaterial({
        color: selectedDesign.color ?? 0x4676ab,
        roughness: 0.45,
        metalness: 0.08,
      });
      const roofMat = new THREE.MeshStandardMaterial({
        color: 0xdfe5ec,
        roughness: 0.85,
        metalness: 0.02,
      });

      const buildingMesh = new THREE.Mesh(extrudeGeo, [roofMat, facadeMat]);
      buildingMesh.position.y = BASE_Y;
      buildingMesh.castShadow = true;
      buildingMesh.receiveShadow = true;
      contentGroup.add(buildingMesh);

      // Subtle architectural outline edges on building mass
      const bldgEdgesGeo = new THREE.EdgesGeometry(extrudeGeo, 25);
      const bldgEdgesMat = new THREE.LineBasicMaterial({
        color: 0x162436,
        transparent: true,
        opacity: 0.45,
      });
      const bldgEdges = new THREE.LineSegments(bldgEdgesGeo, bldgEdgesMat);
      bldgEdges.position.y = BASE_Y;
      contentGroup.add(bldgEdges);

      // Horizontal floor lines at each calc.floorHeight
      const floorLinePts = [];
      const ccwBldg = ensureCCW(bldgRing);
      const floorH = Number(calc.floorHeight);
      const floorCount = Number(selectedDesign.floors);

      if (
        Number.isFinite(floorH) &&
        floorH > 0.01 &&
        Number.isFinite(floorCount) &&
        floorCount > 1
      ) {
        const maxLines = Math.min(
          Math.floor(floorCount) - 1,
          Math.floor((bldgHeight - 1e-3) / floorH),
        );
        for (let f = 1; f <= maxLines; f++) {
          const y = BASE_Y + f * floorH;
          for (let i = 0; i < ccwBldg.length; i++) {
            const a = ccwBldg[i];
            const b = ccwBldg[(i + 1) % ccwBldg.length];
            floorLinePts.push(new THREE.Vector3(a.x, y, -a.y));
            floorLinePts.push(new THREE.Vector3(b.x, y, -b.y));
          }
        }
      }

      if (floorLinePts.length > 0) {
        const floorGeo = new THREE.BufferGeometry().setFromPoints(floorLinePts);
        const floorMat = new THREE.LineBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.55,
        });
        const floorSegments = new THREE.LineSegments(floorGeo, floorMat);
        contentGroup.add(floorSegments);
      }

      // Frame camera once on first valid render so user orbits freely after
      if (!hasFramedOnce) {
        const targetY = Math.max(6, bldgHeight * 0.42);
        const dist = Math.max(68, plotBounds.width * 1.65, bldgHeight * 2.25);
        controls.target.set(plotCenterX, targetY, plotCenterZ + 4);
        camera.position.set(
          plotCenterX + dist * 0.72,
          dist * 0.62,
          plotCenterZ + dist * 0.92,
        );
        controls.update();
        hasFramedOnce = true;
      }
    } else if (!hasFramedOnce) {
      controls.target.set(plotCenterX, 2, plotCenterZ + 2);
      camera.position.set(plotCenterX + 52, 42, plotCenterZ + 62);
      controls.update();
      hasFramedOnce = true;
    }

    // Dynamically adjust shadow camera frustum to comfortably cover tall designs or large plots
    const safeH = Number.isFinite(bldgHeight) && bldgHeight > 0 ? bldgHeight : 20;
    const maxDim = Math.max(
      90,
      plotBounds.width * 1.8,
      plotBounds.depth * 1.8,
      safeH * 1.6,
    );
    dirLight.shadow.camera.left = -maxDim;
    dirLight.shadow.camera.right = maxDim;
    dirLight.shadow.camera.top = maxDim;
    dirLight.shadow.camera.bottom = -maxDim;
    dirLight.shadow.camera.updateProjectionMatrix();
  }

  // Smooth animation loop
  let animFrameId = null;
  function animate() {
    animFrameId = requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
  }
  animate();

  // Keep renderer crisp on container resize
  const resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const w = Math.max(Math.floor(entry.contentRect.width), 1);
      const h = Math.max(Math.floor(entry.contentRect.height), 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    }
  });
  resizeObserver.observe(containerEl);

  return {
    update,
    destroy: () => {
      if (animFrameId !== null) {
        cancelAnimationFrame(animFrameId);
        animFrameId = null;
      }
      resizeObserver.disconnect();
      disposeGroup(contentGroup);
      groundGeo.dispose();
      groundMat.dispose();
      if (gridHelper.geometry) gridHelper.geometry.dispose();
      if (Array.isArray(gridHelper.material)) {
        gridHelper.material.forEach((m) => m && m.dispose());
      } else if (gridHelper.material) {
        gridHelper.material.dispose();
      }
      if (dirLight.shadow && dirLight.shadow.map) {
        dirLight.shadow.map.dispose();
      }
      if (typeof dirLight.dispose === 'function') dirLight.dispose();
      if (typeof hemiLight.dispose === 'function') hemiLight.dispose();
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === containerEl) {
        containerEl.removeChild(renderer.domElement);
      }
    },
  };
}
