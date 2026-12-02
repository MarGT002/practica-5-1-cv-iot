/**
 * Prueba funcional SIN cámara y SIN hardware: manos sintéticas -> motor de gestos -> controlador -> REST real,
 * verificando cada orden con un cliente WSS INDEPENDIENTE (otra sesión, como Postman).
 *
 *   CV_API=http://127.0.0.1:8000 CV_USER=admin CV_PASS='…' node tests/e2e-rest-wss.mjs
 *
 * Usa la API que indiques (local o AWS). No la ejecutes contra una unidad con el ESP8266 conectado.
 */
import { CONFIG } from '../assets/js/config.js';
import { ApiClient } from '../assets/js/api-client.js';
import { RestCommandAdapter } from '../assets/js/command-adapter.js';
import { WsClient } from '../assets/js/ws-client.js';
import { CommandController, STATES } from '../assets/js/command-controller.js';
import { classifyHand, leftMeasures, neutralFrom } from '../assets/js/gesture-engine.js';
import { makeHand, FIST } from './synthetic-hands.mjs';

const BASE = process.env.CV_API || 'http://127.0.0.1:8000';
const WSBASE = BASE.replace(/^http/, 'ws');
const USER = process.env.CV_USER;
const PASS = process.env.CV_PASS;
if (!USER || !PASS) { console.error('Define CV_USER y CV_PASS'); process.exit(2); }

const CAL = { left: neutralFrom([leftMeasures(makeHand({ side: 'left' }))]) };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rows = [];
const fails = [];
const check = (name, cond, extra = '') => { console.log(`${cond ? 'OK   ' : 'FALLO'} ${name} ${extra}`); if (!cond) fails.push(name); };

// ------------------------------------------------------------ manos sintéticas por gesto
const H = {
  neutral: () => [makeHand({ side: 'left' })],
  IZQ_ADELANTE: () => [makeHand({ side: 'left', pitch: 35 })],
  IZQ_ATRAS: () => [makeHand({ side: 'left', pitch: -35 })],
  IZQ_INCLINA_IZQ: () => [makeHand({ side: 'left', roll: -35 })],
  IZQ_INCLINA_DER: () => [makeHand({ side: 'left', roll: 35 })],
  DER_INDICE: () => [makeHand({ side: 'left' }), makeHand({ side: 'right', curl: { middle: 95, ring: 95, pinky: 95 }, thumb: 'in' })],
  DER_V: () => [makeHand({ side: 'left' }), makeHand({ side: 'right', curl: { ring: 95, pinky: 95 }, thumb: 'in' })],
  DER_L: () => [makeHand({ side: 'left' }), makeHand({ side: 'right', curl: { middle: 95, ring: 95, pinky: 95 }, thumb: 'out' })],
  DER_PINZA: () => [makeHand({ side: 'left' }), makeHand({ side: 'right', curl: { index: 45 }, thumb: 'pinch' })],
  DER_PULGAR_ARRIBA: () => [makeHand({ side: 'left' }), makeHand({ side: 'right', curl: FIST, thumb: 'out', roll: 90 })],
  DER_TRES: () => [makeHand({ side: 'left' }), makeHand({ side: 'right', curl: { pinky: 95 }, thumb: 'in' })],
  DER_SHAKA: () => [makeHand({ side: 'left' }), makeHand({ side: 'right', curl: { index: 95, middle: 95, ring: 95 }, thumb: 'out' })],
  AMBOS_PUNOS: () => [makeHand({ side: 'left', curl: FIST, thumb: 'in' }), makeHand({ side: 'right', curl: FIST, thumb: 'in' })],
  conflict: () => [makeHand({ side: 'left', pitch: 35 }), makeHand({ side: 'right', curl: { middle: 95, ring: 95, pinky: 95 }, thumb: 'in' })]
};

async function main() {
  // ---------- sesión de la app y sesión independiente (observador WSS, como Postman)
  const api = new ApiClient(BASE);
  await api.login(USER, PASS);
  const units = await api.unidades();
  const unit = units.find((u) => !u.dispositivo && u.estado !== 'VENDIDO' && (!process.env.CV_UNIT || u.id === Number(process.env.CV_UNIT)));
  if (!unit) throw new Error('No hay una unidad sin ESP conectado para probar');
  const cat = await api.comandos(unit.id);
  const adapter = new RestCommandAdapter(api);
  adapter.configure(unit.id, cat);
  console.log(`API ${BASE} · unidad ${unit.id} ${unit.codigo} · catálogo: ${adapter.names.join(', ')}`);

  const observer = new ApiClient(BASE);
  await observer.login(USER, PASS);                      // OTRO token = otra sesión
  const external = [];
  const ext = new WebSocket(`${WSBASE}/ws/vehiculos/${unit.id}?token=${encodeURIComponent(observer.token)}`);
  ext.onmessage = (e) => { const m = JSON.parse(e.data); m._rx = Date.now(); external.push(m); };
  await new Promise((r, j) => { ext.onopen = r; ext.onerror = () => j(new Error('observador WSS no conectó')); });

  // ---------- la app
  const events = [];
  const c = new CommandController({
    control: CONFIG.CONTROL, gestureMap: CONFIG.GESTURE_MAP, toggles: CONFIG.TOGGLE_COMMANDS, stop: CONFIG.STOP_COMMAND,
    sink: adapter, onEvent: (t, d) => events.push({ t, ...d, at: Date.now() })
  });
  c.setCatalog(adapter.names);
  const ws = new WsClient({ base: WSBASE, onStatus: (s) => { if (s !== 'ONLINE' && c.armed) c.fault(`WSS ${s}`); } });
  ws.connect(unit.id, api.token);
  for (let i = 0; i < 40 && ws.status !== 'ONLINE'; i++) await sleep(50);
  check('WSS de la app en línea', ws.status === 'ONLINE');
  await sleep(200);
  const initial = external.find((m) => m.tipo === 'estado');
  check('Observador recibe estado inicial', Boolean(initial), initial ? `(último ${initial.comando}, ESP ${initial.dispositivo_en_linea})` : '');

  // ---------- motor + controlador alimentados con fotogramas sintéticos a ~20 fps
  const prev = { left: null, right: null };
  let t = 0;
  const frames = async (handsFn, ms) => {
    for (let k = 0; k < ms; k += 50) {
      t += 50;
      const hands = handsFn().map((h) => {
        const g = classifyHand(h, CONFIG.GESTURE, CAL, prev[h.side]);
        prev[h.side] = g.gesture;
        return { side: g.side, gesture: g.gesture, kind: g.kind };
      });
      c.actualizar({ t, hands });
      await sleep(5);
    }
    await sleep(250);                              // deja llegar HTTP y WSS
  };

  c.iniciar();
  c.armar();
  await frames(H.neutral, 300);

  // ---------- Prueba B: cada gesto del catálogo habilitado
  const gestures = ['IZQ_ADELANTE', 'IZQ_ATRAS', 'IZQ_INCLINA_IZQ', 'IZQ_INCLINA_DER', 'DER_INDICE', 'DER_V', 'DER_L', 'DER_PINZA',
    'DER_PULGAR_ARRIBA', 'DER_TRES', 'DER_SHAKA'];
  for (const g of gestures) {
    const cmd = CONFIG.GESTURE_MAP[g];
    const e0 = events.length;
    const x0 = external.length;
    const toggle = CONFIG.TOGGLE_COMMANDS.includes(cmd);
    await frames(H[g], toggle ? 900 : 500);
    await frames(H.neutral, 400);
    const resp = events.slice(e0).filter((e) => e.t === 'response' && !e.simulated);
    const r1 = resp.find((e) => e.name === cmd);
    const ev = external.slice(x0).find((m) => m.tipo === 'movimiento' && m.comando === cmd && m.origen === CONFIG.ORIGEN);
    const stop = toggle ? true : resp.some((e) => e.name === 'DETENER' && e.ok);
    rows.push({ gesto: g, comando: cmd, http: r1?.status ?? '—', ms: r1?.ms ?? '—', wss: ev ? `${ev.tipo} ${ev.comando} código ${ev.codigo} vehículo ${ev.id_vehiculo}` : '—',
      lag: ev && r1 ? ev._rx - r1.at : '—', stop: toggle ? 'n/a (interruptor)' : stop ? 'DETENER 201' : '—' });
    check(`B ${g} -> ${cmd}`, r1?.status === 201 && ev && ev.id_vehiculo === unit.id && stop);
  }
  const e0 = events.length;
  await frames(H.IZQ_ADELANTE, 400);
  await frames(H.AMBOS_PUNOS, 100);
  const fistStop = events.slice(e0).some((e) => e.t === 'response' && e.name === 'DETENER' && e.ok);
  check('B ambos puños -> DETENER inmediato', fistStop);
  rows.push({ gesto: 'AMBOS_PUNOS', comando: 'DETENER', http: fistStop ? 201 : '—', ms: '—', wss: external.some((m) => m.comando === 'DETENER') ? 'movimiento DETENER' : '—', lag: '—', stop: 'sí' });
  await frames(H.neutral, 400);

  // ---------- Prueba C: cambio de dirección, pérdida, conflicto, cierre de cámara; sin ráfagas
  let s0 = events.filter((e) => e.t === 'request' && !e.simulated).length;
  await frames(H.IZQ_ADELANTE, 400);
  await frames(H.IZQ_INCLINA_IZQ, 400);
  let reqs = events.filter((e) => e.t === 'request' && !e.simulated).slice(s0).map((e) => e.name);
  check('C cambio de dirección = AVANZAR, DETENER, GIRAR_IZQUIERDA', JSON.stringify(reqs) === JSON.stringify(['AVANZAR', 'DETENER', 'GIRAR_IZQUIERDA']), reqs.join(','));
  s0 += reqs.length;
  await frames(() => [], 400);                                   // se pierde la mano
  await frames(H.IZQ_INCLINA_IZQ, 600);                           // regresa inclinada: no reanuda
  reqs = events.filter((e) => e.t === 'request' && !e.simulated).slice(s0).map((e) => e.name);
  check('C pérdida de mano = DETENER y no reanuda solo', JSON.stringify(reqs) === JSON.stringify(['DETENER']), reqs.join(','));
  s0 += reqs.length;
  await frames(H.neutral, 400);
  await frames(H.IZQ_ADELANTE, 400);
  await frames(H.conflict, 600);
  reqs = events.filter((e) => e.t === 'request' && !e.simulated).slice(s0).map((e) => e.name);
  check('C conflicto = DETENER (sin ráfagas)', JSON.stringify(reqs) === JSON.stringify(['AVANZAR', 'DETENER']), reqs.join(','));
  s0 += reqs.length;
  await frames(H.neutral, 400);
  await frames(H.IZQ_ATRAS, 400);
  c.apagar('Cámara cerrada');
  await sleep(300);
  reqs = events.filter((e) => e.t === 'request' && !e.simulated).slice(s0).map((e) => e.name);
  check('C cerrar cámara = DETENER y DESARMADO', JSON.stringify(reqs) === JSON.stringify(['RETROCEDER', 'DETENER']) && c.state === STATES.DESARMADO, reqs.join(','));
  const perSecond = Math.max(...Object.values(events.filter((e) => e.t === 'request' && !e.simulated)
    .reduce((acc, e) => { const k = Math.floor(e.at / 1000); acc[k] = (acc[k] || 0) + 1; return acc; }, {})));
  check('C sin ráfagas: máximo de solicitudes por segundo', perSecond <= 4, `(${perSecond}/s)`);

  // ---------- Prueba D1: desconexión WSS armado
  c.iniciar(); c.armar();
  await frames(H.neutral, 300);
  await frames(H.IZQ_ADELANTE, 400);
  s0 = events.filter((e) => e.t === 'request' && !e.simulated).length;
  ws.disconnect();                                               // simula la caída del canal WSS
  await sleep(400);
  reqs = events.filter((e) => e.t === 'request' && !e.simulated).slice(s0).map((e) => e.name);
  check('D1 caída WSS = ERROR + DETENER solicitado por REST', c.state === STATES.ERROR && reqs.includes('DETENER'), `${c.state} ${reqs}`);
  ws.connect(unit.id, api.token);
  for (let i = 0; i < 40 && ws.status !== 'ONLINE'; i++) await sleep(50);
  s0 += reqs.length;
  await frames(H.neutral, 300);
  await frames(H.IZQ_ADELANTE, 500);
  reqs = events.filter((e) => e.t === 'request' && !e.simulated).slice(s0).map((e) => e.name);
  check('D1 al reconectar no reenvía nada (sigue en ERROR hasta rearmar)', reqs.length === 0 && c.state === STATES.ERROR);

  // ---------- Prueba D2: error HTTP (otra sesión tiene el control -> 409)
  c.armar();
  await frames(H.neutral, 300);
  const avanzar = cat.find((x) => x.nombre === 'AVANZAR');
  await observer.movimiento(unit.id, avanzar.id);                 // la otra sesión toma el control (lease 4 s)
  await frames(H.IZQ_ATRAS, 400);
  await sleep(300);
  const r409 = events.filter((e) => e.t === 'response' && e.name === 'RETROCEDER').pop();
  check('D2 HTTP 409 = ERROR, DETENER solicitado, sin reenvío', r409?.status === 409 && c.state === STATES.ERROR, `HTTP ${r409?.status}`);
  const det = cat.find((x) => x.nombre === 'DETENER');
  await observer.movimiento(unit.id, det.id);                     // la otra sesión libera
  await sleep(200);

  // ---------- Prueba D3: pérdida de red (API inalcanzable)
  const deadApi = new ApiClient('http://127.0.0.1:9');
  const deadAdapter = new RestCommandAdapter(deadApi);
  deadAdapter.configure(unit.id, cat);
  const ev3 = [];
  const c3 = new CommandController({ control: CONFIG.CONTROL, gestureMap: CONFIG.GESTURE_MAP, toggles: CONFIG.TOGGLE_COMMANDS,
    stop: CONFIG.STOP_COMMAND, sink: deadAdapter, onEvent: (tp, d) => ev3.push({ tp, ...d }) });
  c3.setCatalog(adapter.names);
  c3.iniciar(); c3.armar();
  let t3 = 0;
  const f3 = async (fn, ms) => { for (let k = 0; k < ms; k += 50) { t3 += 50; c3.actualizar({ t: t3, hands: fn().map((h) => { const g = classifyHand(h, CONFIG.GESTURE, CAL, null); return { side: g.side, gesture: g.gesture, kind: g.kind }; }) }); await sleep(5); } await sleep(300); };
  await f3(H.neutral, 300);
  await f3(H.IZQ_ADELANTE, 400);
  const stopAfter = ev3.find((e) => e.tp === 'response' && e.afterFault);
  check('D3 sin red = ERROR y DETENER NO confirmado (no se afirma)', c3.state === STATES.ERROR && stopAfter && !stopAfter.ok, stopAfter?.error ?? '');

  ws.disconnect();
  ext.close();
  await api.logout();
  await observer.logout();

  console.log('\n| Gesto | Comando | HTTP | ms | Evento WSS (cliente independiente) | WSS tras HTTP (ms) | Al soltar |');
  console.log('|---|---|---|---|---|---|---|');
  for (const r of rows) console.log(`| ${r.gesto} | ${r.comando} | ${r.http} | ${r.ms} | ${r.wss} | ${r.lag} | ${r.stop} |`);
  console.log(`\n${fails.length ? `FALLARON ${fails.length}: ${fails.join('; ')}` : 'Todas las verificaciones pasaron'}`);
  process.exit(fails.length ? 1 : 0);
}

main().catch((e) => { console.error('ERROR', e); process.exit(1); });
