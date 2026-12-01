# Publicar en GitHub y Vercel

## 1. Repositorio

```bash
cd practica-5-1-cv-iot
git remote add origin https://github.com/MarGT002/practica-5-1-cv-iot.git   # crea antes el repo vacío en GitHub
git push -u origin main
```
Revisa que no haya secretos: `git grep -nE "password|secret|token=|AKIA" -- . ':!docs' ':!README.md'` no debe mostrar valores reales.

## 2. Vercel

1. Entra a vercel.com con tu cuenta de GitHub → **Add New… → Project**.
2. **Import** del repositorio `practica-5-1-cv-iot`.
3. *Framework Preset*: **Other**. *Build Command*: vacío. *Output Directory*: vacío (raíz). *Install Command*: vacío.
4. **Deploy**. Al terminar tendrás una URL como `https://practica-5-1-cv-iot.vercel.app` (anótala exacta).

## 3. Autorizar el origen en el backend (CORS)

En la EC2 (el navegador bloqueará las peticiones hasta hacer esto):

```bash
cd ~/vehiculo_iot
grep '^CORS_ORIGINS' .env            # si no existe, el backend usa: https://margt002.github.io,http://localhost:5500,http://127.0.0.1:5500
nano .env
# CORS_ORIGINS=https://margt002.github.io,https://practica-5-1-cv-iot.vercel.app,http://localhost:5500,http://127.0.0.1:5500
sudo systemctl restart <tu-servicio-uvicorn>
```
Usa el origen exacto (esquema + dominio, sin `/` final). CORS no es autenticación: la API sigue exigiendo el token de sesión.
El WebSocket no usa CORS: se autentica con el token.

## 4. Verificar desde la URL publicada

1. Abre la URL HTTPS → candado válido, sin avisos de *mixed content* en la consola (F12).
2. Inicia sesión (por ejemplo `admin`), elige una unidad **sin** el ESP conectado (chip ESP «Desconectado»).
3. *Iniciar cámara* → permite la cámara → chip Modelo «Listo · GPU/CPU», 21 puntos por mano.
4. *Calibrar* → izquierda y derecha.
5. En Postman: **New → WebSocket** → `wss://appt1.deguel.site/ws/vehiculos/<id>?token=<token de OTRA sesión>` → **Connect** (llega `estado`).
   Para obtener ese token: Swagger `/docs` → `POST /auth/login` → copia `token` (no lo publiques).
6. *Habilitar envío* → haz cada gesto → en la app: HTTP 201; en Postman: `{"tipo":"movimiento","comando":…,"origen":"WEB_VISION"}`.
7. DETENER (botón, Espacio o ambos puños) → evento `DETENER` en Postman.
