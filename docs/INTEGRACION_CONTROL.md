# Guía de integración posterior con CONTROL (Práctica 4.1–4.3)

En esta práctica **no se modifica CONTROL**. Esta guía describe cómo incorporar el módulo de visión después, sin duplicar contratos.

## 1. Qué se copia y qué no

| Archivo de la práctica 5.1 | En CONTROL | Notas |
|---|---|---|
| `gesture-engine.js` | `assets/js/cv/gesture-engine.js` | Se copia tal cual: es puro (sin DOM, red ni estado global). |
| `command-controller.js` | `assets/js/cv/command-controller.js` | Se copia tal cual: solo necesita un adaptador `{ send(nombre) }`. |
| `hand-tracker.js`, `camera.js` | `assets/js/cv/` | Se copian; leen `CONFIG.MEDIAPIPE` y `CONFIG.CAMERA` (agregarlos a `config.js` de CONTROL). |
| `api-client.js`, `ws-client.js`, `command-adapter.js` | **No se copian** | CONTROL ya tiene `services/api.js`, `services/ws.js` y su sesión. |

## 2. Adaptador sobre el cliente de CONTROL

```js
// assets/js/cv/control-adapter.js
import { Api } from '../services/api.js';
import { catalog } from '../core/catalog.js';

export const controlAdapter = {
  async send(nombre) {
    const cmd = catalog.get(nombre);                       // id_comando real del catálogo que ya cargó CONTROL
    if (!cmd) throw new Error(`Comando ${nombre} no disponible`);
    const body = await Api.movimiento(cmd.id, 'WEB_VISION'); // MISMO contrato y cliente de CONTROL (ruta de la unidad activa)
    return { status: 201, body };                            // Api lanza ApiError con .status si no es 2xx
  }
};
```
`Api.movimiento(idComando, origen)` de CONTROL ya usa la unidad activa y el token de la sesión; no se escribe otra ruta.

## 3. Fuente de control exclusiva

CONTROL tiene tres fuentes: **palancas**, **gamepad** y (nuevo) **visión**. Solo una puede mandar movimiento a la vez:

1. Agregar un selector «Fuente: Palancas | Gamepad | Gestos» en la vista de control.
2. Al **cambiar de fuente** se envía **DETENER** primero (`commands.send('DETENER')`) y se desarma el controlador de visión (`cv.desarmar()`).
3. Mientras la fuente es «Gestos», `CommandService.claim('vision')` bloquea palancas y gamepad (ya existe `claim/release` con dueño exclusivo).
4. El **botón DETENER** de CONTROL siempre funciona y además llama `cv.detener('botón')`.
5. Al salir de la vista, ocultar la página, perder WSS o cambiar de unidad: `cv.apagar()` (envía DETENER si había movimiento).

```js
const cv = new CommandController({ control: CONFIG.CV.CONTROL, gestureMap: CONFIG.CV.GESTURE_MAP,
  toggles: ['ENCENDER', 'LUCES', 'BOCINA'], stop: 'DETENER', sink: controlAdapter,
  onEvent: (t, d) => bus.emit(`cv:${t}`, d) });
bus.on('ws:status', (s) => { if (s !== 'ONLINE' && cv.armed) cv.fault('WSS'); });   // evento existente en CONTROL
bus.on('vehicle:changed', () => cv.desarmar('Cambio de unidad'));
```

## 4. Carrito físico

En la práctica 5.1 `ALLOW_HARDWARE` es `false` y no se arma si el ESP está en línea. Al integrar con el carrito real:

- Poner `REPEAT_MS: 600` (el firmware mantiene cada orden ~1 s, igual que las palancas de CONTROL).
- Mantener DETENER al soltar, por pérdida de mano y por conflicto (ya implementado).
- Agregar un **watchdog en el firmware**: si no llega una orden en ~1 s, detener motores. El navegador no puede garantizar la detención si se cae la red.

## 5. Prueba local de los módulos antes de integrar

```bash
npm test      # motor de gestos + controlador con landmarks sintéticos y reloj falso (sin DOM ni red)
```
