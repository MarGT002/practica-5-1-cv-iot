/**
 * Configuración central (sin secretos). Todo lo ajustable de la práctica 5.1 vive aquí.
 * Las credenciales NUNCA se escriben en el código: el usuario inicia sesión y el token vive en sessionStorage.
 */
const API_HOST = 'appt1.deguel.site';

// Para pruebas locales contra otra API: ?api=http://127.0.0.1:8000 (solo se acepta localhost/127.0.0.1).
const override = (() => {
  try {
    const v = new URLSearchParams(location.search).get('api');
    if (!v) return null;
    const u = new URL(v);
    return ['localhost', '127.0.0.1'].includes(u.hostname) ? u.origin : null;
  } catch { return null; }
})();

export const CONFIG = Object.freeze({
  APP: 'Visión IoT · Práctica 5.1',
  AUTHOR: 'Mario García Terrazas',

  API_BASE_URL: override ?? `https://${API_HOST}`,
  WS_BASE_URL: override ? override.replace(/^http/, 'ws') : `wss://${API_HOST}`,
  SWAGGER_URL: `https://${API_HOST}/docs`,

  // Contratos reales del backend (verificados en /openapi.json). No se inventan rutas.
  ENDPOINTS: Object.freeze({
    HEALTH: '/health',
    HEALTH_DB: '/health/db',
    LOGIN: '/auth/login',
    LOGOUT: '/auth/logout',
    ME: '/auth/me',
    RESERVA: '/invitado/reserva',
    UNIDADES_ADMIN: '/admin/unidades',
    MIS_VEHICULOS: '/mis-vehiculos',
    VEHICULO: '/vehiculos/{id}',
    COMANDOS: '/vehiculos/{id}/comandos',
    MOVIMIENTO: '/vehiculos/{id}/movimientos',          // POST {"id_comando", "origen"} -> 201
    WS_VEHICULO: '/ws/vehiculos/{id}'                   // ?token=… ; eventos JSON con "tipo"
  }),

  ORIGEN: 'WEB_VISION',          // campo "origen" del movimiento (patrón ^[A-Za-z0-9_-]+$, máx. 30)
  TIMEOUT_MS: 6000,
  HEALTH_INTERVAL_MS: 20000,
  EVENT_WAIT_MS: 3000,           // espera del evento WSS que corresponde a un HTTP aceptado

  // Vehículo físico: true = se puede armar aunque el ESP8266 de la unidad esté en línea (el carrito real se mueve).
  // Con false se vuelve al modo de la práctica: si el ESP está en línea no se permite armar.
  ALLOW_HARDWARE: true,

  WS: Object.freeze({ BACKOFF_MS: [1000, 2000, 4000, 8000, 16000], MAX_ATTEMPTS: 5 }),

  // MediaPipe Tasks Vision: versión fijada (paquete, WASM y modelo compatibles).
  MEDIAPIPE: Object.freeze({
    VERSION: '1.2.3',
    BUNDLE_URL: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/vision_bundle.mjs',
    WASM_BASE: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm',
    MODEL_URL: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
    NUM_HANDS: 2,
    MIN_DETECTION: 0.6,
    MIN_PRESENCE: 0.6,
    MIN_TRACKING: 0.5,
    MAX_FPS: 30                  // límite de inferencia para no bloquear la interfaz
  }),

  CAMERA: Object.freeze({ WIDTH: 960, HEIGHT: 540, MIRROR: true }),
  SMOOTHING: 0.5,                // suavizado de landmarks (1 = sin suavizar)

  /**
   * Lateralidad: si la etiqueta de MediaPipe sale al revés respecto a la persona, poner true.
   * No hace falta editarlo: la calibración (paso 1, mano izquierda) lo detecta y lo guarda.
   */
  HANDEDNESS_INVERTED: false,   // observado con cámara real: la etiqueta ya corresponde a la persona

  // Umbrales iniciales (ajustables y guardados por la calibración)
  GESTURE: Object.freeze({
    TILT_ENTER_DEG: 20,          // inclinación para activar un desplazamiento
    TILT_EXIT_DEG: 12,           // histéresis: por debajo de esto se vuelve a neutral
    TILT_DEADZONE_DEG: 8,        // zona muerta alrededor del neutro calibrado
    ROLL_ENTER_DEG: 15,          // giro tipo volante (GIRAR_IZQUIERDA / GIRAR_DERECHA): más sensible
    ROLL_EXIT_DEG: 8,
    ROLL_DEADZONE_DEG: 6,
    ROLL_PRIORITY: 1.3,          // si giro y adelante/atrás compiten, el giro pesa un 30 % más
    TILT_MARGIN_RATIO: 0.15,     // si ambos ejes superan su umbral casi por igual -> ambiguo
    INVERT_ROLL: false,
    INVERT_PITCH: false,
    FINGER_EXTENDED_DEG: 140,    // ángulo en la PIP para dedo extendido (la calibración lo ajusta a tu mano)
    FINGER_FOLDED_DEG: 110,      // por debajo: dedo doblado (entre ambos: indeciso)
    THUMB_EXTENDED_DEG: 135,
    THUMB_OUT_RATIO: 0.65,       // dist(4, 9) / palma: pulgar "afuera" (separado de la palma)
    PINCH_CLOSE_RATIO: 0.28,     // dist(4, 8) / dist(0, 9)
    PINCH_OPEN_RATIO: 0.38,      // histéresis de la pinza
    L_OPEN_RATIO: 0.85,          // pulgar-índice separados (L)
    THREE_GAP_DEG: 25            // tres dedos: el meñique al menos 25° más doblado que el anular
  }),

  CONTROL: Object.freeze({
    STABLE_MS: 250,              // un gesto debe sostenerse este tiempo para convertirse en comando
    TOGGLE_STABLE_MS: 600,       // ENCENDER / LUCES / BOCINA: más tiempo y un solo disparo
    LOST_MS: 200,                // pérdida de mano o gesto ambiguo con movimiento activo -> DETENER
    WATCHDOG_MS: 500,            // sin fotogramas procesados con movimiento activo -> DETENER
    REPEAT_MS: 0                 // 0 = solo por transición. Para el carrito físico (mantiene cada orden ~1 s) usar 600.
  }),

  /**
   * Correspondencia gesto -> comando del catálogo (nombres EXACTOS de la tabla comandos).
   * El id_comando se obtiene de GET /vehiculos/{id}/comandos; si un nombre no existe, el gesto queda deshabilitado.
   */
  GESTURE_MAP: Object.freeze({
    IZQ_ADELANTE: 'AVANZAR',
    IZQ_ATRAS: 'RETROCEDER',
    IZQ_INCLINA_IZQ: 'GIRAR_IZQUIERDA',
    IZQ_INCLINA_DER: 'GIRAR_DERECHA',
    DER_INDICE: 'SUBIR_BRAZO',
    DER_V: 'BAJAR_BRAZO',
    DER_L: 'ABRIR_PALA',          // código 7: gira la cabina a la izquierda (firmware Q)
    DER_PINZA: 'CERRAR_PALA',     // código 8: gira la cabina a la derecha (firmware E)
    DER_PULGAR_ARRIBA: 'ENCENDER',
    DER_TRES: 'LUCES',
    DER_SHAKA: 'BOCINA',
    AMBOS_PUNOS: 'DETENER'
  }),
  TOGGLE_COMMANDS: Object.freeze(['ENCENDER', 'LUCES', 'BOCINA']),
  STOP_COMMAND: 'DETENER'
});

export const route = (key, params = {}) =>
  CONFIG.ENDPOINTS[key].replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(String(params[k])));
