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
  // Indicadores con el mismo aspecto que CONTROL: status-chip (data-state) y mini-chip (data-s)
  const c = $(id);
  const st = state === 'off' ? 'none' : state;
  c.dataset.state = st;
  c.dataset.s = st;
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
  const icon = { error: 'bi-exclamation-triangle-fill', ok: 'bi-check-circle-fill', warn: 'bi-exclamation-circle-fill' }[kind] ?? 'bi-info-circle-fill';
  const t = el('div', { class: `toast-msg toast-msg--${kind}`, role: kind === 'error' ? 'alert' : 'status' },
    el('i', { class: `bi ${icon}`, 'aria-hidden': 'true' }), el('span', {}, msg));
  const zone = $('toast-zone');
  zone.append(t);
  while (zone.children.length > 3) zone.firstElementChild.remove();
  setTimeout(() => { t.classList.add('is-leaving'); setTimeout(() => t.remove(), 300); }, ms);
}

/** Pestañas del panel derecho (Consola, Lecturas, Gestos…). */
export function initTabs() {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  const show = (tab) => tabs.forEach((t) => {
    const on = t === tab;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    $(t.getAttribute('aria-controls')).hidden = !on;
  });
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => show(t));
    t.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; show(n); n.focus(); }
    });
  });
}

const ROLES = { ADMIN: 'Administrador · empresa', USUARIO: 'Usuario · comprador', INVITADO: 'Invitado · prueba temporal' };

/** Menú de usuario igual que CONTROL: avatar con la inicial, nombre, rol y cerrar sesión. */
export function initUserMenu() {
  const btn = $('user-btn');
  const pop = $('user-pop');
  btn.addEventListener('click', () => { pop.hidden = !pop.hidden; btn.setAttribute('aria-expanded', String(!pop.hidden)); });
  document.addEventListener('click', (e) => { if (!pop.hidden && !e.target.closest('#session-box')) { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) { pop.hidden = true; btn.focus(); } });
}

export function setUser(user) {
  $('user-avatar').textContent = (user?.nombre || '?').trim().charAt(0).toUpperCase();
  $('who-name').textContent = user?.nombre || '—';
  $('who-role').textContent = `${ROLES[user?.tipo] ?? user?.tipo ?? '—'}${user?.email ? ` · ${user.email}` : ''}`;
}
