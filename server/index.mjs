#!/usr/bin/env node
/**
 * API de la web de Halcyon Systems (servidor propio / VPS). Sin dependencias externas.
 *
 *   POST /api/presupuesto  Guarda el pedido en la base y manda el mail con Resend.
 *                          Si el mail falla, el pedido queda guardado y se reintenta solo.
 *   POST /api/borrador     Guarda lo que la persona va escribiendo, aunque no envíe.
 *   GET  /api/salud        Responde { ok: true } (para monitoreo).
 *
 * Base de datos: SQLite (módulo node:sqlite, Node 22.13 o más nuevo). Si no está disponible,
 * guarda en archivos JSON Lines al lado de DB_PATH, así nunca se pierde un dato.
 * Configuración por variables de entorno: ver server/.env.example y server/LEEME.md.
 */
import http from "node:http";
import { readFile, mkdir, appendFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(DIR, "..");

const cfg = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || "127.0.0.1",
  dbPath: process.env.DB_PATH || path.join(DIR, "datos", "halcyon.sqlite"),
  resendKey: process.env.RESEND_API_KEY || "",
  resendUrl: process.env.RESEND_API_URL || "https://api.resend.com/emails", // solo se cambia para pruebas
  mailTo: process.env.MAIL_TO || "hola@halcyon.com.ar",
  mailFrom: process.env.MAIL_FROM || "Web Halcyon Systems <presupuestos@halcyon.com.ar>",
  allowedHosts: (process.env.ALLOWED_HOSTS || "halcyon.com.ar,www.halcyon.com.ar")
    .split(",").map((s) => s.trim()).filter(Boolean),
  serveStatic: process.env.SERVE_STATIC === "1", // solo para probar en tu compu
  trustProxy: process.env.TRUST_PROXY === "1", // detrás de Traefik (Docker): la IP real viene en X-Forwarded-For
};

const NECESIDADES = ["Socios y cuotas", "Gestión comercial", "Automatizaciones", "Tableros y reportes", "Chatbot", "Todavía no sé"];
const PREFERENCIAS = ["WhatsApp", "Mail", "Llamada"];
const MAX = { problema: 2000, nombre: 120, negocio: 200, email: 200, telefono: 40, pagina: 300 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ahora = () => new Date().toISOString();

/* ---------- Almacenamiento ---------- */

async function abrirBase(file) {
  await mkdir(path.dirname(file), { recursive: true });
  try {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(file);
    db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS pedidos (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        creado        TEXT NOT NULL,
        borrador_id   TEXT,
        necesidad     TEXT NOT NULL,   -- JSON: ["Chatbot", ...]
        problema      TEXT,
        nombre        TEXT NOT NULL,
        preferencia   TEXT NOT NULL,   -- WhatsApp | Mail | Llamada
        telefono      TEXT,
        email         TEXT,
        negocio       TEXT,
        pagina        TEXT,
        mail_enviado  INTEGER NOT NULL DEFAULT 0,
        mail_intentos INTEGER NOT NULL DEFAULT 0,
        mail_error    TEXT
      );
      CREATE TABLE IF NOT EXISTS borradores (
        id          TEXT PRIMARY KEY,  -- lo genera el navegador
        creado      TEXT NOT NULL,
        actualizado TEXT NOT NULL,
        paso        INTEGER,
        datos       TEXT NOT NULL,     -- JSON con lo escrito hasta el momento
        enviado     INTEGER NOT NULL DEFAULT 0,
        pedido_id   INTEGER
      );
      CREATE INDEX IF NOT EXISTS pedidos_pendientes ON pedidos (mail_enviado, mail_intentos);
    `);
    const q = {
      insPedido: db.prepare(`INSERT INTO pedidos (creado, borrador_id, necesidad, problema, nombre, preferencia, telefono, email, negocio, pagina)
                             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
      mail: db.prepare(`UPDATE pedidos SET mail_enviado = ?, mail_intentos = mail_intentos + 1, mail_error = ? WHERE id = ?`),
      pendientes: db.prepare(`SELECT * FROM pedidos WHERE mail_enviado = 0 AND mail_intentos < 8 AND creado < ? ORDER BY id LIMIT 20`),
      borrador: db.prepare(`INSERT INTO borradores (id, creado, actualizado, paso, datos) VALUES (?, ?, ?, ?, ?)
                            ON CONFLICT(id) DO UPDATE SET actualizado = excluded.actualizado, paso = excluded.paso, datos = excluded.datos
                            WHERE borradores.enviado = 0`),
      borradorEnviado: db.prepare(`UPDATE borradores SET enviado = 1, pedido_id = ?, actualizado = ? WHERE id = ?`),
    };
    return {
      tipo: "sqlite",
      guardarPedido(p) {
        const r = q.insPedido.run(ahora(), p.borrador_id || null, JSON.stringify(p.necesidad), p.problema, p.nombre,
          p.preferencia, p.telefono || null, p.email || null, p.negocio, p.pagina);
        return Number(r.lastInsertRowid);
      },
      marcarMail(id, ok, error) { q.mail.run(ok ? 1 : 0, error || null, id); },
      pendientes() {
        // solo los de hace más de 2 minutos, para no pisar un envío en curso
        return q.pendientes.all(new Date(Date.now() - 120e3).toISOString()).map((r) => ({ ...r, necesidad: JSON.parse(r.necesidad) }));
      },
      guardarBorrador(b) { q.borrador.run(b.id, ahora(), ahora(), b.paso, JSON.stringify(b.datos)); },
      borradorEnviado(id, pedidoId) { if (id) q.borradorEnviado.run(pedidoId, ahora(), id); },
    };
  } catch (err) {
    console.warn("SQLite no disponible (" + err.message + "). Se guarda en archivos JSON Lines.");
    const base = file.replace(/\.sqlite$/, "");
    const linea = (f, o) => appendFile(`${base}-${f}.jsonl`, JSON.stringify({ fecha: ahora(), ...o }) + "\n");
    return {
      tipo: "jsonl",
      async guardarPedido(p) { const id = randomUUID(); await linea("pedidos", { id, ...p }); return id; },
      async marcarMail(id, ok, error) { await linea("pedidos", { evento: "mail", id, ok, error: error || null }); },
      pendientes() { return []; },
      async guardarBorrador(b) { await linea("borradores", b); },
      async borradorEnviado(id, pedidoId) { if (id) await linea("borradores", { evento: "enviado", id, pedidoId }); },
    };
  }
}

/* ---------- Validación ---------- */

const clean = (v, max) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim().slice(0, max) : "");

function normalizar(raw) {
  const necesidad = (Array.isArray(raw.necesidad) ? raw.necesidad : [raw.necesidad]).filter((v) => NECESIDADES.includes(v));
  const preferencia = PREFERENCIAS.includes(raw.preferencia) ? raw.preferencia : "WhatsApp";
  return {
    necesidad: [...new Set(necesidad)],
    problema: clean(raw.problema, MAX.problema),
    nombre: clean(raw.nombre, MAX.nombre),
    preferencia,
    negocio: clean(raw.negocio, MAX.negocio),
    email: clean(raw.email, MAX.email),
    telefono: clean(raw.telefono, MAX.telefono),
    pagina: clean(raw.pagina, MAX.pagina),
  };
}

function pedidoValido(d) {
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email);
  const telOk = d.telefono.replace(/\D/g, "").length >= 8;
  return d.necesidad.length > 0 && !!d.nombre && (d.preferencia === "Mail" ? emailOk : telOk);
}

/* ---------- Mail (Resend) ---------- */

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function whatsappLink(tel) {
  let n = String(tel || "").replace(/\D/g, "");
  if (n.startsWith("54")) n = n.slice(2);
  if (n.startsWith("9")) n = n.slice(1);
  if (n.startsWith("0")) n = n.slice(1);
  n = n.replace(/^(\d{2,4})15(\d{6,8})$/, "$1$2"); // saca el 15 de celulares escritos a la vieja usanza
  return n.length >= 10 ? `https://wa.me/549${n}` : "";
}

async function enviarMail(d, pedidoId) {
  if (!cfg.resendKey) throw new Error("Falta RESEND_API_KEY");
  const porMail = d.preferencia === "Mail";
  const filas = [
    ["Quiere resolver", d.necesidad.join(", ")],
    ["Qué le hace perder tiempo", d.problema],
    ["Nombre", d.nombre],
    ["Negocio", d.negocio],
    ["Prefiere contacto por", d.preferencia],
    [porMail ? "Mail" : "Teléfono", porMail ? d.email : d.telefono],
  ].filter(([, v]) => v);
  const wa = d.preferencia === "WhatsApp" ? whatsappLink(d.telefono) : "";
  const pie = `Pedido N.° ${pedidoId} · enviado desde ${d.pagina || "la web"}`;
  const text = filas.map(([k, v]) => `${k}: ${v}`).join("\n") + (wa ? `\n\nResponder por WhatsApp: ${wa}` : "") + `\n\n${pie}`;
  const html =
    `<div style="font-family:Arial,sans-serif;font-size:15px;color:#262626;line-height:1.5">` +
    `<p style="font-size:18px;margin:0 0 16px"><strong>Nuevo pedido de presupuesto</strong></p>` +
    `<table cellpadding="6" style="border-collapse:collapse">` +
    filas.map(([k, v]) => `<tr><td style="color:#6B6B6B;vertical-align:top;white-space:nowrap">${esc(k)}</td><td>${esc(v).replace(/\n/g, "<br>")}</td></tr>`).join("") +
    `</table>` +
    (wa ? `<p style="margin-top:16px"><a href="${esc(wa)}" style="color:#B5462A">Responder por WhatsApp</a></p>` : "") +
    `<p style="color:#6B6B6B;font-size:13px;margin-top:24px">${esc(pie)}</p></div>`;
  const subject = `Pedido de presupuesto: ${d.nombre}${d.negocio ? ` (${d.negocio})` : ""}`.slice(0, 180);

  const res = await fetch(cfg.resendUrl, {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.resendKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: cfg.mailFrom, to: [cfg.mailTo], reply_to: porMail ? d.email : undefined, subject, text, html }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const { id } = await res.json().catch(() => ({}));
  return id || "";
}

/* ---------- Límite de envíos por IP (contra abusos) ---------- */

const golpes = new Map();
function permitido(ip, clave, max, ventanaMs) {
  const k = clave + "|" + ip;
  const t = Date.now();
  const lista = (golpes.get(k) || []).filter((x) => t - x < ventanaMs);
  lista.push(t);
  golpes.set(k, lista);
  return lista.length <= max;
}
setInterval(() => {
  const t = Date.now();
  for (const [k, l] of golpes) if (!l.some((x) => t - x < 3600e3)) golpes.delete(k);
}, 600e3).unref();

/* ---------- HTTP ---------- */

function ipDe(req) {
  const directa = req.socket.remoteAddress || "";
  const local = cfg.trustProxy || directa === "127.0.0.1" || directa === "::1" || directa === "::ffff:127.0.0.1";
  const fwd = req.headers["x-forwarded-for"];
  return local && fwd ? String(fwd).split(",")[0].trim() : directa;
}

function origenValido(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // los envíos sin JavaScript de algunos navegadores no lo mandan
  let host = "";
  try { host = new URL(origin).host; } catch { return false; }
  return host === req.headers.host || cfg.allowedHosts.includes(host);
}

function leerCuerpo(req, limite = 32 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const partes = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limite) { reject(new Error("grande")); return; } // se descarta el resto y se responde 400
      partes.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(partes).toString("utf8")));
    req.on("error", reject);
  });
}

function parsear(req, texto) {
  if ((req.headers["content-type"] || "").includes("application/json")) return JSON.parse(texto || "{}");
  const o = {};
  for (const [k, v] of new URLSearchParams(texto)) {
    if (k === "necesidad") (o.necesidad ||= []).push(v);
    else o[k] = v;
  }
  return o;
}

function responder(res, status, body, comoHtml = false) {
  if (!comoHtml) {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
    return;
  }
  const ok = body.ok;
  const msg = ok
    ? "Listo, recibimos tu pedido. Te contactamos en un día hábil para coordinar la primera charla."
    : body.error === "datos"
      ? "Faltan datos: elegí qué querés resolver y dejanos tu nombre y un teléfono o mail."
      : "No pudimos enviar el pedido. Probá de nuevo en un momento o escribinos a hola@halcyon.com.ar.";
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(`<!doctype html><html lang="es-AR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${ok ? "Pedido recibido" : "No se pudo enviar"} | Halcyon Systems</title><link rel="stylesheet" href="/styles.css"></head><body><main class="wrap section form-reply"><h1 class="h2">${ok ? "Gracias" : "Algo salió mal"}</h1><p>${esc(msg)}</p><a class="btn btn--primary" href="/${ok ? "" : "#presupuesto"}">Volver a la web</a></main></body></html>`);
}

async function manejarPresupuesto(req, res, base) {
  const comoHtml = !(req.headers["content-type"] || "").includes("application/json");
  if (!origenValido(req)) return responder(res, 403, { ok: false, error: "origen" }, comoHtml);
  if (!permitido(ipDe(req), "pedido", 10, 3600e3)) return responder(res, 429, { ok: false, error: "limite" }, comoHtml);
  let raw;
  try { raw = parsear(req, await leerCuerpo(req)); } catch { return responder(res, 400, { ok: false, error: "datos" }, comoHtml); }

  // Trampa para bots: campo oculto completado o envío en menos de 1,5 s. Se responde "ok" sin guardar.
  if (raw.web || (typeof raw.ms === "number" && raw.ms < 1500)) return responder(res, 200, { ok: true }, comoHtml);

  const d = normalizar(raw);
  if (!pedidoValido(d)) return responder(res, 400, { ok: false, error: "datos" }, comoHtml);
  if (d.preferencia === "Mail") d.telefono = ""; else d.email = "";
  d.borrador_id = UUID.test(raw.borrador_id || "") ? raw.borrador_id : null;

  // 1) Guardar. 2) Mandar el mail. Si el mail falla, el pedido igual queda guardado y se reintenta.
  let id = null;
  try {
    id = await base.guardarPedido(d);
    await base.borradorEnviado(d.borrador_id, id);
  } catch (err) {
    console.error("No se pudo guardar el pedido", err);
  }
  try {
    const resendId = await enviarMail(d, id ?? "sin guardar");
    console.log(`Pedido ${id ?? "sin guardar"}: mail enviado (Resend ${resendId})`);
    if (id !== null) await base.marcarMail(id, true);
  } catch (err) {
    console.error("No se pudo mandar el mail del pedido", id, err.message);
    if (id !== null) await base.marcarMail(id, false, err.message);
    else return responder(res, 502, { ok: false, error: "envio" }, comoHtml); // no se guardó ni se mandó
  }
  return responder(res, 200, { ok: true }, comoHtml);
}

async function manejarBorrador(req, res, base) {
  if (!origenValido(req)) return responder(res, 403, { ok: false, error: "origen" });
  if (!permitido(ipDe(req), "borrador", 120, 600e3)) return responder(res, 429, { ok: false, error: "limite" });
  let raw;
  try { raw = JSON.parse(await leerCuerpo(req, 16 * 1024)); } catch { return responder(res, 400, { ok: false, error: "datos" }); }
  if (!raw || !UUID.test(raw.id || "") || (raw.datos && raw.datos.web)) return responder(res, 400, { ok: false, error: "datos" });
  const d = normalizar(raw.datos || {});
  delete d.pagina;
  const tieneAlgo = d.necesidad.length || d.problema || d.nombre || d.email || d.telefono || d.negocio;
  if (!tieneAlgo) return responder(res, 200, { ok: true });
  try {
    await base.guardarBorrador({ id: raw.id, paso: Number(raw.paso) === 2 ? 2 : 1, datos: d });
  } catch (err) {
    console.error("No se pudo guardar el borrador", err);
    return responder(res, 500, { ok: false, error: "guardado" });
  }
  return responder(res, 200, { ok: true });
}

/* Archivos estáticos: solo para probar en tu compu (en el servidor los sirve Nginx) */
const TIPOS = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".woff2": "font/woff2", ".xml": "application/xml", ".txt": "text/plain" };
async function servirEstatico(req, res) {
  const ruta = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (/(^|\/)\.|^\/server(\/|$)|\.md$/.test(ruta)) { res.writeHead(404); return res.end(); }
  const file = path.join(ROOT, ruta.endsWith("/") ? ruta + "index.html" : ruta);
  if (!file.startsWith(ROOT)) { res.writeHead(404); return res.end(); }
  try {
    const data = await readFile(file);
    res.writeHead(200, { "Content-Type": TIPOS[path.extname(file)] || "application/octet-stream" });
    res.end(data);
  } catch { res.writeHead(404); res.end("No encontrado"); }
}

/* Reintento de mails que fallaron (cada 10 minutos, hasta 8 intentos) */
async function reintentarMails(base) {
  for (const p of base.pendientes()) {
    try {
      const resendId = await enviarMail(p, p.id);
      base.marcarMail(p.id, true);
      console.log(`Pedido ${p.id}: mail reenviado (Resend ${resendId})`);
    } catch (err) {
      base.marcarMail(p.id, false, err.message);
    }
  }
}

const base = await abrirBase(cfg.dbPath);
if (!cfg.resendKey) console.warn("Atención: falta RESEND_API_KEY. Los pedidos se guardan pero no se manda el mail.");
setInterval(() => reintentarMails(base).catch(() => {}), 600e3).unref();

http.createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, "http://x");
    if (pathname === "/api/presupuesto" && req.method === "POST") return await manejarPresupuesto(req, res, base);
    if (pathname === "/api/borrador" && req.method === "POST") return await manejarBorrador(req, res, base);
    if (pathname === "/api/salud") return responder(res, 200, { ok: true, almacenamiento: base.tipo });
    if (pathname.startsWith("/api/")) return responder(res, 404, { ok: false, error: "ruta" });
    if (cfg.serveStatic && (req.method === "GET" || req.method === "HEAD")) return await servirEstatico(req, res);
    res.writeHead(404); res.end();
  } catch (err) {
    console.error(err);
    if (!res.headersSent) responder(res, 500, { ok: false, error: "interno" });
  }
}).listen(cfg.port, cfg.host, () => {
  console.log(`API de Halcyon escuchando en http://${cfg.host}:${cfg.port} (almacenamiento: ${base.tipo}, base: ${cfg.dbPath})`);
});
