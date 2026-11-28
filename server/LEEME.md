# Web de Halcyon Systems: servidor, mails, datos y visitas

La web es estática: `index.html`, `styles.css`, `main.js`, `fonts/`, `img/` y `assets/`, servida por Nginx.
El formulario de presupuesto lo atiende un servicio chico en Node (`server/index.mjs`), sin dependencias externas, que:

- **Guarda cada pedido** en una base SQLite, aunque falle el mail.
- **Guarda los borradores**: lo que la gente escribe aunque no envíe. Se actualiza mientras escribe, al pasar de paso y al cerrar la página.
- **Manda el mail** a hola@halcyon.com.ar con Resend. Si Resend falla, reintenta cada 10 minutos, hasta 8 veces.

Esta carpeta (`server/`) no se publica: Nginx la bloquea.

---

## 1. Resend (envío de mails), paso a paso

1. Entrá a **resend.com** y tocá **Get started**. Podés registrarte con mail o con tu cuenta de GitHub.
2. En el menú, entrá a **Domains**, tocá **Add Domain** y escribí `halcyon.com.ar`. En **Region** elegí **São Paulo (sa-east-1)**, que es la más cercana.
3. Resend te muestra una tabla de **registros DNS**. Se cargan donde administres el DNS de `halcyon.com.ar` (el panel de tu proveedor de dominio o de DNS; NIC.ar solo delega). Normalmente son:

   | Tipo | Nombre | Valor | Para qué |
   |---|---|---|---|
   | MX | `send` | `feedback-smtp.sa-east-1.amazonses.com` (prioridad 10) | Rebotes |
   | TXT | `send` | `v=spf1 include:amazonses.com ~all` | SPF: autoriza a Resend |
   | TXT | `resend._domainkey` | `p=MIGfMA0G…` (una clave larga) | DKIM: firma los mails |
   | TXT | `_dmarc` *(opcional, recomendado)* | `v=DMARC1; p=none;` | Mejora la entrega |

   **Copiá los valores exactos de tu pantalla de Resend**: los de arriba son de ejemplo y la clave DKIM es única para tu cuenta.

   Estos registros van en el subdominio `send` y en `resend._domainkey`, así que **no tocan el mail que ya usás** en hola@halcyon.com.ar. No borres ni cambies los MX que ya tengas.

   En algunos paneles el nombre se escribe completo (`send.halcyon.com.ar`) y en otros solo `send`. Usá lo que pida tu panel.
4. Volvé a Resend y tocá **Verify DNS Records**. Puede tardar desde unos minutos hasta algunas horas. Está listo cuando el dominio figura como **Verified**.
5. En el menú, entrá a **API Keys** y tocá **Create API Key**:
   - **Name:** `web-halcyon`
   - **Permission:** *Sending access*
   - **Domain:** `halcyon.com.ar`

   Copiá la clave, que empieza con `re_`: **se muestra una sola vez**. Va en `RESEND_API_KEY` (ver el punto 2.4).
   Para el servidor usá una clave de **solo envío**: si alguien la consiguiera, no podría tocar tu cuenta ni tus dominios.
6. El plan gratis permite 3.000 mails por mes (100 por día) y alcanza de sobra. En **Emails** podés ver cada mail enviado y si llegó.

El mail del pedido sale desde `presupuestos@halcyon.com.ar`. No hace falta que esa casilla exista.
- **Si eligió mail:** al tocar **Responder** le contestás directo a la persona.
- **Si eligió WhatsApp:** el mail trae el enlace **Responder por WhatsApp**.

---

## 2. Instalación en el VPS (Ubuntu o Debian)

### 2.1 Requisitos
```bash
# Node 22 (versión 22.13 o más nueva: trae SQLite incorporado)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs nginx certbot python3-certbot-nginx sqlite3
node --version   # tiene que decir v22.13 o más
```

### 2.2 Código
```bash
sudo useradd --system --home /opt/halcyon-web --shell /usr/sbin/nologin halcyon
sudo git clone <URL-de-tu-repositorio> /opt/halcyon-web
sudo chown -R root:root /opt/halcyon-web   # el servicio solo lee el código
```

### 2.3 DNS del dominio
Registros `A` (y `AAAA` si tenés IPv6) de `halcyon.com.ar` y `www.halcyon.com.ar`, apuntando a la IP del VPS.

### 2.4 Variables (claves)
```bash
sudo cp /opt/halcyon-web/server/.env.example /etc/halcyon-web.env
sudo nano /etc/halcyon-web.env        # pegá la RESEND_API_KEY
sudo chmod 600 /etc/halcyon-web.env
```

### 2.5 Servicio
```bash
sudo cp /opt/halcyon-web/server/halcyon-api.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now halcyon-api
sudo systemctl status halcyon-api            # tiene que decir "active (running)"
curl http://127.0.0.1:3000/api/salud         # {"ok":true,"almacenamiento":"sqlite"}
```

### 2.6 Nginx y certificado
```bash
sudo mkdir -p /var/www/certbot
# Primero el certificado: con el sitio por defecto de Nginx alcanza
sudo certbot certonly --nginx -d halcyon.com.ar -d www.halcyon.com.ar
sudo cp /opt/halcyon-web/server/nginx-halcyon.conf /etc/nginx/sites-available/halcyon.com.ar
sudo ln -s /etc/nginx/sites-available/halcyon.com.ar /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

### 2.7 Prueba real
Abrí https://halcyon.com.ar, mandá un pedido de prueba y fijate que:
- Llegue el mail a hola@halcyon.com.ar (y figure en Resend, en **Emails**).
- Esté en la base: `sudo sqlite3 /var/lib/halcyon-web/halcyon.sqlite "select id, creado, nombre, mail_enviado from pedidos;"`

### 2.8 Actualizar la web más adelante
```bash
cd /opt/halcyon-web && sudo git pull && sudo systemctl restart halcyon-api
```

---

## 3. Ver y exportar los datos guardados

La base está en `/var/lib/halcyon-web/halcyon.sqlite` y tiene dos tablas:

- **`pedidos`**: los que tocaron **Enviar**. Guarda fecha, qué quiere resolver, problema, nombre, preferencia, teléfono o mail, negocio, si el mail salió (`mail_enviado`) y el error si falló.
- **`borradores`**: todo lo que se escribió, aunque no se haya enviado. Guarda el paso al que llegó, los datos en JSON, si terminó en un pedido (`enviado`, `pedido_id`) y las fechas.

```bash
# Pedidos de los últimos días
sudo sqlite3 -header -column /var/lib/halcyon-web/halcyon.sqlite \
  "select id, creado, nombre, preferencia, coalesce(telefono, email) contacto, negocio, mail_enviado from pedidos order by id desc limit 20;"

# Gente que empezó y no envió (para recontactar si dejó contacto)
sudo sqlite3 -header -column /var/lib/halcyon-web/halcyon.sqlite \
  "select actualizado, paso, datos from borradores where enviado = 0 order by actualizado desc limit 20;"

# Exportar a CSV (para Excel o para el futuro back)
sudo sqlite3 -header -csv /var/lib/halcyon-web/halcyon.sqlite "select * from pedidos;"    > pedidos.csv
sudo sqlite3 -header -csv /var/lib/halcyon-web/halcyon.sqlite "select * from borradores;" > borradores.csv
```

**Copia de seguridad diaria (recomendado).** Hay que agregarla con `sudo crontab -e`. Guarda los últimos 30 días:
```
15 3 * * * sqlite3 /var/lib/halcyon-web/halcyon.sqlite ".backup '/var/backups/halcyon-$(date +\%F).sqlite'" && find /var/backups -name 'halcyon-*.sqlite' -mtime +30 -delete
```

Cuando sumen el back, estas tablas se importan tal cual: SQLite se lee desde cualquier lenguaje, o se pasa a Postgres o MySQL con el CSV.

---

## 4. Medición de visitas

### 4.1 Cloudflare Web Analytics (sin cookies)
No hace falta tener el dominio en Cloudflare.
1. Creá una cuenta gratis en **dash.cloudflare.com**.
2. Entrá a **Analytics & Logs**, después a **Web Analytics**, y tocá **Add a site**. Escribí `halcyon.com.ar`.
3. Te muestra un fragmento de JavaScript con `"token": "xxxxxxxx…"`. Copiá **solo ese token**.
4. Pegalo en `main.js`, en `const CF_ANALYTICS_TOKEN = "…";`, y actualizá la web (punto 2.8).
5. En unos minutos vas a ver visitas, páginas, países, dispositivos y de dónde llegan. La configuración de Nginx ya permite su script.

### 4.2 Google Search Console (cómo te encuentran en Google)
1. Entrá a **search.google.com/search-console**, tocá **Agregar propiedad** y elegí **Dominio**. Escribí `halcyon.com.ar`.
2. Google te da un registro **TXT** (`google-site-verification=…`). Cargalo en el DNS del dominio, en el nombre `@`, y tocá **Verificar**.
3. Entrá a **Sitemaps** y agregá `https://halcyon.com.ar/sitemap.xml`.
4. En unos días vas a ver qué búsquedas te muestran y cuántos clics recibís.

### 4.3 Embudo del formulario (ya incluido)
Con la tabla `borradores` sabés cuánta gente empezó el formulario, hasta qué paso llegó y cuántos terminaron en pedido:
```bash
sudo sqlite3 /var/lib/halcyon-web/halcyon.sqlite \
  "select count(*) empezaron, sum(paso = 2) llegaron_al_paso_2, sum(enviado) enviaron from borradores;"
```

---

## 5. Probar en tu compu

```bash
node --env-file=server/.env server/index.mjs
# Abrí http://127.0.0.1:3000. Los pedidos se guardan en server/datos/ y el mail sale de verdad por Resend.
```
`server/.env` tiene la clave de Resend y **no se sube al repositorio** (está en `.gitignore`). Sin ese archivo los pedidos se guardan igual, pero no sale el mail.

## 6. Privacidad
El formulario avisa que lo escrito se guarda aunque no se envíe. Conviene revisar con un profesional si hace falta una política de privacidad formal según la Ley 25.326. También conviene borrar periódicamente los borradores viejos que no terminaron en pedido, por ejemplo los de más de 6 meses:
```bash
sudo sqlite3 /var/lib/halcyon-web/halcyon.sqlite "delete from borradores where enviado = 0 and actualizado < date('now','-6 months');"
```
