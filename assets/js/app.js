import { CONFIG } from './config.js';
import { Camera } from './camera.js';
import { HandTracker } from './hand-tracker.js';
import { classifyHand, handShape, isoPoints, leftMeasures, neutralFrom, realSide } from './gesture-engine.js';
import { CommandController, STATES } from './command-controller.js';
import { ApiClient } from './api-client.js';
import { RestCommandAdapter } from './command-adapter.js';
import { WsClient } from './ws-client.js';
import * as ui from './ui.js';
import { initTheme } from './theme.js';
import { integrated, goLogin, pickUnit, savePreferredUnit, onSharedLogout } from './site-session.js';

import { mountTwin, MODES } from './twin/twin-viewer.js';

let twin = null;   // gemelo digital 3D (práctica 5.4): DEMO = órdenes simuladas, REAL = eventos WSS
/**
 * Orquestación: conecta cámara → detector → motor de gestos → controlador → adaptador REST, y WSS → interfaz.
 * Cada módulo se puede probar por separado; aquí no hay reglas de gestos ni contratos.
 */
const $ = (id) => document.getElementById(id);
const CAL_KEY = 'cv51.calibracion.v3';     // v3: inclinación por escorzo (ratio0) además de lateralidad y umbral de dedos

// ---------------------------------------------------------------- estado de la página
const api = new ApiClient();
const adapter = new RestCommandAdapter(api);
const camera = new Camera($('video'));
const tracker = new HandTracker();
const ctx = $('overlay').getContext('2d');

let calib = loadCalib();
let unit = null;               // { id, codigo, dispositivo }
let catalogNames = null;
let apiOk = null;
let espOnline = false;
let guestAllowed = null;        // invitado: comandos permitidos por su reserva
const prevGesture = { left: null, right: null };
const smooth = { left: null, right: null };   // landmarks suavizados por mano (reduce el temblor del detector)
const pendingEvents = [];      // HTTP aceptados que esperan su evento WSS
const earlyEvents = [];        // eventos WSS propios que llegaron ANTES que la respuesta HTTP (el backend publica y luego responde)
let calibration = null;        // proceso de calibración en curso
let lastReadout = 0;
let selfTest = false;          // autoprueba local con manos sintéticas (ver abajo)

const controller = new CommandController({
  control: CONFIG.CONTROL,
  gestureMap: CONFIG.GESTURE_MAP,
  toggles: CONFIG.TOGGLE_COMMANDS,
  stop: CONFIG.STOP_COMMAND,
  sink: adapter,
  onEvent: onControllerEvent
});

const ws = new WsClient({
  onStatus: onWsStatus,
  onMessage: onWsMessage,
  onLog: (l, m) => ui.log(l === 'info' ? 'ws' : l, m)
});

api.onExpired = () => {
  controller.fault('La sesión expiró (401)', { tryStop: false });
  ws.disconnect();
  if (integrated) { goLogin(); return; }
  showLogin('Tu sesión expiró. Inicia sesión de nuevo.');
};
// Sitio propio: si se cierra la sesión en CONTROL (u otra pestaña), esta página también la cierra
onSharedLogout(() => { controller.fault('Sesión cerrada en otra pestaña', { tryStop: false }); ws.disconnect(); goLogin(); });

// ---------------------------------------------------------------- arranque
ui.renderLegend(CONFIG.GESTURE_MAP, null);
ui.modeBadge(controller.state);
ui.log('info', `Visión IoT lista. API: ${CONFIG.API_BASE_URL} · MediaPipe ${CONFIG.MEDIAPIPE.VERSION}`);
if (!Camera.supported()) {
  ui.chip('chip-camera', 'bad', 'No disponible', 'Requiere HTTPS/localhost y un navegador con getUserMedia');
  ui.log('error', 'La cámara requiere contexto seguro (HTTPS o localhost) y getUserMedia.');
}
if (calib.at) ui.log('info', `Calibración guardada: ${calibText(calib)}`);
else ui.log('warn', 'Sin calibrar: pulsa «Calibrar» para que avanzar/retroceder sean precisos (es obligatorio para habilitar el envío).');
initTheme();
twin = mountTwin(document.getElementById('twin'), { mode: MODES.DEMO, onStop: () => document.getElementById('btn-stop').click() });
ui.initTabs();
ui.initUserMenu();
bindUi();
checkHealth();
setInterval(checkHealth, CONFIG.HEALTH_INTERVAL_MS);
setInterval(() => { controller.tick(); expireEvents(); }, 100);
if (integrated) {
  // Sesión compartida con CONTROL: sin sesión -> inicio de sesión de CONTROL (y regresa aquí)
  if (!api.loggedIn) goLogin();
  else api.me().then(afterLogin, (e) => { if (e.status !== 401) ui.log('error', `No se pudo validar la sesión: ${e.message}`); });
} else if (api.loggedIn) afterLogin(); else showLogin();
updateArmButton();

// Prueba local de la interfaz completa sin cámara (solo localhost y con ?selftest): inyecta manos sintéticas.
if (['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('selftest')) {
  window.__cv51 = {
    start() { selfTest = true; controller.iniciar(); $('stage-empty').hidden = true; $('overlay').width = 960; $('overlay').height = 540; updateArmButton(); },
    feed(hands, t = performance.now()) { onFrame({ hands, t, fps: 0 }); }
  };
  ui.log('warn', 'Modo de autoprueba local activo (manos sintéticas)');
}

// ---------------------------------------------------------------- cámara y detección
async function startCamera() {
  const btn = $('btn-camera');
  btn.disabled = true;
  try {
    if (!tracker.ready) {
      ui.chip('chip-model', 'wait', 'Cargando…');
      ui.log('info', 'Cargando MediaPipe Hand Landmarker (WASM + modelo)…');
      await tracker.load();
      ui.chip('chip-model', 'ok', `Listo · ${tracker.delegate}`);
      ui.log('ok', `Modelo listo (delegado ${tracker.delegate}, numHands ${CONFIG.MEDIAPIPE.NUM_HANDS}, modo VIDEO)`);
    }
    ui.chip('chip-camera', 'wait', 'Pidiendo permiso…');
    const size = await camera.start({ width: CONFIG.CAMERA.WIDTH, height: CONFIG.CAMERA.HEIGHT });
    camera.onEnded = () => { ui.log('warn', 'La cámara se desconectó'); stopCamera('Cámara desconectada'); };
    $('overlay').width = size.width;                 // el canvas usa la resolución real del video
    $('overlay').height = size.height;
    $('stage').style.setProperty('--ar', `${size.width} / ${size.height}`);
    $('stage-empty').hidden = true;
    ui.chip('chip-camera', 'ok', `${size.width}×${size.height}`);
    ui.log('ok', `Cámara activa ${size.width}×${size.height}`);
    controller.iniciar();
    tracker.onError = (e) => ui.log('error', `Inferencia: ${e?.message || e}`);
    tracker.start(camera.video, onFrame);
    setCameraButton(true);
    $('btn-calibrate').disabled = false;
  } catch (e) {
    ui.chip(tracker.ready ? 'chip-camera' : 'chip-model', 'bad', 'Error');
    ui.log('error', e.message);
    ui.toast(e.message, 'error', 6000);
    setCameraButton(false);
  } finally {
    btn.disabled = false;
    updateArmButton();
  }
}

function stopCamera(reason = 'Cámara cerrada') {
  cancelCalibration();
  tracker.stop();
  camera.stop();
  controller.apagar(reason);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  $('stage-empty').hidden = false;
  $('fps').textContent = '';
  ui.chip('chip-camera', 'off', 'Apagada');
  setCameraButton(false);
  $('btn-calibrate').disabled = true;
  prevGesture.left = prevGesture.right = null;
  showHands([]);
  updateArmButton();
}

function setCameraButton(on) {
  const b = $('btn-camera');
  b.querySelector('span').textContent = on ? 'Cerrar cámara' : 'Iniciar cámara';
  b.querySelector('i').className = `bi ${on ? 'bi-camera-video-off' : 'bi-camera-video'}`;
  b.setAttribute('aria-pressed', String(on));
}

/** Un fotograma NUEVO procesado por el detector. */
function onFrame({ hands, t, fps }) {
  const aspect = camera.video.videoWidth / camera.video.videoHeight || 16 / 9;
  // Lateralidad real; si las dos manos salen del mismo lado, la segunda se marca ambigua
  const seen = new Set();
  const classified = [];
  for (const h of hands) {
    const side = realSide(h.label, calib.inverted);
    if (!side) continue;
    const sm = smoothHand(side, h);
    const hand = { side, landmarks: sm.landmarks, world: sm.world, aspect };
    let g = classifyHand(hand, gestureCfg(), calib, prevGesture[side]);
    if (seen.has(side)) g = { ...g, gesture: 'AMBIGUO', kind: 'ambiguous', metrics: { motivo: 'dos manos con la misma lateralidad' } };
    seen.add(side);
    classified.push({ ...g, landmarks: sm.landmarks, world: sm.world, label: h.label, labelScore: h.labelScore, aspect });
  }
  for (const s of ['left', 'right']) {
    prevGesture[s] = classified.find((c) => c.side === s)?.gesture ?? null;
    if (!seen.has(s)) smooth[s] = null;                 // la mano salió: se reinicia el suavizado
  }

  tracker.draw(ctx, classified, { mirror: $('stage').dataset.mirror === 'true', colors: { left: '#22d3ee', right: '#f0abfc' } });
  if (calibration) { feedCalibration(classified, t); return; }

  controller.actualizar({ t, hands: classified.map(({ side, gesture, kind }) => ({ side, gesture, kind })) });
  if (t - lastReadout > 90) {
    lastReadout = t;
    showHands(classified);
    $('fps').textContent = `${fps} FPS · ${tracker.delegate}`;
  }
}

/** Promedio exponencial de los landmarks (α = CONFIG.SMOOTHING): menos temblor, ~1 fotograma de retardo. */
function smoothHand(side, h) {
  const a = CONFIG.SMOOTHING;
  const prev = smooth[side];
  const mix = (cur, old) => (old ? cur.map((p, i) => ({ x: old[i].x + a * (p.x - old[i].x), y: old[i].y + a * (p.y - old[i].y), z: (old[i].z ?? 0) + a * ((p.z ?? 0) - (old[i].z ?? 0)) })) : cur);
  const out = { landmarks: mix(h.landmarks, prev?.landmarks), world: h.world ? mix(h.world, prev?.world) : null };
  smooth[side] = out;
  return out;
}

const GESTURE_TXT = {
  IZQ_ADELANTE: 'Inclinada hacia la cámara', IZQ_ATRAS: 'Inclinada hacia atrás', IZQ_INCLINA_IZQ: 'Inclinada a la izquierda',
  IZQ_INCLINA_DER: 'Inclinada a la derecha', IZQ_NEUTRO: 'Abierta · neutral', DER_INDICE: 'Índice arriba', DER_V: 'V (índice + medio)',
  DER_L: 'Pinza abierta (L)', DER_PINZA: 'Pinza cerrada (OK)', DER_PULGAR_ARRIBA: 'Pulgar arriba', DER_TRES: 'Tres dedos',
  DER_SHAKA: 'Pulgar + meñique', DER_ABIERTA: 'Abierta · neutral', PUNO: 'Puño', AMBIGUO: 'Ambiguo'
};

function showHands(classified) {
  for (const side of ['left', 'right']) {
    const h = classified.find((c) => c.side === side);
    const id = side === 'left' ? 'ro-left' : 'ro-right';
    if (!h) {
      ui.readout(`${id}-g`, '—');
      ui.setText(`${id}-m`, 'sin detectar');
      continue;
    }
    const cmd = controller.commandFor(h.gesture);
    ui.readout(`${id}-g`, `${GESTURE_TXT[h.gesture] ?? h.gesture}${cmd ? ` → ${cmd}` : ''}`, h.kind === 'ambiguous' ? 'wait' : cmd ? 'ok' : '');
    const m = h.metrics || {};
    const parts = [];
    if (side === 'left' && m.roll !== undefined) parts.push(`roll ${m.roll}° · pitch ${m.pitch}°`);
    if (m.dedos) parts.push(`dedos ${['index', 'middle', 'ring', 'pinky'].map((k) => (m.dedos[k] === true ? '1' : m.dedos[k] === false ? '0' : '?')).join('')}${m.pulgar ? '+P' : ''}`);
    if (side === 'right' && m.pinza !== undefined) parts.push(`pinza ${m.pinza}`);
    parts.push(`heurística ${h.score}`);
    if (m.motivo) parts.push(m.motivo);
    ui.setText(`${id}-m`, parts.join(' · '));
  }
  ui.highlightLegend(classified.map((c) => c.gesture));
}

// ---------------------------------------------------------------- calibración
function startCalibration() {
  if (!camera.active) return;
  if (controller.armed) controller.desarmar('Calibración: envío deshabilitado');
  calibration = { step: 1, since: null, samples: [], label1: null, deadline: performance.now() + 15000 };
  $('calib').hidden = false;
  paintCalibration('Muestra SOLO tu mano IZQUIERDA abierta, dedos hacia arriba, recta y quieta frente a la cámara.');
  ui.log('info', 'Calibración iniciada');
}

function paintCalibration(text, progress = 0) {
  ui.setText('calib-step', `Paso ${calibration.step} de 2`);
  ui.setText('calib-text', text);
  $('calib-progress').style.width = `${Math.round(progress * 100)}%`;
}

function cancelCalibration(msg) {
  if (!calibration) return;
  calibration = null;
  $('calib').hidden = true;
  if (msg) { ui.log('warn', msg); ui.toast(msg, 'warn'); }
}

function feedCalibration(hands, t) {
  const c = calibration;
  if (t > c.deadline) { cancelCalibration('Calibración cancelada: tiempo agotado'); return; }
  if (hands.length !== 1) { c.since = null; c.samples = []; paintCalibration(hands.length ? 'Muestra UNA sola mano.' : (c.step === 1 ? 'Muestra SOLO tu mano IZQUIERDA abierta.' : 'Ahora muestra SOLO tu mano DERECHA abierta.')); return; }
  const h = hands[0];
  const pts = isoPoints(h);
  const img = h.landmarks.map((p) => ({ x: p.x * h.aspect, y: p.y, z: 0 }));
  const angles = Object.values(handShape(pts, img, CONFIG.GESTURE).angles);
  const open = Math.min(...angles) >= 105 && avg(angles) >= 125;      // mano abierta, aunque no perfectamente recta
  if (!open) { c.since = null; c.samples = []; paintCalibration('Abre la mano y separa un poco los dedos.'); return; }
  (c.angles ??= []).push(Math.min(...angles));
  if (c.step === 2 && h.label === c.label1) { c.since = null; c.samples = []; paintCalibration('Esa parece la misma mano. Muestra la DERECHA.'); return; }
  c.since ??= t;
  c.samples.push(leftMeasures(h));
  const p = Math.min(1, (t - c.since) / 1500);
  paintCalibration(c.step === 1 ? 'Mantén la mano IZQUIERDA quieta…' : 'Mantén la mano DERECHA quieta…', p);
  if (p < 1) return;

  if (c.step === 1) {
    const neutral = neutralFrom(c.samples);
    if (Math.abs(neutral.roll0) > 35) { c.since = null; c.samples = []; paintCalibration('La mano está muy girada. Ponla recta, dedos hacia arriba.'); return; }
    Object.assign(c, { step: 2, since: null, samples: [], label1: h.label, neutral, deadline: t + 15000 });
    paintCalibration('Ahora muestra SOLO tu mano DERECHA abierta.');
    return;
  }
  const inverted = c.label1 === 'Right';        // MediaPipe llamó "Right" a tu mano izquierda -> imagen sin espejo
  // Ángulo de "dedo extendido" adaptado a la mano de la persona: un poco por debajo del mínimo medido con la mano abierta
  const fingerExt = Math.round(Math.max(120, Math.min(160, avg(c.angles) - 12)));
  calib = { inverted, left: c.neutral, fingerExt, at: new Date().toISOString() };
  try { localStorage.setItem(CAL_KEY, JSON.stringify(calib)); } catch { /* */ }
  calibration = null;
  $('calib').hidden = true;
  const msg = `Calibrado: ${calibText(calib)}`;
  ui.log('ok', msg);
  ui.toast('Calibración guardada', 'ok');
}

const avg = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1);

function calibText(c) {
  return `neutro roll ${Math.round(c.left.roll0)}°, proporción palma ${c.left.ratio0.toFixed(2)} · dedo extendido ≥ ${c.fingerExt}° · lateralidad ${c.inverted ? 'invertida' : 'directa'}`;
}

/** Umbrales efectivos: los de config.js con el ángulo de dedo extendido medido en la calibración. */
function gestureCfg() {
  return calib.fingerExt ? { ...CONFIG.GESTURE, FINGER_EXTENDED_DEG: calib.fingerExt } : CONFIG.GESTURE;
}

function loadCalib() {
  try {
    const c = JSON.parse(localStorage.getItem(CAL_KEY) || 'null');
    if (c && typeof c.inverted === 'boolean' && Number.isFinite(c.left?.roll0) && Number.isFinite(c.left?.ratio0)
      && Number.isFinite(c.left?.depth0) && Number.isFinite(c.fingerExt)) return c;
  } catch { /* */ }
  return { inverted: CONFIG.HANDEDNESS_INVERTED, left: null, at: null };          // left null = neutro por defecto
}

// ---------------------------------------------------------------- eventos del controlador
function onControllerEvent(type, d) {
  twinHook(type, d);
  switch (type) {
    case 'state':
      ui.modeBadge(d.state);
      $('btn-arm').setAttribute('aria-pressed', String(d.state === STATES.ARMADO || d.state === STATES.ENVIANDO));
      $('btn-local').setAttribute('aria-pressed', String(!(d.state === STATES.ARMADO || d.state === STATES.ENVIANDO)));
      if (d.reason) ui.log(d.state === STATES.ERROR ? 'error' : d.state === STATES.ARMADO ? 'ok' : 'info', `[${d.state}] ${d.reason}`);
      if (d.state === STATES.ERROR) ui.toast(`Envío deshabilitado: ${d.reason}`, 'error', 6000);
      updateArmButton();
      break;
    case 'intent':
      if (d.phase === 'filtering' && d.command) ui.readout('ro-cmd', `${d.command} …`, 'wait', 'Estabilizando gesto (filtro temporal)');
      else if (d.phase === 'conflict') ui.readout('ro-cmd', 'CONFLICTO → DETENER', 'bad', 'Desplazamiento y mecanismo a la vez');
      else if (d.phase === 'stop') ui.readout('ro-cmd', 'DETENER (ambos puños)', 'bad', 'Prioridad inmediata');
      else if (d.phase === 'stable') {
        ui.readout('ro-cmd', d.active ?? (d.command && !d.latched ? d.command : '—'), d.active ? 'ok' : '',
          d.latched ? 'Enclavado: muestra un gesto neutral para continuar' : d.active ? 'Movimiento activo' : 'Sin movimiento activo');
      }
      break;
    case 'request':
      ui.log(d.simulated ? 'sim' : 'info', `${d.simulated ? 'SIMULADO' : 'POST'} #${d.seq} ${d.name}${d.why ? ` (${d.why})` : ''}${d.reason ? ` (${d.reason})` : ''}`);
      if (!d.simulated) ui.readout('ro-http', `#${d.seq} ${d.name} · enviando…`, 'wait');
      break;
    case 'response':
      if (d.simulated) { ui.readout('ro-http', `${d.name} · simulado (modo local)`, 'sim', 'No se llamó a la API'); break; }
      if (d.late) { ui.log('warn', `Respuesta tardía #${d.seq} ${d.name} ignorada (HTTP ${d.status || 'sin respuesta'})`); break; }
      if (d.ok) {
        ui.readout('ro-http', `HTTP ${d.status} · ${d.name} · ${d.ms} ms`, 'ok', 'Aceptado por la API (no implica movimiento físico)');
        ui.log('ok', `HTTP ${d.status} #${d.seq} ${d.name} aceptado en ${d.ms} ms${d.afterFault ? ' (DETENER de seguridad)' : ''}`);
        const early = earlyEvents.findIndex((e) => e.name === d.name);
        if (early >= 0) {
          const e = earlyEvents.splice(early, 1)[0];
          ui.log('ws', `Evento WSS ${d.name} = #${d.seq} (llegó ${Math.round(performance.now() - e.at)} ms antes que la respuesta HTTP)`);
          ui.readout('ro-ws', $('ro-ws').textContent, 'ok', `origen ${CONFIG.ORIGEN} · corresponde a #${d.seq} (el evento llegó antes que la respuesta HTTP)`);
        } else {
          pendingEvents.push({ seq: d.seq, name: d.name, at: performance.now() });
        }
      } else {
        const txt = d.status ? `HTTP ${d.status}` : (d.error || 'sin respuesta');
        ui.readout('ro-http', `${txt} · ${d.name}`, 'bad', d.afterFault ? 'DETENER de seguridad NO confirmado: no se puede afirmar que se detuvo' : 'Rechazado o sin respuesta');
        ui.log('error', `#${d.seq} ${d.name}: ${txt}${d.body?.detail ? ` · ${d.body.detail}` : ''}${d.afterFault ? ' · sin canal: no se afirma DETENER remoto' : ''}`);
      }
      break;
    case 'log':
      ui.log(d.level, d.msg);
      break;
    default:
  }
}

function expireEvents() {
  const now = performance.now();
  while (earlyEvents.length && now - earlyEvents[0].at > CONFIG.EVENT_WAIT_MS) earlyEvents.shift();
  while (pendingEvents.length && now - pendingEvents[0].at > CONFIG.EVENT_WAIT_MS) {
    const p = pendingEvents.shift();
    ui.log('warn', `Discrepancia: #${p.seq} ${p.name} fue aceptado pero no llegó su evento WSS en ${CONFIG.EVENT_WAIT_MS / 1000} s`);
  }
}

// ---------------------------------------------------------------- WSS
function onWsStatus(status, prev, reason) {
  twin?.connection(status === 'ONLINE');
  const map = { ONLINE: ['ok', 'En línea'], CONNECTING: ['wait', 'Conectando'], RETRY: ['wait', 'Reintentando'], FAILED: ['bad', 'Falló'], OFFLINE: ['off', 'Desconectado'] };
  const [s, txt] = map[status] ?? ['off', status];
  ui.chip('chip-ws', s, txt, reason || undefined);
  if (reason) ui.log(status === 'FAILED' ? 'error' : 'warn', reason);
  if (status !== 'ONLINE' && controller.armed) controller.fault(`WSS ${txt.toLowerCase()}${reason ? `: ${reason}` : ''}`);
  if (status === 'ONLINE' && prev && prev !== 'CONNECTING') ui.log('info', 'WSS reconectado. El envío sigue deshabilitado: rearma manualmente (no se reenvía nada).');
  updateArmButton();
}

function onWsMessage(m) {
  twin?.wss(m);
  const hora = typeof m.timestamp === 'string' ? new Date(m.timestamp).toLocaleTimeString('es-MX', { hour12: false }) : '';
  switch (m.tipo) {
    case 'estado':
      setEsp(m.dispositivo_en_linea);
      ui.readout('ro-ws', `estado · último ${m.comando ?? '—'} · ${hora}`, '', 'Estado inicial emitido por el backend al conectar');
      break;
    case 'dispositivo':
      setEsp(m.conectado);
      ui.log('ws', `WSS dispositivo · ESP ${m.conectado ? 'conectado' : 'desconectado'}`);
      break;
    case 'movimiento': {
      const mine = m.origen === CONFIG.ORIGEN;
      let match = null;
      if (mine) {
        const i = pendingEvents.findIndex((p) => p.name === m.comando);
        if (i >= 0) match = pendingEvents.splice(i, 1)[0];
        else earlyEvents.push({ name: m.comando, at: performance.now() });
      }
      const lag = match ? ` · +${Math.round(performance.now() - match.at)} ms tras HTTP` : '';
      ui.readout('ro-ws', `movimiento · ${m.comando} (código ${m.codigo}) · vehículo ${m.id_vehiculo} · ${hora}`, mine ? 'ok' : '',
        `origen ${m.origen}${match ? ` · corresponde a #${match.seq}${lag}` : mine ? '' : ' · enviado por otra fuente'}`);
      ui.log('ws', `WSS movimiento ${m.comando} código ${m.codigo} origen ${m.origen}${match ? ` = #${match.seq}${lag}` : ''}`);
      break;
    }
    case 'acceso_revocado':
    case 'reserva_fin':
      controller.fault(`El backend revocó el acceso (${m.tipo})`);
      break;
    default:
      ui.log('ws', `WSS ${m.tipo}${m.comando ? ` ${m.comando}` : ''}`);
  }
}

function setEsp(online) {
  if (typeof online !== 'boolean') return;
  espOnline = online;
  const hw = CONFIG.ALLOW_HARDWARE;
  ui.chip('chip-esp', online ? (hw ? 'ok' : 'bad') : (hw ? 'off' : 'ok'), online ? 'EN LÍNEA' : 'Desconectado',
    online ? (hw ? 'El microcontrolador está conectado: las órdenes confirmadas mueven el carrito real' : 'El microcontrolador de esta unidad está conectado: la práctica no debe mover hardware')
      : (hw ? 'El carrito real no está conectado' : 'Sin hardware conectado (correcto para la práctica)'));
  if (online && controller.armed && !CONFIG.ALLOW_HARDWARE) controller.fault('El ESP8266 de esta unidad se conectó: envío bloqueado (práctica sin hardware)');
  updateArmButton();
}

// ---------------------------------------------------------------- salud API / RDS
async function checkHealth() {
  try {
    await api.health();
    apiOk = true;
    ui.chip('chip-api', 'ok', 'En línea');
  } catch (e) {
    apiOk = false;
    ui.chip('chip-api', 'bad', 'Caída', e.message);
    if (controller.armed) controller.fault(`API no responde: ${e.message}`);
  }
  try {
    await api.healthDb();
    ui.chip('chip-rds', 'ok', 'Disponible');
  } catch (e) {
    if (e.status === 404) ui.chip('chip-rds', 'off', 'Sin verificar', 'El backend no expone diagnóstico de base de datos');
    else ui.chip('chip-rds', apiOk ? 'bad' : 'off', apiOk ? 'No disponible' : 'Sin verificar', e.message);
  }
  updateArmButton();
}

// ---------------------------------------------------------------- sesión y unidad
function showLogin(msg) {
  $('login-form').hidden = false;
  $('session-box').hidden = true;
  unit = null;
  ui.chip('chip-unit', 'off', '—');
  if (msg) { $('login-error').textContent = msg; $('login-error').hidden = false; }
  ui.chip('chip-ws', 'off', 'Desconectado');
  ui.chip('chip-esp', 'off', '—');
  updateArmButton();
}

async function login(e) {
  e.preventDefault();
  const user = $('login-user').value.trim();
  const pass = $('login-pass').value;
  $('login-error').hidden = true;
  if (!user || !pass) { $('login-error').textContent = 'Escribe usuario y contraseña.'; $('login-error').hidden = false; return; }
  $('login-submit').disabled = true;
  try {
    await api.login(user, pass);
    $('login-pass').value = '';
    ui.log('ok', `Sesión iniciada como ${api.user.nombre} (${api.user.tipo})`);
    await afterLogin();
  } catch (err) {
    $('login-error').textContent = err.status === 401 ? 'Usuario o contraseña incorrectos.' : err.message;
    $('login-error').hidden = false;
  } finally {
    $('login-submit').disabled = false;
  }
}

async function afterLogin() {
  $('login-form').hidden = true;
  $('session-box').hidden = false;
  ui.setUser(api.user);
  try {
    let list;
    guestAllowed = null;
    if (api.user?.tipo === 'INVITADO') {
      // Invitado: solo la unidad de exhibición de su reserva y sus comandos permitidos (los impone el backend)
      if (!integrated) { showLogin('Usa una cuenta de Administrador o Usuario.'); return; }
      let r = null;
      try { r = await api.reserva(); } catch (e) { if (e.status !== 404) throw e; }
      if (!r?.id) {
        ui.setText('unit-note', 'No tienes una unidad reservada. Resérvala en el catálogo de CONTROL.');
        $('unit-note').dataset.s = 'bad';
        ui.log('warn', 'Invitado sin reserva vigente: reserva una unidad de exhibición en CONTROL (Catálogo).');
        return;
      }
      guestAllowed = r.permitidos ? new Set(r.permitidos) : null;
      list = [{ id: r.id, codigo: 'Exhibición', nombre: 'Unidad reservada', modelo: '', estado: 'EXHIBICION', activo: true, dispositivo: false }];
    } else {
      list = await api.unidades();        // Admin: inventario · Usuario: solo sus vehículos (lo filtra el backend)
    }
    const sel = $('unit-select');
    sel.replaceChildren(...list.map((u) => ui.el('option', { value: u.id },
      `${u.dispositivo ? '● ' : ''}${u.codigo} · ${u.modelo || u.nombre}${u.estado ? ` · ${u.estado}` : ''}`)));
    sel.disabled = list.length < 2;
    if (!list.length) { ui.setText('unit-note', 'Esta cuenta no tiene unidades.'); return; }
    // Misma unidad que CONTROL (y que el otro dispositivo con la misma cuenta)
    const pick = pickUnit(list);
    sel.value = String(pick.id);
    await selectUnit(pick.id);
  } catch (err) {
    ui.log('error', `No se pudieron cargar las unidades: ${err.message}`);
  }
}

async function selectUnit(id) {
  twin?.setVehicle(id);
  if (controller.armed) controller.desarmar('Cambio de unidad: envío deshabilitado');
  pendingEvents.length = 0;
  catalogNames = null;
  controller.setCatalog([]);
  unit = null;
  updateArmButton();
  ws.disconnect();
  try {
    const [v, cat] = await Promise.all([api.vehiculo(id), api.comandos(id)]);
    unit = { id: v.id, nombre: v.nombre, codigo: v.codigo };
    savePreferredUnit(v.id);
    adapter.configure(v.id, guestAllowed ? cat.filter((c) => guestAllowed.has(c.nombre)) : cat);
    ui.chip('chip-unit', 'ok', v.codigo || `#${v.id}`, v.nombre);
    catalogNames = new Set(adapter.names);
    controller.setCatalog(adapter.names);
    ui.renderLegend(CONFIG.GESTURE_MAP, catalogNames);
    setEsp(v.dispositivo);
    const missing = Object.values(CONFIG.GESTURE_MAP).filter((n) => !catalogNames.has(n));
    ui.setText('unit-note', `${cat.length} comandos en el catálogo${missing.length ? ` · sin: ${missing.join(', ')}` : ' · todos los gestos habilitados'}`);
    $('unit-note').dataset.s = missing.length ? 'bad' : 'ok';
    ui.log('info', `Unidad ${v.id} ${v.codigo} (${v.nombre}): catálogo ${[...catalogNames].join(', ')}`);
    ws.connect(v.id, api.token);
  } catch (err) {
    ui.setText('unit-note', err.message);
    $('unit-note').dataset.s = 'bad';
    ui.log('error', `Unidad ${id}: ${err.message}`);
  }
  updateArmButton();
}

async function logout() {
  controller.desarmar('Sesión cerrada');
  ws.disconnect();
  await api.logout();                       // en el sitio propio también cierra la sesión de CONTROL
  ui.log('info', 'Sesión cerrada');
  if (integrated) { goLogin(); return; }
  showLogin();
}

// ---------------------------------------------------------------- armado
function armBlockers() {
  const r = [];
  if (!camera.active && !selfTest) r.push('cámara apagada');
  if (!tracker.ready && !selfTest) r.push('modelo sin cargar');
  if (!api.loggedIn) r.push('sin sesión');
  if (!unit) r.push('sin unidad');
  if (!catalogNames?.size) r.push('sin catálogo');
  if (ws.status !== 'ONLINE') r.push('WSS no está en línea');
  if (apiOk !== true) r.push('API AWS no verificada');
  if (espOnline && !CONFIG.ALLOW_HARDWARE) r.push('el ESP8266 de esta unidad está en línea (la práctica no conecta hardware)');
  if (calibration) r.push('calibración en curso');
  else if (!calib.at && !selfTest) r.push('falta calibrar (botón Calibrar)');
  return r;
}

function updateArmButton() {
  const blockers = armBlockers();
  const b = $('btn-arm');
  b.title = blockers.length && !controller.armed ? `No disponible: ${blockers.join(', ')}` : 'Envía los comandos reales a la API';
}

function toggleArm() {
  if (controller.armed) { controller.desarmar('Envío deshabilitado por el usuario'); return; }
  const blockers = armBlockers();
  if (blockers.length) {
    const msg = `No se puede habilitar el envío: ${blockers.join(', ')}`;
    ui.log('warn', msg);
    ui.toast(msg, 'warn', 5000);
    return;
  }
  controller.armar();
}

function emergencyStop(reason) {
  controller.detener(reason);
  ui.readout('ro-cmd', 'DETENER', 'bad', reason);
}

// ---------------------------------------------------------------- enlaces de interfaz
function bindUi() {
  $('btn-camera').addEventListener('click', () => (camera.active ? stopCamera() : startCamera()));
  $('btn-calibrate').addEventListener('click', startCalibration);
  $('calib-cancel').addEventListener('click', () => cancelCalibration('Calibración cancelada'));
  $('btn-mirror').addEventListener('click', () => {
    const on = $('stage').dataset.mirror !== 'true';
    $('stage').dataset.mirror = String(on);
    $('btn-mirror').setAttribute('aria-pressed', String(on));
    ui.log('info', `Vista espejo ${on ? 'activada' : 'desactivada'} (la lateralidad no cambia)`);
  });
  $('btn-local').addEventListener('click', () => controller.desarmar('Modo local'));
  $('btn-arm').addEventListener('click', toggleArm);
  $('btn-stop').addEventListener('click', () => emergencyStop('DETENER (botón)'));
  $('btn-log-clear').addEventListener('click', ui.clearLog);
  $('login-form').addEventListener('submit', login);
  $('btn-logout').addEventListener('click', logout);
  $('unit-select').addEventListener('change', (e) => selectUnit(Number(e.target.value)));

  // DETENER por teclado: Espacio o Escape (Espacio no se intercepta dentro de campos de texto)
  // (Espacio tiene prioridad sobre el botón enfocado: no lo activa, solo detiene)
  const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || (e.code === 'Space' && !typing())) {
      e.preventDefault();
      if (!e.repeat) emergencyStop(`DETENER (tecla ${e.key === 'Escape' ? 'Escape' : 'Espacio'})`);
    }
  }, true);
  document.addEventListener('keyup', (e) => { if (e.code === 'Space' && !typing()) e.preventDefault(); }, true);

  // No confiar en el cierre de la página para detener: se solicita DETENER mientras aún hay canal
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && (controller.armed || controller.active)) emergencyStop('Página oculta');
  });
  window.addEventListener('pagehide', () => { if (controller.armed) controller.detener('Cierre de página'); });
  window.addEventListener('offline', () => {
    ui.chip('chip-api', 'bad', 'Sin red');
    if (controller.armed) controller.fault('Se perdió la conexión de red (no se puede afirmar un DETENER remoto)');
  });
  window.addEventListener('online', () => { ui.log('info', 'Red restablecida. El envío sigue deshabilitado hasta rearmar.'); checkHealth(); });
}

/** Gemelo 3D: en modo local las órdenes simuladas lo mueven (DEMO); con envío real solo los eventos WSS (REAL). */
function twinHook(type, d) {
  if (!twin) return;
  if (type === 'request' && d.simulated) twin.local(d.name);
  if (type === 'state' || type === 'armed') twin.setMode(controller.armed ? MODES.REAL : MODES.DEMO);
}
