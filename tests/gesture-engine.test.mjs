/**
 * Pruebas unitarias del motor de gestos con landmarks sintéticos.   node --test tests/
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyHand, angleAt, realSide, tilt, validHand, leftMeasures, neutralFrom } from '../assets/js/gesture-engine.js';
import { CONFIG } from '../assets/js/config.js';
import { makeHand, FIST } from './synthetic-hands.mjs';

const G = CONFIG.GESTURE;
const cal = { left: neutralFrom([leftMeasures(makeHand())]) };      // calibrado con la mano sintética recta
const cls = (h, prev = null, c = cal) => classifyHand(h, G, c, prev).gesture;

test('geometría básica: ángulo recto y llano', () => {
  assert.equal(Math.round(angleAt({ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 })), 90);
  assert.equal(Math.round(angleAt({ x: -1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 })), 180);
});

test('vector 0→9: mano recta = roll 0 y pitch 0; inclinaciones con el signo correcto', () => {
  const t0 = tilt(makeHand(), G, cal.left);
  assert.ok(Math.abs(t0.roll) < 1 && Math.abs(t0.pitch) < 1);
  assert.ok(Math.abs(tilt(makeHand({ roll: 30 }), G, cal.left).roll - 30) < 1);
  assert.ok(Math.abs(tilt(makeHand({ roll: -30 }), G, cal.left).roll + 30) < 1);
  assert.ok(Math.abs(tilt(makeHand({ pitch: -30 }), G, cal.left).pitch + 30) < 3);
  assert.ok(Math.abs(tilt(makeHand({ pitch: 30 }), G, cal.left).pitch - 30) < 3);
  // girar como volante no cambia la inclinación adelante/atrás (ejes independientes)
  assert.ok(Math.abs(tilt(makeHand({ roll: 40 }), G, cal.left).pitch) < 3);
});

test('mano izquierda: neutral, 4 direcciones y zona muerta', () => {
  assert.equal(cls(makeHand()), 'IZQ_NEUTRO');
  assert.equal(cls(makeHand({ roll: 6 })), 'IZQ_NEUTRO');           // dentro de la zona muerta
  assert.equal(cls(makeHand({ roll: 15 })), 'IZQ_NEUTRO');          // entre zona muerta y umbral de entrada
  assert.equal(cls(makeHand({ pitch: 24 })), 'IZQ_ADELANTE');       // movimiento más natural (umbral 20°)
  assert.equal(cls(makeHand({ pitch: -24 })), 'IZQ_ATRAS');
  assert.equal(cls(makeHand({ pitch: 35 })), 'IZQ_ADELANTE');
  assert.equal(cls(makeHand({ pitch: -35 })), 'IZQ_ATRAS');
  assert.equal(cls(makeHand({ roll: -35 })), 'IZQ_INCLINA_IZQ');
  assert.equal(cls(makeHand({ roll: 35 })), 'IZQ_INCLINA_DER');
});

test('histéresis: entra a 25°, se mantiene hasta bajar de 15°', () => {
  assert.equal(cls(makeHand({ roll: 16 }), null), 'IZQ_NEUTRO');
  assert.equal(cls(makeHand({ roll: 16 }), 'IZQ_INCLINA_DER'), 'IZQ_INCLINA_DER');
  assert.equal(cls(makeHand({ roll: 10 }), 'IZQ_INCLINA_DER'), 'IZQ_NEUTRO');
});

test('dos inclinaciones parecidas a la vez = ambiguo', () => {
  assert.equal(cls(makeHand({ roll: 32, pitch: 33 })), 'AMBIGUO');
  assert.equal(cls(makeHand({ roll: 45, pitch: 26 })), 'IZQ_INCLINA_DER');
});

test('calibración: el neutro calibrado se resta', () => {
  const c = { left: neutralFrom([leftMeasures(makeHand({ roll: 15 }))]) };     // su mano "recta" está algo girada
  assert.equal(cls(makeHand({ roll: 15 }), null, c), 'IZQ_NEUTRO');
  assert.equal(cls(makeHand({ roll: 40 }), null, c), 'IZQ_INCLINA_DER');
  assert.equal(cls(makeHand({ roll: -10 }), null, c), 'IZQ_INCLINA_IZQ');
});

test('puño en cualquier mano', () => {
  assert.equal(cls(makeHand({ curl: FIST, thumb: 'in' })), 'PUNO');
  assert.equal(cls(makeHand({ side: 'right', curl: FIST, thumb: 'in' })), 'PUNO');
});

test('mano derecha: mecanismos', () => {
  const R = (o) => makeHand({ side: 'right', ...o });
  assert.equal(cls(R({ curl: { middle: 95, ring: 95, pinky: 95 }, thumb: 'in' })), 'DER_INDICE');
  assert.equal(cls(R({ curl: { ring: 95, pinky: 95 }, thumb: 'in' })), 'DER_V');
  assert.equal(cls(R({ curl: { middle: 95, ring: 95, pinky: 95 }, thumb: 'out' })), 'DER_L');
  assert.equal(cls(R({ curl: { index: 45 }, thumb: 'pinch' })), 'DER_PINZA');
  assert.equal(cls(R({ curl: { pinky: 95 }, thumb: 'in' })), 'DER_TRES');
  assert.equal(cls(R({ curl: { index: 95, middle: 95, ring: 95 }, thumb: 'out' })), 'DER_SHAKA');
  assert.equal(cls(R({ curl: FIST, thumb: 'out', roll: 90 })), 'DER_PULGAR_ARRIBA');
  assert.equal(cls(R({})), 'DER_ABIERTA');
});

test('mano derecha: combinación no reconocida = ambiguo', () => {
  assert.equal(cls(makeHand({ side: 'right', curl: { index: 95, ring: 95 }, thumb: 'in' })), 'AMBIGUO');
  assert.equal(cls(makeHand({ side: 'right', curl: { middle: 140 } , thumb: 'in'})), 'AMBIGUO');
});

test('mano izquierda parcialmente cerrada = ambiguo (no mueve)', () => {
  assert.equal(cls(makeHand({ curl: { index: 95, middle: 95 }, pitch: 40 })), 'AMBIGUO');
});

test('invariante a la escala (mano lejos o cerca)', () => {
  const h = makeHand({ side: 'right', curl: { ring: 95, pinky: 95 }, thumb: 'in' });
  const far = { ...h, world: h.world.map((p) => ({ x: p.x * 0.5, y: p.y * 0.5, z: p.z * 0.5 })) };
  assert.equal(cls(far), 'DER_V');
});

test('sin coordenadas world usa las normalizadas corregidas por aspecto', () => {
  const h = makeHand({ pitch: 0, roll: -40 });
  assert.equal(cls({ ...h, world: null }), 'IZQ_INCLINA_IZQ');
});

test('ruido moderado no cambia el gesto', () => {
  for (let seed = 1; seed < 20; seed++) {
    assert.equal(cls(makeHand({ side: 'right', curl: { ring: 95, pinky: 95 }, thumb: 'in', noise: 0.002, seed })), 'DER_V');
  }
});

test('lateralidad: etiqueta invertida (imagen sin espejo) y validación', () => {
  assert.equal(realSide('Left', true), 'right');
  assert.equal(realSide('Right', true), 'left');
  assert.equal(realSide('Left', false), 'left');
  assert.equal(realSide('x', true), null);
  assert.equal(validHand({ side: 'left', landmarks: [] }), false);
  assert.equal(classifyHand({ side: 'left', landmarks: [{ x: NaN, y: 0 }] }, G).gesture, 'AMBIGUO');
});

test('mano invertida (palma hacia abajo, roll 180) no se toma como avanzar', () => {
  const g = cls(makeHand({ roll: 180 }));
  assert.notEqual(g, 'IZQ_ADELANTE');
  assert.notEqual(g, 'IZQ_ATRAS');
});

test('mano abierta real (dedos algo flexionados) sigue siendo abierta, no ambigua', () => {
  const relaxed = { index: 15, middle: 15, ring: 18, pinky: 20 };      // ~140-150° entre MCP-PIP-punta
  assert.equal(cls(makeHand({ curl: relaxed })), 'IZQ_NEUTRO');
  assert.equal(cls(makeHand({ curl: relaxed, pitch: 40 })), 'IZQ_ADELANTE');
  assert.equal(cls(makeHand({ side: 'right', curl: relaxed })), 'DER_ABIERTA');
  for (let seed = 1; seed < 20; seed++) {
    assert.equal(cls(makeHand({ curl: relaxed, noise: 0.001, seed })), 'IZQ_NEUTRO');   // ~1 mm (la app además suaviza)
  }
});
