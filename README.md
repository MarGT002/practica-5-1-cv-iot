# Visión IoT · Práctica 5.1

Aplicación web **independiente** que detecta los 21 puntos anatómicos de **ambas manos** con MediaPipe Hand Landmarker,
interpreta gestos y los traduce a **comandos reales** del vehículo IoT, validándolos contra la API FastAPI en AWS por
**REST** y **WSS**. No modifica la aplicación CONTROL, no cambia el backend y **no conecta hardware**: la validación termina
en el evento WSS.

- Publicada: **https://appt1.deguel.site/cv/** (EC2 + Caddy, mismo dominio que la API; ver [Publicación](#publicación))
- Repositorio: https://github.com/MarGT002/practica-5-1-cv-iot
- API: `https://appt1.deguel.site` · Swagger: `https://appt1.deguel.site/docs` · WSS: `wss://appt1.deguel.site/ws/vehiculos/{id}?token=…`
- Autor: **Mario García Terrazas** · Instituto Tecnológico de Pachuca

## Gemelo digital 3D (práctica 5.4)

La columna lateral muestra el modelo 3D articulado de la excavadora 970. Usa los mismos módulos `twin/` y el mismo `models/excavadora_970.glb` que CONTROL:

- **Modo local:** las órdenes simuladas mueven el modelo (DEMO).
- **Envío real:** solo los eventos WSS válidos lo mueven (REAL).
- **Pérdida de WSS:** el modelo se detiene y la pose se marca como desconocida.

La documentación completa está en el README de CONTROL, rama `practica-5-4-gemelo-digital`.

## Arquitectura

```
Cámara ─► camera.js ─► hand-tracker.js ─► gesture-engine.js ─► command-controller.js ─► command-adapter.js ─► api-client.js ─► API AWS (REST)
 (getUserMedia)        (MediaPipe VIDEO,     (función PURA:          (filtro 250 ms, arbitraje,     (nombre → id_comando     (Fetch, timeout,       POST /vehiculos/{id}/movimientos
                        numHands 2, rAF)      landmarks → gesto)      STOP, estados, sin DOM)        del catálogo real)       errores, token)                │
                                                                                                                                                              ▼
                     ui.js ◄──────────── app.js (orquestación) ◄──────────── ws-client.js ◄──────────── WSS /ws/vehiculos/{id} (evento «movimiento»)
```

### Estructura del proyecto

```
practica-5-1-cv-iot/
├── index.html                 página única (punto de entrada)
├── assets/                    recursos que sirve el navegador
│   ├── css/styles.css
│   ├── img/favicon.svg
│   └── js/                    módulos ES6 (uno por responsabilidad)
│       ├── app.js  config.js  ui.js
│       ├── camera.js  hand-tracker.js  gesture-engine.js
│       └── command-controller.js  command-adapter.js  api-client.js  ws-client.js
├── tests/                     pruebas (Node, no se publican en la página)
├── docs/                      documentación: pruebas, despliegue, integración
├── deploy/publicar-cv.sh      publica en appt1.deguel.site/cv/ (EC2 + Caddy)
├── package.json  .gitignore  README.md
```

| Módulo | Responsabilidad | Depende de |
|---|---|---|
| `assets/js/config.js` | URLs, rutas reales, umbrales, tiempos, mapa gesto→comando. Sin secretos. | — |
| `assets/js/camera.js` | Permiso de cámara (`getUserMedia({video:true, audio:false})`), metadatos, liberar tracks. | — |
| `assets/js/hand-tracker.js` | Carga MediaPipe (versión fijada), modo VIDEO, `numHands: 2`, ciclo `requestAnimationFrame` + `detectForVideo` solo con fotogramas nuevos, dibujo de 21 puntos. | config |
| `assets/js/gesture-engine.js` | **Función pura** `classifyHand(mano, umbrales, calibración, gestoAnterior)` → gesto candidato. Geometría 0→9, ángulos PIP, pinza 4–8/0–9, histéresis. | — |
| `assets/js/command-controller.js` | Estados DESARMADO/LOCAL/ARMADO/ENVIANDO/ERROR, filtro temporal, arbitraje, DETENER prioritario, enclavamiento, vigilancia. **Sin DOM ni red.** | adaptador (interfaz) |
| `assets/js/command-adapter.js` | `send(nombre)` → `id_comando` del catálogo → REST. Reemplazable por el cliente de CONTROL. | api-client |
| `assets/js/api-client.js` | Fetch centralizado: timeout, HTTP no exitoso, JSON inválido, token Bearer en `sessionStorage`. | config |
| `assets/js/ws-client.js` | WSS con reconexión creciente y límite, filtro por vehículo y tipo, cierres de seguridad. | config |
| `assets/js/ui.js` | Solo DOM, siempre `textContent`. | — |
| `assets/js/app.js` | Une los módulos, indicadores, calibración, atajos y seguridad de la página. | todos |

### Dependencias y versiones

| Dependencia | Versión | Origen |
|---|---|---|
| `@mediapipe/tasks-vision` (HandLandmarker, FilesetResolver) | **1.2.3** (fijada) | `cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3` (bundle ESM + WASM del mismo paquete) |
| Modelo `hand_landmarker.task` | float16 / versión 1 (oficial) | `storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/` |
| Bootstrap / Bootstrap Icons | 5.3.3 / 1.11.3 | jsDelivr (CSS con SRI) |
| Node.js (solo pruebas) | ≥ 22 (`node --test`, `fetch` y `WebSocket` nativos) | — |

Sin frameworks, sin compilación: HTML5 + CSS3 + JavaScript ES6+ con módulos nativos.

## Contratos reales usados (sin inventar rutas)

| Uso | Método y ruta | Autenticación | Respuestas |
|---|---|---|---|
| Iniciar sesión | `POST /auth/login` `{"email","password"}` (acepta correo o usuario) | — | 200 `{token, usuario{tipo,nombre,email}}` · 401 · 403 correo sin verificar · 429 |
| Unidades | `GET /admin/unidades` (Admin) · `GET /mis-vehiculos` (Usuario) | Bearer | 200 lista `{id_vehiculo, codigo_unidad, estado_comercial, dispositivo_en_linea…}` |
| Vehículo | `GET /vehiculos/{id}` | Bearer | 200 `{vehiculo{id_vehiculo,nombre…}, unidad{codigo_unidad…}, dispositivo_en_linea}` · 403 · 404 |
| Catálogo | `GET /vehiculos/{id}/comandos` | Bearer | 200 `[{id_comando, nombre, codigo, descripcion}]` |
| **Enviar comando** | `POST /vehiculos/{id}/movimientos` `{"id_comando": n, "origen": "WEB_VISION"}` | Bearer | **201** `{mensaje, comando, codigo, origen}` · 403 · 404 · **409** otra sesión opera · 422 · 429 |
| Salud API / RDS | `GET /health` · `GET /health/db` | — | 200 · 503 |
| Eventos | `WSS /ws/vehiculos/{id}?token=…` | token de sesión | `estado` (al conectar), `movimiento {comando, codigo, origen, id_vehiculo, timestamp}`, `dispositivo {conectado}`… Cierres 4401/4403/4404/4408 |

Catálogo real (unidad de exhibición): `AVANZAR 1 · RETROCEDER 2 · GIRAR_IZQUIERDA 3 · GIRAR_DERECHA 4 · SUBIR_BRAZO 5 · BAJAR_BRAZO 6 · ABRIR_PALA 7 · CERRAR_PALA 8 · DETENER 9 · ENCENDER 10 · LUCES 11 · BOCINA 12 · DEMO 13`
(los `id_comando` se leen de la API; no se escriben en el código). `DEMO` no se mapea a ningún gesto.
Los códigos 7 y 8 se llaman `ABRIR_PALA` y `CERRAR_PALA` en el catálogo, pero el firmware del ESP8266 los conecta a la **rotación de la cabina** (teclas Q y E del control remoto).

**Limitación documentada:** el evento `movimiento` no trae un identificador de solicitud; la correspondencia HTTP↔WSS se hace por
**vehículo + comando + origen `WEB_VISION` + hora**. Un evento confirma que la API registró y publicó la orden, **no** que el vehículo se movió.

## Gestos → comandos

Mano **izquierda** = desplazamiento por **inclinación** del vector muñeca(0) → MCP medio(9). Mano **derecha** = mecanismos por **forma de los dedos**.

| Mano | Gesto | Geometría | Comando |
|---|---|---|---|
| Izq. | Abierta inclinada hacia la cámara | pitch ≥ +20° (escorzo de la palma) | `AVANZAR` |
| Izq. | Abierta inclinada hacia atrás | pitch ≤ −20° | `RETROCEDER` |
| Izq. | Abierta inclinada a tu izquierda | roll ≤ −15° (como volante) | `GIRAR_IZQUIERDA` |
| Izq. | Abierta inclinada a tu derecha | roll ≥ +15° | `GIRAR_DERECHA` |
| Izq. | Abierta recta | \|roll\| < 15° y \|pitch\| < 20° | neutral → `DETENER` si había movimiento |
| Der. | Índice arriba ☝️ | índice extendido, resto doblado, pulgar adentro | `SUBIR_BRAZO` |
| Der. | V ✌️ | índice + medio extendidos | `BAJAR_BRAZO` |
| Der. | L (pinza abierta) | índice + pulgar afuera, 4–8 / 0–9 ≥ 0.85 | `ABRIR_PALA` (gira la cabina a la izquierda) |
| Der. | OK (pinza cerrada) 👌 | 4–8 / 0–9 < 0.28 y medio/anular/meñique extendidos | `CERRAR_PALA` (gira la cabina a la derecha) |
| Der. | Pulgar arriba 👍 (0.6 s, un disparo) | puño con pulgar afuera apuntando arriba | `ENCENDER` |
| Der. | Tres dedos o 🤟 (0.6 s, un disparo) | índice + medio + anular (meñique ≥ 25° más doblado), o índice + meñique con medio y anular doblados | `LUCES` |
| Der. | Pulgar + meñique 🤙 (0.6 s, un disparo) | meñique extendido y pulgar afuera | `BOCINA` |
| Der. | Abierta | 4 dedos extendidos | neutral |
| Ambas | **Ambos puños** ✊✊ | 4 dedos doblados en las dos manos | `DETENER` **inmediato** |

Umbrales ajustables en `config.js → GESTURE` y `CONTROL`:

| Parámetro | Inicial | Para qué |
|---|---|---|
| `TILT_ENTER_DEG` / `TILT_EXIT_DEG` | 20° / 12° | adelante/atrás con histéresis |
| `TILT_DEADZONE_DEG` | 8° | zona muerta alrededor del neutro calibrado |
| `ROLL_ENTER_DEG` / `ROLL_EXIT_DEG` / `ROLL_DEADZONE_DEG` | 15° / 8° / 6° | giro tipo volante (más sensible que adelante/atrás) |
| `ROLL_PRIORITY` / `TILT_MARGIN_RATIO` | 1.3 / 0.15 | si ambos ejes se activan gana el giro; casi iguales → ambiguo |
| `FINGER_EXTENDED_DEG` / `FINGER_FOLDED_DEG` | 140° / 110° (la calibración ajusta el primero) | ángulo MCP–PIP–punta |
| `PINCH_CLOSE_RATIO` / `PINCH_OPEN_RATIO` | 0.28 / 0.38 | histéresis de la pinza (4–8 ÷ 0–9) |
| `STABLE_MS` / `TOGGLE_STABLE_MS` | 250 / 600 ms | filtro temporal |
| `LOST_MS` | 200 ms | pérdida o ambigüedad con movimiento activo → DETENER |
| `WATCHDOG_MS` | 500 ms | sin fotogramas con movimiento activo → DETENER |
| `REPEAT_MS` | 0 (solo transición) | para el carrito físico, que mantiene cada orden ~1 s, usar 600 |

**Calibración** (botón *Calibrar*): 1) solo mano izquierda abierta y recta 1.5 s → guarda el neutro (roll₀, pitch₀) y **comprueba la lateralidad**
(si MediaPipe llama «derecha» a tu mano izquierda, la corrige); 2) solo mano derecha → confirma que es la otra mano. Con los ángulos medidos de tus
dedos abiertos ajusta el umbral de «dedo extendido» a tu mano. La *vista espejo* solo cambia cómo se ve, no la lateralidad.
La «heurística» que muestra la interfaz es una puntuación geométrica, **no** la confianza del modelo.

## Estados y seguridad

`DESARMADO` (cámara apagada) → `LOCAL` (predeterminado: interpreta y **simula**) → `ARMADO` (envío real, habilitado a mano) ⇄ `ENVIANDO` → `ERROR` (requiere rearme manual).

- Para **habilitar el envío** se exige: cámara y modelo listos, sesión, unidad, catálogo, **WSS en línea**, **API verificada** y, solo si `ALLOW_HARDWARE` es `false`, que el **ESP8266 de la unidad NO esté en línea**. Actualmente está en `true` para mover el carrito real.
- Un solo movimiento activo; desplazamiento + mecanismo a la vez = **conflicto → DETENER**. Cambio de dirección = DETENER y luego la nueva orden.
- Se envía por **transición estable**, nunca por fotograma; duplicados bloqueados; un envío en vuelo y lo pendiente se reemplaza por lo último.
- **DETENER** (botón, Espacio o Escape) es prioritario: invalida lo pendiente, ignora respuestas tardías y desarma.
- Tras un DETENER de seguridad **no se reanuda solo**: hay que mostrar un gesto neutral visible.
- Fallo de WSS, HTTP, red, sesión, aparición del ESP o página oculta → desarma y **solicita** DETENER si queda canal; si no hay red se informa que **no se puede afirmar** la detención. Reconectar **no** reenvía nada.
- No se declara ejecución física. Una integración con el carrito real requiere un **watchdog independiente en el dispositivo**.

## Ejecutar en local

```bash
# cualquier servidor estático en localhost (la cámara exige HTTPS o localhost)
npx serve -l 5500 .          # o la extensión Live Server de VS Code
# http://localhost:5500                      -> API de AWS
# http://localhost:5500/?api=http://127.0.0.1:8000   -> API local (solo se acepta localhost)
```
El backend ya autoriza `http://localhost:5500` y `http://127.0.0.1:5500` en CORS.

**Aspecto:** la página usa el mismo diseño que CONTROL (encabezado con WSS/API/RDS, mismos botones y DETENER, modo claro/oscuro y todo en una pantalla sin desplazamiento). `assets/css/ecosistema.css` y `ecosistema-admin.css` son copias de los estilos de CONTROL; `assets/css/styles.css` solo acomoda los paneles de esta práctica.

## Inicio de sesión

- **En el sitio propio** (`https://appt1.deguel.site/cv/` y `/sensores/`) el inicio de sesión es el de CONTROL y vale para todas las páginas: sin sesión se abre el inicio de sesión de CONTROL y, al entrar, se regresa a esta página. Se respetan los roles: Administrador ve todo el inventario, Usuario solo sus vehículos e Invitado solo la unidad que reservó (con sus comandos permitidos). La unidad elegida es la misma que en CONTROL, y «Salir» cierra la sesión en todo el sitio.
- **En GitHub Pages** (otro dominio) la página conserva su propio formulario de inicio de sesión.

## Pruebas

```bash
npm test                                     # 41 pruebas: geometría con landmarks sintéticos + controlador
CV_API=https://appt1.deguel.site CV_USER=admin CV_PASS='…' npm run test:e2e
```
`test:e2e` recorre **todos los gestos** con manos sintéticas → motor → controlador → **REST real**, y verifica cada orden con un
**cliente WSS independiente** (otra sesión, como Postman); también pérdida de mano, conflicto, cierre de cámara, caída de WSS, HTTP 409 y
pérdida de red. No lo ejecutes contra una unidad con el ESP conectado. Resultados y matriz manual en [docs/PRUEBAS.md](docs/PRUEBAS.md).

## Publicación

Se publica como sitio estático en **`https://appt1.deguel.site/cv/`**, servido por el mismo Caddy de la EC2 que expone la API
(HTTPS con el mismo certificado). Solo se copian `index.html` y `assets/`. Pasos completos y el bloque del Caddyfile en
[docs/DESPLIEGUE.md](docs/DESPLIEGUE.md).

- Mismo origen que la API: no requiere agregar orígenes a CORS.
- Caddy aplica CSP (solo `self`, jsDelivr, Google Storage del modelo y el WSS de la API), `Permissions-Policy: camera=(self)`,
  `Referrer-Policy: no-referrer` y `nosniff`.
- Todas las rutas del proyecto son relativas (`./assets/…`), por eso funciona igual en la raíz de un dominio o en una subcarpeta.

## Checklist de seguridad

- [x] HTTPS/WSS en producción; sin *mixed content*; contexto seguro para la cámara.
- [x] Sin claves AWS/RDS, contraseñas ni tokens en el repositorio; el token de sesión vive en `sessionStorage`.
- [x] Página y API en el mismo origen; CORS **no** es autenticación: cada petición lleva el token Bearer y el backend autoriza por unidad.
- [x] Identificadores validados como enteros positivos; mensajes remotos con `textContent`; WSS filtrado por vehículo y tipo.
- [x] El video no se graba ni se envía; solo se procesan landmarks en el navegador.
- [x] Sin acceso directo a MySQL; sin backend adicional; sin hardware.

## Integración futura con CONTROL

Ver [docs/INTEGRACION_CONTROL.md](docs/INTEGRACION_CONTROL.md).
