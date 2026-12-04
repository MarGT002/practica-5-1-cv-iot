# Publicar en `https://appt1.deguel.site/cv/` (EC2 + Caddy)

La página es estática (HTML, CSS y JS), así que la sirve el mismo Caddy que ya publica la API, en la subcarpeta `/cv/`.

**Ahora todo el proyecto se publica junto** (CONTROL en `/control/`, esta página en `/cv/` y la 5.2 en `/sensores/`) con
`bash ~/excavadora-control-frontend/deploy/publicar-sitio.sh` del repositorio de CONTROL. El script de abajo sigue sirviendo solo para `/cv/`.

**Forma rápida (solo /cv/):** en la EC2 ejecuta

```bash
cd ~ && git clone https://github.com/MarGT002/practica-5-1-cv-iot.git    # la primera vez (después: git -C ~/practica-5-1-cv-iot pull)
bash ~/practica-5-1-cv-iot/deploy/publicar-cv.sh
```
El script copia la página, respalda el Caddyfile en `Caddyfile.antes-cv`, **agrega** el bloque `/cv/` sin tocar tus líneas,
valida antes de aplicar y comprueba la página y la API. Abajo están los mismos pasos a mano.
Ventajas: HTTPS con el mismo certificado, **mismo origen que la API** (no hay que tocar CORS) y nada que contratar.
Solo se publican `index.html` y `assets/` (las pruebas y la documentación no).

## 1. Copiar los archivos a la EC2 (una vez)

```bash
cd ~
git clone https://github.com/MarGT002/practica-5-1-cv-iot.git
sudo mkdir -p /var/www/cv
sudo rsync -a --delete ~/practica-5-1-cv-iot/index.html ~/practica-5-1-cv-iot/assets /var/www/cv/
sudo chown -R caddy:caddy /var/www/cv          # Caddy debe poder leerlos
ls /var/www/cv                                 # index.html  assets
```
`/var/www/cv` en lugar de tu carpeta personal: en Ubuntu el usuario `caddy` no puede leer `/home/ubuntu`.

## 2. Agregar `/cv/` al Caddyfile

```bash
sudo cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.respaldo
sudo nano /etc/caddy/Caddyfile
```
Dentro del bloque **existente** de `appt1.deguel.site { … }` agrega lo marcado y deja tu `reverse_proxy` como está, pero dentro de un `handle`:

```caddy
appt1.deguel.site {
	# ---- Práctica 5.1: página de visión en /cv/ ----
	redir /cv /cv/ 308
	handle_path /cv/* {
		root * /var/www/cv
		file_server
		header {
			Content-Security-Policy "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'; style-src 'self' https://cdn.jsdelivr.net https://fonts.googleapis.com; font-src https://cdn.jsdelivr.net https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' blob: mediastream:; connect-src 'self' wss://appt1.deguel.site https://cdn.jsdelivr.net https://storage.googleapis.com; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
			Permissions-Policy "camera=(self), microphone=(), geolocation=()"
			Referrer-Policy "no-referrer"
			X-Content-Type-Options "nosniff"
			Cache-Control "no-cache"
		}
	}

	# ---- API (lo que ya tenías) ----
	handle {
		reverse_proxy 127.0.0.1:8000      # usa el MISMO destino que ya tenías
	}
}
```
Si tu bloque actual tiene otras líneas (logs, encabezados, etc.), consérvalas.

```bash
caddy validate --config /etc/caddy/Caddyfile     # debe decir "Valid configuration"
sudo systemctl reload caddy
curl -sI https://appt1.deguel.site/cv/ | head -3    # HTTP/2 200
curl -s https://appt1.deguel.site/health             # la API sigue respondiendo
```
Si algo falla: `sudo cp /etc/caddy/Caddyfile.respaldo /etc/caddy/Caddyfile && sudo systemctl reload caddy`.

## 3. Actualizar después de cambios

```bash
cd ~/practica-5-1-cv-iot && git pull
sudo rsync -a --delete index.html assets /var/www/cv/ && sudo chown -R caddy:caddy /var/www/cv
```

## 4. CORS

No hace falta: la página (`https://appt1.deguel.site/cv/`) y la API (`https://appt1.deguel.site`) tienen **el mismo origen**.
El WebSocket se autentica con el token de sesión.

## 5. Verificar desde la URL publicada

1. Abre `https://appt1.deguel.site/cv/` → candado válido; en la consola (F12) sin errores de CSP ni *mixed content*.
2. Inicia sesión (por ejemplo `admin`), elige una unidad **sin** el ESP conectado (chip ESP «Desconectado»).
3. *Iniciar cámara* → permite la cámara → chip Modelo «Listo · GPU/CPU», 21 puntos por mano → *Calibrar*.
4. En Postman: **New → WebSocket** → `wss://appt1.deguel.site/ws/vehiculos/<id>?token=<token de OTRA sesión>` → **Connect** (llega `estado`).
   Ese token se obtiene en Swagger `/docs` → `POST /auth/login`. No lo publiques en capturas.
5. *Habilitar envío* → cada gesto → en la app «HTTP 201»; en Postman `{"tipo":"movimiento","comando":…,"origen":"WEB_VISION"}`.
6. DETENER (botón, Espacio o ambos puños) → evento `DETENER` en Postman.
