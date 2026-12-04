/**
 * Interfaz: solo DOM. Todo texto remoto se escribe con textContent (nunca innerHTML).
 */
const $ = (id) => document.getElementById(id);

export function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'dataset') Object.assign(n.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return n;
}

/** Leyenda de gestos (correspondencia con el catálogo real). */
export const LEGEND = Object.freeze([
  { side: 'left', gesture: 'IZQ_ADELANTE', emo: '🖐️', name: 'Inclinar hacia la cámara', how: 'mano abierta, dedos hacia ti' },
  { side: 'left', gesture: 'IZQ_ATRAS', emo: '🖐️', name: 'Inclinar hacia atrás', how: 'mano abierta, dedos alejándose' },
  { side: 'left', gesture: 'IZQ_INCLINA_IZQ', emo: '🖐️', name: 'Inclinar a tu izquierda', how: 'gira la mano abierta como volante' },
  { side: 'left', gesture: 'IZQ_INCLINA_DER', emo: '🖐️', name: 'Inclinar a tu derecha', how: 'gira la mano abierta como volante' },
  { side: 'right', gesture: 'DER_INDICE', emo: '☝️', name: 'Índice arriba', how: 'solo el índice extendido' },
  { side: 'right', gesture: 'DER_V', emo: '✌️', name: 'Índice + medio (V)', how: 'anular y meñique doblados' },
  { side: 'right', gesture: 'DER_L', emo: '🫳', name: 'Pinza abierta (L)', how: 'gira la cabina a la izquierda · pulgar e índice separados' },
  { side: 'right', gesture: 'DER_PINZA', emo: '👌', name: 'Pinza cerrada (OK)', how: 'gira la cabina a la derecha · pulgar toca el índice' },
  { side: 'right', gesture: 'DER_PULGAR_ARRIBA', emo: '👍', name: 'Pulgar arriba', how: 'sostener 0.6 s · alterna' },
  { side: 'right', gesture: 'DER_TRES', emo: '🤟', name: 'Tres dedos o 🤟', how: 'índice+medio+anular, o índice+meñique (con pulgar) · 0.6 s · alterna' },
  { side: 'right', gesture: 'DER_SHAKA', emo: '🤙', name: 'Pulgar + meñique', how: 'sostener 0.6 s · alterna' },
  { side: 'both', gesture: 'AMBOS_PUNOS', emo: '✊✊', name: 'Ambos puños', how: 'inmediato, sin filtro' }
]);
const SIDE_TXT = { left: 'IZQ', right: 'DER', both: 'AMBAS' };

export function renderLegend(map, available) {
  const body = $('legend').tBodies[0];
  body.replaceChildren(...LEGEND.map((r) => {
    const cmd = map[r.gesture];
    const off = Boolean(available) && !available.has(cmd);
    return el('tr', { dataset: { g: r.gesture, off: String(off) }, title: off ? 'No existe en el catálogo de esta unidad' : null },
      el('td', {}, el('span', { class: 'hand', dataset: { side: r.side } }, SIDE_TXT[r.side])),
      el('td', {}, el('span', { class: 'emo', 'aria-hidden': 'true' }, r.emo), r.name, el('small', {}, r.how)),
      el('td', {}, el('code', {}, cmd ?? '—')));
  }));
}

export function highlightLegend(gestures) {
  document.querySelectorAll('#legend tbody tr').forEach((tr) => tr.classList.toggle('is-live', gestures.includes(tr.dataset.g)));
}

export function chip(id, state, value, title) {
  const c = $(id);
  c.dataset.s = state;
  c.querySelector('.chip-v').textContent = value;
  if (title !== undefined) c.title = title;
}

export function readout(id, text, state = '', sub) {
  const n = $(id);
  n.textContent = text;
  if (state) n.dataset.s = state; else delete n.dataset.s;
  const subEl = $(`${id}-sub`);
  if (sub !== undefined && subEl) subEl.textContent = sub;
}

export function setText(id, text) { $(id).textContent = text; }

export function modeBadge(state) {
  const b = $('mode-badge');
  b.dataset.state = state;
  b.textContent = { DESARMADO: 'DESARMADO', LOCAL: 'LOCAL · simulación', ARMADO: 'ARMADO · envío real', ENVIANDO: 'ENVIANDO…', ERROR: 'ERROR · rearme manual' }[state] ?? state;
}

const MAX_LOG = 150;
export function log(level, msg) {
  const ol = $('log');
  const now = new Date();
  const hh = now.toLocaleTimeString('es-MX', { hour12: false });
  const ms = String(now.getMilliseconds()).padStart(3, '0');
  ol.append(el('li', { dataset: { l: level } }, el('time', { datetime: now.toISOString() }, `${hh}.${ms.slice(0, 1)}`), el('span', {}, msg)));
  while (ol.children.length > MAX_LOG) ol.firstElementChild.remove();
  ol.scrollTop = ol.scrollHeight;
}

export function clearLog() { $('log').replaceChildren(); }

export function toast(msg, kind = 'info', ms = 3500) {
  const t = el('div', { class: 'toast-msg', dataset: { k: kind }, role: kind === 'error' ? 'alert' : 'status' }, msg);
  $('toast-zone').append(t);
  setTimeout(() => t.remove(), ms);
}
