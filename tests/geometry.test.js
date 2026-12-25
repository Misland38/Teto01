import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeRoof } from '../src/geometry.js';

const rect = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 6 },
  { x: 0, y: 6 },
];

function planAreaSum(roof) {
  return roof.faces.reduce((s, f) => s + f.planArea, 0);
}

test('téglalap, azonos hajlásszög: 4 lap, gerincmagasság és terület', () => {
  const roof = computeRoof(rect, [35, 35, 35, 35], { eaveHeight: 3 });
  assert.equal(roof.faces.length, 4);
  const expectedRidge = 3 + 3 * Math.tan((35 * Math.PI) / 180);
  assert.ok(Math.abs(roof.ridgeHeight - expectedRidge) < 1e-6);
  assert.ok(Math.abs(planAreaSum(roof) - 60) < 1e-6);
});

test('téglalap eltérő hajlásszögekkel és oromfalakkal: 2 lap', () => {
  const roof = computeRoof(rect, [30, null, 45, null], { eaveHeight: 3 });
  assert.equal(roof.faces.length, 2);
  assert.ok(Math.abs(planAreaSum(roof) - 60) < 1e-6);
  // A gerinc a meredekebb (45°) oldal felé tolódik: y > 3.
  const ridgePts = roof.faces.flatMap((f) => f.points).filter((p) => p.z > 3.01);
  assert.ok(ridgePts.length >= 2);
  assert.ok(ridgePts.every((p) => p.y > 3));
});

test('négyzet: sátortető, 4 háromszög lap', () => {
  const sq = [
    { x: 0, y: 0 },
    { x: 8, y: 0 },
    { x: 8, y: 8 },
    { x: 0, y: 8 },
  ];
  const roof = computeRoof(sq, [40, 40, 40, 40]);
  assert.equal(roof.faces.length, 4);
  assert.ok(Math.abs(roof.ridgeHeight - 4 * Math.tan((40 * Math.PI) / 180)) < 1e-6);
  assert.ok(Math.abs(planAreaSum(roof) - 64) < 1e-6);
});

test('L alak homorú sarokkal: a lapok lefedik az alaprajzot', () => {
  const lShape = [
    { x: 0, y: 0 },
    { x: 12, y: 0 },
    { x: 12, y: 5 },
    { x: 5, y: 5 },
    { x: 5, y: 10 },
    { x: 0, y: 10 },
  ];
  const roof = computeRoof(lShape, [35, 35, 35, 35, 35, 35], { eaveHeight: 3 });
  assert.equal(roof.faces.length, 6);
  assert.ok(Math.abs(planAreaSum(roof) - roof.planArea) < 1e-6);
  assert.ok(roof.ridgeHeight > 3);
  for (const face of roof.faces) {
    assert.ok(face.area > 0);
    for (const p of face.points) assert.ok(p.z >= 3 - 1e-9);
  }
});

test('óramutató járásával megegyező sorrend is működik', () => {
  const cw = [...rect].reverse();
  const roof = computeRoof(cw, [35, 35, 35, 35]);
  assert.equal(roof.faces.length, 4);
  assert.ok(Math.abs(planAreaSum(roof) - 60) < 1e-6);
});

test('önmetsző poligon hibát ad', () => {
  const bowtie = [
    { x: 0, y: 0 },
    { x: 10, y: 10 },
    { x: 10, y: 0 },
    { x: 0, y: 10 },
  ];
  assert.throws(() => computeRoof(bowtie, [35, 35, 35, 35]));
});

import { layoutRafters } from '../src/members.js';

test('oromfal-profil felmegy a gerincig', () => {
  const roof = computeRoof(rect, [30, null, 45, null], { eaveHeight: 3 });
  const profile = roof.edges[1].profile;
  assert.ok(profile.length >= 3);
  const maxZ = Math.max(...profile.map((p) => p.z));
  assert.ok(Math.abs(maxZ - roof.ridgeHeight) < 1e-6);
});

test('ereszkinyúlás: a lapok az eltolt ereszvonalig érnek', () => {
  const roof = computeRoof(rect, [35, 35, 35, 35], { eaveHeight: 3, overhang: 0.6 });
  const sum = roof.faces.reduce((s, f) => s + f.planArea, 0);
  assert.ok(Math.abs(sum - 11.2 * 7.2) < 1e-6);
  const eaveZ = Math.min(...roof.faces.flatMap((f) => f.points.map((p) => p.z)));
  assert.ok(Math.abs(eaveZ - (3 - 0.6 * Math.tan((35 * Math.PI) / 180))) < 1e-6);
});

test('szarufakiosztás oromfalas tetőn', () => {
  const roof = computeRoof(rect, [35, null, 35, null], { eaveHeight: 3, overhang: 0.6 });
  const rafters = layoutRafters(roof, { spacing: 1.0 });
  // 11,2 m ereszhossz, 1 m osztás: 11 szarufa oldalanként.
  assert.equal(rafters.length, 22);
  for (const r of rafters) {
    assert.ok(r.length > 3);
    assert.equal(r.operations.length, 2);
    assert.ok(r.operations.every((op) => op.tool === 'saw'));
  }
});
