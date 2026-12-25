import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { computeRoof } from './geometry.js';
import { purlinSegment, PURLIN_TYPES } from './purlins.js';

// Teto01 v0.1 – SketchUp-jellegű felület: nagy 3D tér, bal eszköztár,
// ereszpoligon rajzolása a talajon, szakaszonkénti hajlásszög, weighted
// straight skeletonnal generált tető.

const EXAMPLES = {
  lshape: {
    points: [
      { x: -6, y: -5 }, { x: 6, y: -5 }, { x: 6, y: 0 },
      { x: -1, y: 0 }, { x: -1, y: 5 }, { x: -6, y: 5 },
    ],
    pitches: [35, 35, 35, 35, 35, 35],
  },
  rect: {
    points: [{ x: -5, y: -3 }, { x: 5, y: -3 }, { x: 5, y: 3 }, { x: -5, y: 3 }],
    pitches: [35, 35, 35, 35],
  },
  gable: {
    points: [{ x: -5, y: -3 }, { x: 5, y: -3 }, { x: 5, y: 3 }, { x: -5, y: 3 }],
    pitches: [30, null, 45, null],
  },
  ushape: {
    points: [
      { x: -7, y: -5 }, { x: 7, y: -5 }, { x: 7, y: 5 }, { x: 3, y: 5 },
      { x: 3, y: -1 }, { x: -3, y: -1 }, { x: -3, y: 5 }, { x: -7, y: 5 },
    ],
    pitches: Array(8).fill(35),
  },
  tshape: {
    points: [
      { x: -8, y: -6 }, { x: 8, y: -6 }, { x: 8, y: -1 }, { x: 3, y: -1 },
      { x: 3, y: 6 }, { x: -3, y: 6 }, { x: -3, y: -1 }, { x: -8, y: -1 },
    ],
    pitches: Array(8).fill(35),
  },
};

const state = {
  tool: 'select',
  points: [],
  pitches: [],
  eaveHeight: 3,
  overhang: 0.6,
  showRoofPlanes: true,
  purlins: [],
  nextPurlinId: 1,
  selectedEdge: null,
  drawing: [],
  hoverPoint: null,
};

const canvas = document.getElementById('scene');
const viewport = document.getElementById('viewport');
const statusBar = document.getElementById('statusBar');
const measureLabel = document.getElementById('measureLabel');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = false;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xcfe3f2);
scene.fog = new THREE.Fog(0xcfe3f2, 80, 220);

// Ortografikus kamera: nincs perspektíva-torzítás, a nézetek tiszták,
// mint egy 2D rajz. A viewSize a látható tér félmagassága méterben.
let viewSize = 11;
const camera = new THREE.OrthographicCamera(-11, 11, 11, -11, -300, 600);
camera.position.set(30, 26, 34);

const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 2, 0);
controls.maxPolarAngle = Math.PI / 2 - 0.02;
controls.enableDamping = true;

scene.add(new THREE.HemisphereLight(0xffffff, 0x8a9a6a, 0.95));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(25, 35, 15);
sun.castShadow = false;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -30;
sun.shadow.camera.right = 30;
sun.shadow.camera.top = 30;
sun.shadow.camera.bottom = -30;
scene.add(sun);

// Talaj + rács + tengelyek (SketchUp-színek: piros X, zöld Y, kék fel)
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(300, 300),
  new THREE.MeshStandardMaterial({ color: 0xb9c8a8 }),
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const grid = new THREE.GridHelper(80, 80, 0x8fa3b5, 0xaebfcf);
grid.position.y = 0.01;
grid.material.transparent = true;
grid.material.opacity = 0.45;
scene.add(grid);
function axisLine(dir, color) {
  const geo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0.02, 0),
    dir.clone().multiplyScalar(30).setY(0.02),
  ]);
  scene.add(new THREE.Line(geo, new THREE.LineBasicMaterial({ color })));
}
axisLine(new THREE.Vector3(1, 0, 0), 0xd23b2e);
axisLine(new THREE.Vector3(0, 0, -1), 0x2e9e4f);

// Belső koordináta: x kelet, y észak, z magasság.
// Three.js: x kelet, y fel, z dél  =>  (x, z, -y)
const toThree = (p) => new THREE.Vector3(p.x, p.z ?? 0, -p.y);

let modelGroup = new THREE.Group();
scene.add(modelGroup);
let drawGroup = new THREE.Group();
scene.add(drawGroup);
const pickMeshes = [];

const ROOF_COLORS = [0xb5533c, 0xa94c36, 0xbf5f45, 0x9e4630, 0xb85740, 0xa8513a];

function rebuild() {
  scene.remove(modelGroup);
  modelGroup.traverse((o) => {
    o.geometry?.dispose?.();
    if (o.material && !Array.isArray(o.material)) o.material.dispose?.();
  });
  modelGroup = new THREE.Group();
  pickMeshes.length = 0;
  scene.add(modelGroup);

  const stats = document.getElementById('stats');
  const edgeList = document.getElementById('edgeList');
  edgeList.innerHTML = '';

  if (state.points.length < 3) {
    stats.innerHTML = '';
    updateSelectedPanel(null);
    return;
  }

  let roof;
  try {
    roof = computeRoof(state.points, state.pitches, { eaveHeight: state.eaveHeight, overhang: state.overhang });
  } catch (err) {
    setStatus(`Hiba: ${err.message}`);
    return;
  }
  // A normalizált sorrendet visszavesszük, hogy a szakaszindexek egyezzenek.
  state.points = roof.points;
  state.pitches = roof.pitches;

  // Falak az ereszvonalig
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xf2ead8, side: THREE.DoubleSide });
  for (const e of roof.edges) {
    const a = toThree({ ...e.a, z: 0 });
    const b = toThree({ ...e.b, z: 0 });
    const aTop = toThree({ ...e.a, z: state.eaveHeight });
    const bTop = toThree({ ...e.b, z: state.eaveHeight });
    const geo = new THREE.BufferGeometry().setFromPoints([a, b, bTop, a, bTop, aTop]);
    geo.computeVertexNormals();
    const wall = new THREE.Mesh(geo, wallMat);
    wall.castShadow = true;
    wall.receiveShadow = true;
    modelGroup.add(wall);

    // Oromfal feltöltése a gerincig, hogy ne legyen luk.
    if (e.gable && e.profile && e.profile.length >= 2) {
      const contour = [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(e.len, 0),
        ...[...e.profile].reverse().map((p) => new THREE.Vector2(p.u, p.z)),
      ];
      const tris = THREE.ShapeUtils.triangulateShape(contour, []);
      const ex = (e.b.x - e.a.x) / e.len;
      const ey = (e.b.y - e.a.y) / e.len;
      const positions = [];
      for (const tri of tris) {
        for (const idx of tri) {
          const c = contour[idx];
          const v = toThree({ x: e.a.x + ex * c.x, y: e.a.y + ey * c.x, z: c.y });
          positions.push(v.x, v.y, v.z);
        }
      }
      const gGeo = new THREE.BufferGeometry();
      gGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      gGeo.computeVertexNormals();
      const gableWall = new THREE.Mesh(gGeo, wallMat);
      gableWall.castShadow = true;
      gableWall.receiveShadow = true;
      modelGroup.add(gableWall);
    }

    // Kattintható, vastag, láthatatlan szakasz az ereszvonalon
    const mid = aTop.clone().add(bTop).multiplyScalar(0.5);
    const len = aTop.distanceTo(bTop);
    const pick = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, len, 6),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    pick.position.copy(mid);
    pick.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      bTop.clone().sub(aTop).normalize(),
    );
    pick.userData.edgeIndex = e.index;
    modelGroup.add(pick);
    pickMeshes.push(pick);

    if (state.selectedEdge === e.index) {
      const hl = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([aTop, bTop]),
        new THREE.LineBasicMaterial({ color: 0xffd23f }),
      );
      modelGroup.add(hl);
    }
  }

  // Tetőlapok
  for (const face of roof.faces) {
    const contour = face.points.map((p) => new THREE.Vector2(p.x, p.y));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    const positions = [];
    for (const tri of tris) {
      for (const idx of tri) {
        const v = toThree(face.points[idx]);
        positions.push(v.x, v.y, v.z);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.computeVertexNormals();
    const selected = state.selectedEdge === face.edgeIndex;
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        color: selected ? 0xe08a3c : ROOF_COLORS[face.edgeIndex % ROOF_COLORS.length],
        side: THREE.DoubleSide,
        flatShading: true,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      }),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.visible = state.showRoofPlanes;
    mesh.userData.edgeIndex = face.edgeIndex;
    modelGroup.add(mesh);
    pickMeshes.push(mesh);

    const outline = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(face.points.map(toThree)),
      new THREE.LineBasicMaterial({ color: 0x5d2a1e }),
    );
    outline.visible = state.showRoofPlanes;
    modelGroup.add(outline);
  }

  // Szakaszlista
  roof.edges.forEach((e) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'edge-item' + (state.selectedEdge === e.index ? ' selected' : '');
    item.innerHTML = `<span>${e.index + 1}. szakasz · ${e.len.toFixed(2)} m</span><strong>${e.gable ? 'oromfal' : e.pitch + '°'}</strong>`;
    item.addEventListener('click', () => selectEdge(e.index));
    edgeList.appendChild(item);
  });

  // Kézzel bepakolt szelemenek (Szaruzat fül)
  const purlinList = document.getElementById('purlinList');
  purlinList.innerHTML = '';
  let purlinLength = 0;
  const purlinMat = new THREE.MeshStandardMaterial({ color: 0xc9a06a });
  for (const purlin of state.purlins) {
    const seg = purlinSegment(roof, purlin, state.eaveHeight);
    const item = document.createElement('div');
    item.className = 'purlin-item';
    const label = seg
      ? `${PURLIN_TYPES[purlin.type]} · ${seg.length.toFixed(2)} m`
      : `${PURLIN_TYPES[purlin.type]} · nem helyezhető el`;
    item.innerHTML = `<span>${label}</span>`;
    const del = document.createElement('button');
    del.type = 'button';
    del.textContent = '✕';
    del.title = 'Törlés';
    del.addEventListener('click', () => {
      state.purlins = state.purlins.filter((p) => p.id !== purlin.id);
      rebuild();
    });
    item.appendChild(del);
    purlinList.appendChild(item);
    if (!seg) continue;
    purlinLength += seg.length;
    const startV = toThree(seg.start);
    const endV = toThree(seg.end);
    const dir = endV.clone().sub(startV);
    const len = dir.length();
    dir.normalize();
    const up = new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3().crossVectors(up, dir).normalize();
    const realUp = new THREE.Vector3().crossVectors(dir, side).normalize();
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(purlin.width, purlin.height, len),
      purlinMat,
    );
    mesh.quaternion.setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(side, realUp, dir),
    );
    mesh.position.copy(startV).add(endV).multiplyScalar(0.5);
    mesh.castShadow = true;
    modelGroup.add(mesh);
  }
  if (state.purlins.length === 0) {
    purlinList.innerHTML = '<p class="note" style="margin-top:0">Még nincs bepakolt fa.</p>';
  }

  stats.innerHTML = `
    <dt>Alaprajzi terület</dt><dd>${roof.planArea.toFixed(1)} m²</dd>
    <dt>Tetőfelület</dt><dd>${roof.roofArea.toFixed(1)} m²</dd>
    <dt>Gerincmagasság</dt><dd>${roof.ridgeHeight.toFixed(2)} m</dd>
    <dt>Tetőlapok</dt><dd>${roof.faces.length} db</dd>
    <dt>Szelemenek</dt><dd>${state.purlins.length} db · ${purlinLength.toFixed(1)} fm</dd>`;
  updateSelectedPanel(roof);
}

function updateSelectedPanel(roof) {
  const info = document.getElementById('selectedInfo');
  const pitch = document.getElementById('edgePitch');
  const pitchNum = document.getElementById('edgePitchNum');
  const gable = document.getElementById('edgeGable');
  const idx = state.selectedEdge;
  if (idx == null || !roof || !roof.edges[idx]) {
    info.textContent = 'Nincs kiválasztva.';
    pitch.disabled = pitchNum.disabled = gable.disabled = true;
    return;
  }
  const e = roof.edges[idx];
  info.textContent = `${idx + 1}. szakasz, hossza ${e.len.toFixed(2)} m.`;
  pitch.disabled = pitchNum.disabled = gable.disabled = false;
  gable.checked = e.gable;
  const value = e.gable ? 35 : e.pitch;
  pitch.value = value;
  pitchNum.value = value;
  pitch.disabled = pitchNum.disabled = e.gable;
}

function selectEdge(index) {
  state.selectedEdge = index;
  rebuild();
}

function setStatus(text) {
  statusBar.textContent = text;
}

function setTool(tool) {
  state.tool = tool;
  for (const [id, name] of [['toolSelect', 'select'], ['toolDraw', 'draw'], ['toolOrbit', 'orbit']]) {
    document.getElementById(id).classList.toggle('active', tool === name);
  }
  controls.mouseButtons = {
    LEFT: tool === 'draw' ? null : THREE.MOUSE.ROTATE,
    MIDDLE: THREE.MOUSE.DOLLY,
    RIGHT: THREE.MOUSE.PAN,
  };
  canvas.style.cursor = tool === 'draw' ? 'crosshair' : 'grab';
  if (tool === 'draw') {
    setStatus('Rajzolás: kattints a talajra a sarokpontokhoz. Zárás: kattints a kezdőpontra, vagy nyomj Entert. Esc: megszakítás.');
  } else if (tool === 'orbit') {
    setStatus('Forgatás: húzd az egeret. Görgő: zoom, jobb egér: mozgatás.');
  } else {
    setStatus('Kattints egy tetőlapra vagy ereszszakaszra a hajlásszög állításához.');
  }
}

// Rajzolás előnézete
function rebuildDrawPreview() {
  scene.remove(drawGroup);
  drawGroup = new THREE.Group();
  scene.add(drawGroup);
  const pts = [...state.drawing];
  if (state.hoverPoint && pts.length > 0) pts.push(state.hoverPoint);
  for (const p of state.drawing) {
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xd23b2e }),
    );
    marker.position.copy(toThree({ ...p, z: 0.05 }));
    drawGroup.add(marker);
  }
  if (pts.length >= 2) {
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts.map((p) => toThree({ ...p, z: 0.05 }))),
      new THREE.LineBasicMaterial({ color: 0x1f6fd2 }),
    );
    drawGroup.add(line);
  }
}

function snapPoint(raw) {
  // Rácsra igazítás 0,1 m-re; tengelyirányba igazítás az előző ponthoz.
  let p = { x: Math.round(raw.x * 10) / 10, y: Math.round(raw.y * 10) / 10 };
  const prev = state.drawing[state.drawing.length - 1];
  if (prev) {
    const dx = p.x - prev.x;
    const dy = p.y - prev.y;
    if (Math.abs(dx) > 0.01 && Math.abs(dy) < Math.abs(dx) * 0.09) p = { x: p.x, y: prev.y };
    if (Math.abs(dy) > 0.01 && Math.abs(dx) < Math.abs(dy) * 0.09) p = { x: prev.x, y: p.y };
  }
  return p;
}

const raycaster = new THREE.Raycaster();
function pointerGroundPoint(event) {
  const rect = canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1,
  );
  raycaster.setFromCamera(ndc, camera);
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = new THREE.Vector3();
  if (!raycaster.ray.intersectPlane(plane, hit)) return null;
  return { x: hit.x, y: -hit.z };
}

function finishDrawing() {
  if (state.drawing.length < 3) {
    setStatus('Legalább 3 pont kell a poligonhoz.');
    return;
  }
  state.points = state.drawing.slice();
  state.pitches = state.points.map(() => Number(document.getElementById('allPitchNum').value) || 35);
  state.drawing = [];
  state.hoverPoint = null;
  state.selectedEdge = null;
  rebuildDrawPreview();
  rebuild();
  setTool('select');
  setStatus('Tető elkészült. Kattints egy lapra a hajlásszög állításához.');
}

let downPos = null;
canvas.addEventListener('pointerdown', (event) => {
  downPos = { x: event.clientX, y: event.clientY };
});
canvas.addEventListener('pointermove', (event) => {
  if (state.tool !== 'draw') return;
  const raw = pointerGroundPoint(event);
  if (!raw) return;
  state.hoverPoint = snapPoint(raw);
  rebuildDrawPreview();
  const prev = state.drawing[state.drawing.length - 1];
  if (prev) {
    const len = Math.hypot(state.hoverPoint.x - prev.x, state.hoverPoint.y - prev.y);
    const rect = viewport.getBoundingClientRect();
    measureLabel.hidden = false;
    measureLabel.textContent = `${len.toFixed(2)} m`;
    measureLabel.style.left = `${event.clientX - rect.left}px`;
    measureLabel.style.top = `${event.clientY - rect.top}px`;
  } else {
    measureLabel.hidden = true;
  }
});
canvas.addEventListener('pointerup', (event) => {
  if (!downPos) return;
  const moved = Math.hypot(event.clientX - downPos.x, event.clientY - downPos.y);
  downPos = null;
  if (moved > 5 || event.button !== 0) return;

  if (state.tool === 'draw') {
    const raw = pointerGroundPoint(event);
    if (!raw) return;
    const p = snapPoint(raw);
    const first = state.drawing[0];
    if (first && state.drawing.length >= 3 &&
        Math.hypot(p.x - first.x, p.y - first.y) < 0.4) {
      finishDrawing();
      return;
    }
    state.drawing.push(p);
    rebuildDrawPreview();
    return;
  }
  if (state.tool === 'select') {
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(pickMeshes, false);
    if (hits.length > 0) selectEdge(hits[0].object.userData.edgeIndex);
  }
});
canvas.addEventListener('dblclick', () => {
  if (state.tool === 'draw') finishDrawing();
});
window.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && state.tool === 'draw') finishDrawing();
  if (event.key === 'Escape') {
    state.drawing = [];
    state.hoverPoint = null;
    measureLabel.hidden = true;
    rebuildDrawPreview();
    setTool('select');
  }
});

// Panel és eszköztár események
document.getElementById('toolSelect').addEventListener('click', () => setTool('select'));
document.getElementById('toolDraw').addEventListener('click', () => setTool('draw'));
document.getElementById('toolOrbit').addEventListener('click', () => setTool('orbit'));
document.getElementById('undoPointBtn').addEventListener('click', () => {
  state.drawing.pop();
  rebuildDrawPreview();
});
document.getElementById('clearBtn').addEventListener('click', () => {
  state.points = [];
  state.pitches = [];
  state.purlins = [];
  state.drawing = [];
  state.selectedEdge = null;
  rebuildDrawPreview();
  rebuild();
  setTool('draw');
});
document.getElementById('exampleSelect').addEventListener('change', (event) => {
  loadExample(event.target.value);
});
document.getElementById('eaveHeight').addEventListener('input', (event) => {
  state.eaveHeight = Number(event.target.value) || 0;
  rebuild();
});
function bindPitchPair(rangeId, numId, onChange) {
  const range = document.getElementById(rangeId);
  const num = document.getElementById(numId);
  range.addEventListener('input', () => { num.value = range.value; onChange(Number(range.value)); });
  num.addEventListener('input', () => { range.value = num.value; onChange(Number(num.value)); });
}
bindPitchPair('allPitch', 'allPitchNum', (value) => {
  state.pitches = state.pitches.map((p) => (p == null ? null : value));
  rebuild();
});
bindPitchPair('edgePitch', 'edgePitchNum', (value) => {
  if (state.selectedEdge != null) {
    state.pitches[state.selectedEdge] = value;
    rebuild();
  }
});
document.getElementById('edgeGable').addEventListener('change', (event) => {
  if (state.selectedEdge == null) return;
  state.pitches[state.selectedEdge] = event.target.checked
    ? null
    : Number(document.getElementById('edgePitchNum').value) || 35;
  rebuild();
});
document.getElementById('overhang').addEventListener('input', (event) => {
  state.overhang = Number(event.target.value) || 0;
  rebuild();
});
document.getElementById('showRoofPlanes').addEventListener('change', (event) => {
  state.showRoofPlanes = event.target.checked;
  rebuild();
});

// Fülek: Tető / Szaruzat
function setTab(name) {
  document.getElementById('tabRoof').hidden = name !== 'roof';
  document.getElementById('tabSzaruzat').hidden = name !== 'szaruzat';
  document.getElementById('tabBtnRoof').classList.toggle('active', name === 'roof');
  document.getElementById('tabBtnSzaruzat').classList.toggle('active', name === 'szaruzat');
  if (name === 'szaruzat') {
    setStatus('Szaruzat: válassz ki egy tetőlapot vagy ereszszakaszt, aztán tedd be a szelement.');
  }
}
document.getElementById('tabBtnRoof').addEventListener('click', () => setTab('roof'));
document.getElementById('tabBtnSzaruzat').addEventListener('click', () => setTab('szaruzat'));

bindPitchPair('purlinFraction', 'purlinFractionNum', () => {});

function purlinSection() {
  return {
    width: Number(document.getElementById('purlinWidth').value) || 0.14,
    height: Number(document.getElementById('purlinHeight').value) || 0.18,
  };
}
function addPurlin(purlin) {
  state.purlins.push({ id: state.nextPurlinId++, rafterDepth: 0.2, ...purlinSection(), ...purlin });
  rebuild();
}
document.getElementById('addTalpBtn').addEventListener('click', () => {
  if (state.selectedEdge == null) {
    setStatus('Előbb válassz ki egy ereszszakaszt a 3D térben.');
    return;
  }
  addPurlin({ type: 'talp', edgeIndex: state.selectedEdge });
  setStatus('Talpszelemen betéve a kiválasztott szakaszra.');
});
document.getElementById('addKozepBtn').addEventListener('click', () => {
  if (state.selectedEdge == null) {
    setStatus('Előbb válassz ki egy tetőlapot a 3D térben.');
    return;
  }
  addPurlin({
    type: 'kozep',
    edgeIndex: state.selectedEdge,
    fraction: Number(document.getElementById('purlinFractionNum').value) || 0.5,
  });
  setStatus('Középszelemen betéve a kiválasztott lap alá.');
});
document.getElementById('addTarejBtn').addEventListener('click', () => {
  if (state.points.length < 3) return;
  const roof = computeRoof(state.points, state.pitches, {
    eaveHeight: state.eaveHeight,
    overhang: state.overhang,
  });
  const ridges = roof.skeletonEdges.filter((e) => e.kind === 'ridge');
  if (ridges.length === 0) {
    setStatus('Ennek a tetőnek nincs gerincvonala (csúcsban fut össze).');
    return;
  }
  for (const r of ridges) {
    addPurlin({ type: 'tarej', a: { x: r.a.x, y: r.a.y }, b: { x: r.b.x, y: r.b.y } });
  }
  setStatus(`Taréjszelemen betéve ${ridges.length} gerincszakaszra.`);
});

document.getElementById('exportJsonBtn').addEventListener('click', () => {
  const data = {
    version: 1,
    eaveHeight: state.eaveHeight,
    points: state.points,
    pitches: state.pitches,
    overhang: state.overhang,
    purlins: state.purlins,
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'teto01-projekt.json';
  a.click();
  URL.revokeObjectURL(a.href);
});

// Nézetgombok: felül, elöl/hátul, oldalak, négy izometrikus sarok.
// Irányok Three.js térben: +x kelet, +z dél, +y fel.
const VIEWS = {
  top: [0, 1, 0.0001],
  front: [0, 0.12, 1],
  back: [0, 0.12, -1],
  left: [-1, 0.12, 0],
  right: [1, 0.12, 0],
  'iso-se': [1, 0.85, 1],
  'iso-sw': [-1, 0.85, 1],
  'iso-ne': [1, 0.85, -1],
  'iso-nw': [-1, 0.85, -1],
};
let cameraTween = null;
function setView(name) {
  const dir = VIEWS[name];
  if (!dir) return;
  document.querySelectorAll('#viewBar button').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === name);
  });
  let radius = 8;
  let center = new THREE.Vector3(0, 2, 0);
  if (state.points.length >= 3) {
    const xs = state.points.map((p) => p.x);
    const ys = state.points.map((p) => p.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    radius = Math.max(
      (Math.max(...xs) - Math.min(...xs)) / 2,
      (Math.max(...ys) - Math.min(...ys)) / 2,
      4,
    );
    center = new THREE.Vector3(cx, state.eaveHeight, -cy);
  }
  const aspect = viewport.clientWidth / Math.max(1, viewport.clientHeight);
  const fitSize = Math.max(radius * 1.25, (radius * 1.25) / aspect);
  const direction = new THREE.Vector3(...dir).normalize();
  cameraTween = {
    fromPos: camera.position.clone(),
    toPos: center.clone().addScaledVector(direction, 60),
    fromTarget: controls.target.clone(),
    toTarget: center,
    fromViewSize: viewSize,
    toViewSize: fitSize,
    start: performance.now(),
    duration: 500,
  };
}
document.querySelectorAll('#viewBar button').forEach((b) => {
  b.addEventListener('click', () => setView(b.dataset.view));
});

function loadExample(name) {
  const ex = EXAMPLES[name];
  state.points = ex.points.map((p) => ({ ...p }));
  state.pitches = ex.pitches.slice();
  state.purlins = [];
  state.selectedEdge = null;
  state.drawing = [];
  rebuildDrawPreview();
  rebuild();
}

function applyViewSize() {
  const aspect = viewport.clientWidth / Math.max(1, viewport.clientHeight);
  camera.left = -viewSize * aspect;
  camera.right = viewSize * aspect;
  camera.top = viewSize;
  camera.bottom = -viewSize;
  camera.updateProjectionMatrix();
}
function resize() {
  const w = viewport.clientWidth;
  const h = viewport.clientHeight;
  renderer.setSize(w, h, false);
  applyViewSize();
}
window.addEventListener('resize', resize);
resize();
loadExample('lshape');
setTool('select');

renderer.setAnimationLoop(() => {
  if (cameraTween) {
    const k = Math.min(1, (performance.now() - cameraTween.start) / cameraTween.duration);
    const ease = 1 - Math.pow(1 - k, 3);
    camera.position.lerpVectors(cameraTween.fromPos, cameraTween.toPos, ease);
    controls.target.lerpVectors(cameraTween.fromTarget, cameraTween.toTarget, ease);
    viewSize = cameraTween.fromViewSize +
      (cameraTween.toViewSize - cameraTween.fromViewSize) * ease;
    applyViewSize();
    if (k >= 1) cameraTween = null;
  }
  controls.update();
  renderer.render(scene, camera);
});
