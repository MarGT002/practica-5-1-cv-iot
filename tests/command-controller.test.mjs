/**
 * Pruebas del controlador: filtro temporal, arbitraje, DETENER, pérdida, fallos y respuestas tardías.
 * Reloj y adaptador falsos: no hay red ni DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { CommandController, STATES } from '../assets/js/command-controller.js';
import { CONFIG } from '../assets/js/config.js';

const tick = () => new Promise((r) => setImmediate(r));

function rig({ status = 201, fail = false, control = {} } = {}) {
  const sent = [];
  const events = [];
  let now = 0;
  const resolvers = [];
  const sink = {
    manual: false,
    send(name) {
      sent.push(name);
      if (sink.manual) return new Promise((res, rej) => resolvers.push({ name, res, rej }));
      return fail ? Promise.reject(new Error('sin red')) : Promise.resolve({ status, body: {} });
    }
  };
  const c = new CommandController({
    control: { ...CONFIG.CONTROL, ...control }, gestureMap: CONFIG.GESTURE_MAP, toggles: CONFIG.TOGGLE_COMMANDS,
    stop: CONFIG.STOP_COMMAND, sink, now: () => now, onEvent: (t, d) => events.push([t, d])
  });
  c.setCatalog(Object.values(CONFIG.GESTURE_MAP));
  const frame = (hands, dt = 50) => { now += dt; return c.actualizar({ t: now, hands }); };
  const hold = async (hands, ms, dt = 50) => { for (let t = 0; t < ms; t += dt) { frame(hands, dt); await tick(); } };
  return { c, sent, events, frame, hold, sink, resolvers, setNow: (v) => { now = v; }, get now() { return now; } };
}

const L = (gesture, kind = 'move') => ({ side: 'left', gesture, kind });
const R = (gesture, kind = 'move') => ({ side: 'right', gesture, kind });
const NEU_L = L('IZQ_NEUTRO', 'neutral');
const NEU_R = R('DER_ABIERTA', 'neutral');
const FIST_L = L('PUNO', 'fist');
const FIST_R = R('PUNO', 'fist');

async function armed(o) {
  const r = rig(o);
  r.c.iniciar();
  r.c.armar();
  await r.hold([NEU_L], 300);           // neutral visible: libera el enclavamiento inicial
  r.sent.length = 0;
  return r;
}

test('inicia DESARMADO; la cámara lo pone en LOCAL; LOCAL simula sin llamar a la API', async () => {
  const r = rig();
  assert.equal(r.c.state, STATES.DESARMADO);
  r.c.iniciar();
  assert.equal(r.c.state, STATES.LOCAL);
  await r.hold([NEU_L], 300);
  await r.hold([L('IZQ_ADELANTE')], 400);
  assert.deepEqual(r.sent, []);
  assert.ok(r.events.some(([t, d]) => t === 'request' && d.simulated && d.name === 'AVANZAR'));
});

test('filtro de 250 ms: un gesto breve no envía', async () => {
  const r = await armed();
  await r.hold([L('IZQ_ADELANTE')], 200);
  await r.hold([NEU_L], 100);
  assert.deepEqual(r.sent, []);
});

test('gesto estable envía UNA vez (sin ráfagas ni duplicados) y neutral envía DETENER', async () => {
  const r = await armed();
  await r.hold([L('IZQ_ADELANTE')], 2000);           // 40 fotogramas
  assert.deepEqual(r.sent, ['AVANZAR']);
  await r.hold([NEU_L], 300);
  assert.deepEqual(r.sent, ['AVANZAR', 'DETENER']);
});

test('cambio de dirección: DETENER y luego la nueva orden', async () => {
  const r = await armed();
  await r.hold([L('IZQ_ADELANTE')], 300);
  await r.hold([L('IZQ_INCLINA_IZQ')], 300);
  assert.deepEqual(r.sent, ['AVANZAR', 'DETENER', 'GIRAR_IZQUIERDA']);
});

test('pérdida de la mano > 200 ms: DETENER y no reanuda solo', async () => {
  const r = await armed();
  await r.hold([L('IZQ_ADELANTE')], 300);
  await r.hold([], 250);
  assert.deepEqual(r.sent, ['AVANZAR', 'DETENER']);
  await r.hold([L('IZQ_ADELANTE')], 600);            // la mano vuelve inclinada: NO reanuda
  assert.deepEqual(r.sent, ['AVANZAR', 'DETENER']);
  assert.equal(r.c.latched, true);
  await r.hold([NEU_L], 300);                         // gesto neutral visible desbloquea
  await r.hold([L('IZQ_ADELANTE')], 300);
  assert.deepEqual(r.sent, ['AVANZAR', 'DETENER', 'AVANZAR']);
});

test('pérdida breve (< 200 ms) no detiene', async () => {
  const r = await armed();
  await r.hold([L('IZQ_ADELANTE')], 300);
  await r.hold([], 100);
  await r.hold([L('IZQ_ADELANTE')], 300);
  assert.deepEqual(r.sent, ['AVANZAR']);
});

test('gesto ambiguo sostenido con movimiento activo: DETENER', async () => {
  const r = await armed();
  await r.hold([L('IZQ_ADELANTE')], 300);
  await r.hold([L('AMBIGUO', 'ambiguous')], 300);
  assert.deepEqual(r.sent, ['AVANZAR', 'DETENER']);
});

test('conflicto: desplazamiento + mecanismo a la vez = DETENER inmediato', async () => {
  const r = await armed();
  await r.hold([L('IZQ_ADELANTE')], 300);
  r.frame([L('IZQ_ADELANTE'), R('DER_INDICE')]);
  await tick();
  assert.deepEqual(r.sent, ['AVANZAR', 'DETENER']);
  await r.hold([L('IZQ_ADELANTE'), R('DER_INDICE')], 500);
  assert.deepEqual(r.sent, ['AVANZAR', 'DETENER']);    // sin ráfagas durante el conflicto
});

test('ambos puños: DETENER inmediato (sin esperar el filtro)', async () => {
  const r = await armed();
  await r.hold([L('IZQ_ADELANTE')], 300);
  r.frame([FIST_L, FIST_R], 10);
  await tick();
  assert.deepEqual(r.sent, ['AVANZAR', 'DETENER']);
});

test('botón DETENER: envía, desarma y exige rearme manual', async () => {
  const r = await armed();
  await r.hold([L('IZQ_INCLINA_DER')], 300);
  r.c.detener('botón');
  await tick();
  assert.deepEqual(r.sent, ['GIRAR_DERECHA', 'DETENER']);
  assert.equal(r.c.state, STATES.LOCAL);
  await r.hold([NEU_L], 300);
  await r.hold([L('IZQ_ADELANTE')], 300);
  assert.deepEqual(r.sent, ['GIRAR_DERECHA', 'DETENER']);   // en LOCAL ya no llama a la API
});

test('interruptores: un disparo por gesto sostenido (600 ms) y no con movimiento activo', async () => {
  const r = await armed();
  await r.hold([NEU_L, R('DER_TRES', 'toggle')], 500);
  assert.deepEqual(r.sent, []);
  await r.hold([NEU_L, R('DER_TRES', 'toggle')], 2000);
  assert.deepEqual(r.sent, ['LUCES']);
  await r.hold([NEU_L, NEU_R], 300);
  await r.hold([NEU_L, R('DER_TRES', 'toggle')], 700);
  assert.deepEqual(r.sent, ['LUCES', 'LUCES']);
  await r.hold([L('IZQ_ADELANTE'), NEU_R], 300);
  await r.hold([L('IZQ_ADELANTE'), R('DER_SHAKA', 'toggle')], 800);
  assert.deepEqual(r.sent, ['LUCES', 'LUCES', 'AVANZAR']);
});

test('mecanismo con la mano derecha', async () => {
  const r = await armed();
  await r.hold([NEU_L, R('DER_PINZA')], 300);
  await r.hold([NEU_L, NEU_R], 300);
  assert.deepEqual(r.sent, ['CERRAR_PALA', 'DETENER']);
});

test('error HTTP: pasa a ERROR, intenta DETENER y no reenvía nada', async () => {
  const r = await armed({ status: 409 });
  await r.hold([L('IZQ_ADELANTE')], 300);
  await tick(); await tick();
  assert.equal(r.c.state, STATES.ERROR);
  assert.deepEqual(r.sent, ['AVANZAR', 'DETENER']);
  await r.hold([NEU_L], 300);
  await r.hold([L('IZQ_ATRAS')], 600);
  assert.deepEqual(r.sent, ['AVANZAR', 'DETENER']);
});

test('sin red: ERROR; el DETENER de seguridad falla y queda registrado (no se afirma)', async () => {
  const r = await armed({ fail: true });
  await r.hold([L('IZQ_ADELANTE')], 300);
  await tick(); await tick();
  assert.equal(r.c.state, STATES.ERROR);
  const resp = r.events.filter(([t, d]) => t === 'response' && d.afterFault);
  assert.equal(resp.length, 1);
  assert.equal(resp[0][1].ok, false);
});

test('fallo de WSS armado: desarma, invalida pendientes, solicita DETENER y exige rearme', async () => {
  const r = await armed();
  await r.hold([L('IZQ_ADELANTE')], 300);
  r.c.fault('WSS desconectado');
  await tick();
  assert.equal(r.c.state, STATES.ERROR);
  assert.deepEqual(r.sent, ['AVANZAR', 'DETENER']);
  await r.hold([NEU_L], 300);
  await r.hold([L('IZQ_ADELANTE')], 300);
  assert.deepEqual(r.sent, ['AVANZAR', 'DETENER']);    // reconectar no reproduce comandos
  r.c.armar();
  await r.hold([L('IZQ_ADELANTE')], 300);
  assert.deepEqual(r.sent, ['AVANZAR', 'DETENER']);    // tras rearmar exige neutral primero
});

test('respuesta tardía tras DETENER se ignora', async () => {
  const r = await armed();
  r.sink.manual = true;
  await r.hold([L('IZQ_ADELANTE')], 300);
  r.c.detener('botón');
  r.resolvers.find((x) => x.name === 'DETENER').res({ status: 201, body: {} });
  await tick();
  r.resolvers.find((x) => x.name === 'AVANZAR').res({ status: 500, body: {} });   // llega tarde y con error
  await tick();
  const late = r.events.find(([t, d]) => t === 'response' && d.name === 'AVANZAR');
  assert.equal(late[1].late, true);
  assert.notEqual(r.c.state, STATES.ERROR);
});

test('un solo envío en vuelo: lo pendiente se reemplaza por lo último', async () => {
  const r = await armed();
  r.sink.manual = true;
  await r.hold([NEU_L, R('DER_INDICE')], 300);                 // SUBIR_BRAZO en vuelo
  await r.hold([NEU_L, R('DER_V')], 300);                       // DETENER (paralelo) + BAJAR pendiente
  assert.deepEqual(r.sent, ['SUBIR_BRAZO', 'DETENER']);
  r.resolvers.forEach((x) => x.res({ status: 201, body: {} }));
  await tick(); await tick();
  assert.deepEqual(r.sent, ['SUBIR_BRAZO', 'DETENER', 'BAJAR_BRAZO']);
});

test('vigilancia: sin fotogramas con movimiento activo -> DETENER', async () => {
  const r = await armed();
  await r.hold([L('IZQ_ADELANTE')], 300);
  r.c.tick(r.now + 600);
  await tick();
  assert.deepEqual(r.sent, ['AVANZAR', 'DETENER']);
});

test('cerrar cámara con movimiento: DETENER y DESARMADO', async () => {
  const r = await armed();
  await r.hold([L('IZQ_ADELANTE')], 300);
  r.c.apagar('Cámara cerrada');
  await tick();
  assert.deepEqual(r.sent, ['AVANZAR', 'DETENER']);
  assert.equal(r.c.state, STATES.DESARMADO);
});

test('gesto sin comando en el catálogo queda deshabilitado', async () => {
  const r = await armed();
  r.c.setCatalog(['DETENER', 'AVANZAR']);
  await r.hold([NEU_L, R('DER_INDICE')], 400);
  assert.deepEqual(r.sent, []);
  assert.equal(r.c.commandFor('DER_INDICE'), null);
});

test('REPEAT_MS opcional mantiene la orden (para el carrito físico)', async () => {
  const r = await armed({ control: { REPEAT_MS: 600 } });
  await r.hold([L('IZQ_ADELANTE')], 1600);
  assert.ok(r.sent.filter((n) => n === 'AVANZAR').length >= 2);
  assert.ok(r.sent.length <= 4);
});
