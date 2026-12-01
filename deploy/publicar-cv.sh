#!/usr/bin/env bash
# Publica la Práctica 5.1 en https://appt1.deguel.site/cv/ usando el Caddy que ya sirve la API.
#  - Copia SOLO index.html y assets/ a /var/www/cv
#  - Respalda /etc/caddy/Caddyfile y AGREGA el bloque /cv/ al inicio del sitio appt1.deguel.site
#    (no modifica ni borra ninguna línea existente; la API sigue igual)
#  - Valida la configuración nueva ANTES de aplicarla; si no es válida, no cambia nada
# Uso (en la EC2):  bash ~/practica-5-1-cv-iot/deploy/publicar-cv.sh
# Deshacer:         sudo cp /etc/caddy/Caddyfile.antes-cv /etc/caddy/Caddyfile && sudo systemctl reload caddy

SITE="appt1.deguel.site"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
CADDYFILE="/etc/caddy/Caddyfile"
DEST="/var/www/cv"

paso() { printf '\n\033[1;35m==> %s\033[0m\n' "$1"; }
falla() { printf '\n\033[1;31mERROR: %s\033[0m\n' "$1"; exit 1; }

paso "1/5 Copiando la página a $DEST"
[ -f "$REPO/index.html" ] && [ -d "$REPO/assets" ] || falla "No encuentro index.html y assets en $REPO"
sudo mkdir -p "$DEST" || falla "No pude crear $DEST"
sudo rm -rf "$DEST/assets" "$DEST/index.html"
sudo cp -r "$REPO/index.html" "$REPO/assets" "$DEST/" || falla "No pude copiar los archivos"
id caddy >/dev/null 2>&1 && sudo chown -R caddy:caddy "$DEST"
sudo chmod -R a+rX "$DEST"
ls "$DEST"

paso "2/5 Revisando el Caddyfile"
[ -f "$CADDYFILE" ] || falla "No existe $CADDYFILE"
if sudo grep -q "Práctica 5.1: página de visión" "$CADDYFILE"; then
  echo "El bloque /cv/ ya estaba en el Caddyfile: solo se actualizaron los archivos."
  sudo systemctl reload caddy
else
  paso "3/5 Respaldando el Caddyfile en $CADDYFILE.antes-cv"
  sudo cp "$CADDYFILE" "$CADDYFILE.antes-cv" || falla "No pude respaldar"

  TMP_BLOCK="$(mktemp)"
  cat > "$TMP_BLOCK" <<'BLOQUE'

	# ---- Práctica 5.1: página de visión por computadora en /cv/ (agregado) ----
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
	# ---- fin del bloque agregado ----
BLOQUE

  # Todo el trabajo se hace con el usuario actual sobre copias propias (sin sudo en /tmp)
  TMP_OLD="$(mktemp)"; TMP_NEW="$(mktemp)"
  sudo cat "$CADDYFILE" > "$TMP_OLD" || falla "No pude leer $CADDYFILE"
  python3 - "$TMP_OLD" "$TMP_BLOCK" "$TMP_NEW" "$SITE" <<'PY'
import re, sys
src, block, out, site = sys.argv[1:5]
s = open(src, encoding="utf-8").read()
# primera línea de apertura del sitio, p. ej. "appt1.deguel.site {" o "https://appt1.deguel.site, otro {"
m = re.search(r"^[^\n#]*" + re.escape(site) + r"[^\n]*\{[ \t]*$", s, re.M)
if not m:
    sys.exit(2)
nuevo = s[:m.end()] + open(block, encoding="utf-8").read() + s[m.end():]
open(out, "w", encoding="utf-8").write(nuevo)
PY
  RC=$?
  [ $RC -eq 2 ] && falla "No encontré el bloque de $SITE en el Caddyfile (no se cambió nada)"
  [ $RC -ne 0 ] && falla "No pude preparar el Caddyfile nuevo (no se cambió nada)"

  paso "4/5 Validando la configuración nueva (todavía no se aplica)"
  if ! sudo caddy validate --config "$TMP_NEW" --adapter caddyfile; then
    falla "La configuración nueva no es válida. NO se cambió nada. Mándale este mensaje a Claude."
  fi
  sudo cp "$TMP_NEW" "$CADDYFILE" && sudo systemctl reload caddy || {
    sudo cp "$CADDYFILE.antes-cv" "$CADDYFILE"; sudo systemctl reload caddy
    falla "No se pudo recargar Caddy; se restauró el respaldo."
  }
  rm -f "$TMP_BLOCK" "$TMP_NEW" "$TMP_OLD"
fi

paso "5/5 Comprobando"
sleep 2
printf 'Página /cv/  -> '; curl -s -o /dev/null -w '%{http_code}\n' "https://$SITE/cv/"
printf 'JavaScript   -> '; curl -s -o /dev/null -w '%{http_code}\n' "https://$SITE/cv/assets/js/app.js"
printf 'API /health  -> '; curl -s "https://$SITE/health"; echo
echo
echo "Listo. Abre https://$SITE/cv/ en tu navegador. (Esperado: 200, 200 y {\"status\":\"ok\",...})"
