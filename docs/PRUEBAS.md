# Pruebas · Práctica 5.1

Hay dos tipos de evidencia y **no se mezclan**:

1. **Automatizadas (ya ejecutadas en el desarrollo)** con manos *sintéticas* — sin cámara y sin hardware.
2. **Funcionales con cámara real** (A–E) — las ejecuta el alumno con sus manos, la API de AWS y Postman; se llenan las columnas *Observado* y *Evidencia*.

## 1. Pruebas automatizadas

### 1.1 Unitarias — `npm test` (36/36 aprobadas)

| Módulo | Qué se verifica |
|---|---|
| `gesture-engine` (15) | ángulos; vector 0→9 con signo correcto; neutral, 4 inclinaciones, zona muerta; histéresis 25°/15°; ambigüedad entre ejes; calibración; puño; 8 gestos de la mano derecha; combinaciones no reconocidas; invariancia a la escala; coordenadas sin *world*; ruido; lateralidad invertida; mano volteada (roll 180°) |
| `command-controller` (21) | inicia DESARMADO, LOCAL simula; filtro de 250 ms; un envío por transición (40 fotogramas → 1 solicitud); neutral → DETENER; cambio de dirección; pérdida > 200 ms y < 200 ms; enclavamiento; ambiguo; conflicto; ambos puños; botón; interruptores de un disparo; HTTP 409; sin red; caída de WSS sin reproducir comandos; respuesta tardía ignorada; un envío en vuelo; vigilancia; cerrar cámara; gesto fuera de catálogo; `REPEAT_MS` |

### 1.2 Integración REST + WSS — `npm run test:e2e`

Manos sintéticas → motor → controlador → **API real** (copia local del backend 4.3, misma versión que AWS) → evento verificado por un
**cliente WSS independiente con otra sesión**. Unidad de exhibición sin ESP conectado.

| Gesto | Comando | HTTP | ms | Evento WSS (cliente independiente) | WSS tras HTTP (ms) | Al soltar |
|---|---|---|---|---|---|---|
| IZQ_ADELANTE | AVANZAR | 201 | 82 | movimiento AVANZAR código 1 vehículo 2 | 1 | DETENER 201 |
| IZQ_ATRAS | RETROCEDER | 201 | 60 | movimiento RETROCEDER código 2 vehículo 2 | 0 | DETENER 201 |
| IZQ_INCLINA_IZQ | GIRAR_IZQUIERDA | 201 | 70 | movimiento GIRAR_IZQUIERDA código 3 vehículo 2 | 0 | DETENER 201 |
| IZQ_INCLINA_DER | GIRAR_DERECHA | 201 | 63 | movimiento GIRAR_DERECHA código 4 vehículo 2 | 0 | DETENER 201 |
| DER_INDICE | SUBIR_BRAZO | 201 | 63 | movimiento SUBIR_BRAZO código 5 vehículo 2 | -1 | DETENER 201 |
| DER_V | BAJAR_BRAZO | 201 | 82 | movimiento BAJAR_BRAZO código 6 vehículo 2 | 0 | DETENER 201 |
| DER_L | ABRIR_PALA | 201 | 65 | movimiento ABRIR_PALA código 7 vehículo 2 | 0 | DETENER 201 |
| DER_PINZA | CERRAR_PALA | 201 | 83 | movimiento CERRAR_PALA código 8 vehículo 2 | 0 | DETENER 201 |
| DER_PULGAR_ARRIBA | ENCENDER | 201 | 52 | movimiento ENCENDER código 10 vehículo 2 | 0 | n/a (interruptor) |
| DER_TRES | LUCES | 201 | 67 | movimiento LUCES código 11 vehículo 2 | 0 | n/a (interruptor) |
| DER_SHAKA | BOCINA | 201 | 55 | movimiento BOCINA código 12 vehículo 2 | 0 | n/a (interruptor) |
| AMBOS_PUNOS | DETENER | 201 | — | movimiento DETENER | — | sí |

«WSS tras HTTP» ≈ 0 ms o negativo: **el backend publica el evento antes de responder el HTTP**, por eso la app también empareja eventos que
llegan antes que la respuesta. `ENCENDER`, `LUCES` y `BOCINA` son interruptores (un pulso), no envían DETENER al soltar.

| Prueba | Resultado |
|---|---|
| C · cambio de dirección | `AVANZAR, DETENER, GIRAR_IZQUIERDA` ✔ |
| C · pérdida de mano y regreso inclinada | `DETENER` y **no** reanuda hasta ver neutral ✔ |
| C · conflicto (desplazamiento + mecanismo) | `AVANZAR, DETENER`, sin ráfagas ✔ |
| C · cerrar cámara con movimiento | `RETROCEDER, DETENER` y DESARMADO ✔ |
| C · ráfagas | máximo 4 solicitudes/s (siempre por transición) ✔ |
| D1 · caída de WSS armado | ERROR + DETENER solicitado por REST; al reconectar no se reenvía nada ✔ |
| D2 · error HTTP (otra sesión opera → **409**) | ERROR, DETENER solicitado, sin reenvío ✔ |
| D3 · pérdida de red | ERROR; DETENER **no confirmado** («Sin conexión con la API»): no se afirma la detención ✔ |

### 1.3 Interfaz en navegador (Chrome sin interfaz, mismas cabeceras de seguridad que Caddy)

- Escritorio 1440×900 y móvil 390×844: sin desbordes; login con `admin` y `Usuario_001`; indicadores WSS/API/RDS/ESP reales.
- MediaPipe 1.2.3: el paquete y el WASM cargan sin violaciones de CSP; si el modelo no se puede descargar, el error se muestra y no se arma.
- Autoprueba con manos sintéticas inyectadas (`?selftest`, solo localhost): LOCAL simula; ARMADO envía `AVANZAR` → HTTP 201 → evento
  `WEB_VISION` emparejado; conflicto, ambos puños, pérdida y tecla Espacio producen DETENER; sin discrepancias HTTP↔WSS.

## 2. Pruebas funcionales con cámara real (llenar)

Configuración: URL `https://appt1.deguel.site/cv/` · unidad `______` (sin ESP) · navegador `______` · iluminación `______` · distancia `____ cm`.

| ID | Prueba | Esperado | Observado | Aprobado | Evidencia |
|---|---|---|---|---|---|
| A1 | Modo local, ambas manos | 21 puntos por mano, etiquetas IZQUIERDA/DERECHA correctas | | | |
| A2 | Espejo activado/desactivado | la vista cambia; la etiqueta de cada mano **no** cambia | | | |
| A3 | Calibración | mensaje «Calibrado…», lateralidad confirmada | | | |
| B1 | Inclinar izq. hacia la cámara | `AVANZAR` · HTTP 201 · Postman `movimiento AVANZAR WEB_VISION` | | | |
| B2 | Inclinar izq. hacia atrás | `RETROCEDER` · 201 · evento | | | |
| B3 | Inclinar izq. a la izquierda | `GIRAR_IZQUIERDA` · 201 · evento | | | |
| B4 | Inclinar izq. a la derecha | `GIRAR_DERECHA` · 201 · evento | | | |
| B5 | Índice arriba (der.) | `SUBIR_BRAZO` · 201 · evento | | | |
| B6 | V (der.) | `BAJAR_BRAZO` · 201 · evento | | | |
| B7 | L (der.) | `ABRIR_PALA` · 201 · evento | | | |
| B8 | OK (der.) | `CERRAR_PALA` · 201 · evento | | | |
| B9 | Pulgar arriba 0.6 s | `ENCENDER` una sola vez | | | |
| B10 | Tres dedos 0.6 s | `LUCES` una sola vez | | | |
| B11 | Pulgar + meñique 0.6 s | `BOCINA` una sola vez | | | |
| B12 | Soltar (mano abierta recta) | `DETENER` · 201 · evento | | | |
| C1 | Cambiar de dirección | `DETENER` y luego la nueva orden | | | |
| C2 | Sacar la mano izquierda de cuadro | `DETENER` en ~0.2 s; al volver inclinada no reanuda | | | |
| C3 | Izq. inclinada + índice der. | CONFLICTO → `DETENER` | | | |
| C4 | Cerrar cámara con movimiento | `DETENER`, estado DESARMADO | | | |
| C5 | Ambos puños | `DETENER` inmediato | | | |
| C6 | Mantener un gesto 5 s | una sola solicitud (consola) | | | |
| D1 | Apagar Wi-Fi del equipo 3 s (armado) | ERROR, desarme; «no se puede afirmar DETENER»; al volver la red no reenvía | | | |
| D2 | Enviar desde Swagger con otra sesión mientras la app mueve | la app recibe 409 → ERROR y DETENER | | | |
| D3 | Rearme manual | tras «Habilitar envío» exige gesto neutral antes de mover | | | |
| E1 | Escritorio y celular | interfaz completa sin desbordes | | | |
| E2 | Permiso de cámara denegado | mensaje claro, no se arma | | | |
| E3 | URL HTTPS publicada (`/cv/`) | candado válido, sin *mixed content* ni errores de CSP en consola | | | |

Notas para el reporte: el evento WSS demuestra que la API **aceptó y publicó** la orden; **no** demuestra movimiento físico (no hay hardware).
