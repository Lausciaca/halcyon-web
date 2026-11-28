/* Halcyon Systems — JavaScript mínimo de la web */

/* Clientes que aparecen en la grilla de logos (sección "Clientes").
   Cada logo va en assets/clientes/ con el nombre de "archivo" (.svg o .png).
   Si el archivo no está, se muestra el nombre en texto.
   Sumá un cliente solo si dio permiso para usar su nombre y logo. */
const CLIENTES = [
  { nombre: "Club de Pescadores de Villa Constitución", archivo: "club-de-pescadores-villa-constitucion.png" },
  { nombre: "Sinelin S.R.L.", archivo: "sinelin-srl.png" },
  { nombre: "Instituto de Formación Villa Constitución", archivo: "instituto-de-formacion-villa-constitucion.png" },
  { nombre: "Municipio de Villa Constitución", archivo: "municipio-villa-constitucion.png" },
  { nombre: "Mistage", archivo: "mistage.png" },
  { nombre: "Sciaca", archivo: "sciaca.png" },
  { nombre: "IntegraTaller", archivo: "integrataller.png" },
];

/* Mail de contacto que se muestra en la página (Clientes, Contacto y pie).
   Cambiándolo acá se actualizan todos los enlaces. En el HTML queda escrito
   hola@halcyon.com.ar para quien navega sin JavaScript: si lo cambiás, cambialo también ahí. */
const EMAIL = "hola@halcyon.com.ar";

/* Dirección del portal de clientes.
   Mientras esté vacía, la sección "Ya sos cliente" muestra el texto de transición y lleva a WhatsApp.
   Cuando el portal esté listo, poné acá la dirección, por ejemplo:
   const PORTAL_URL = "https://portal.halcyon.com.ar"; */
const PORTAL_URL = "";

/* Medición de visitas con Cloudflare Web Analytics (sin cookies).
   Pegá acá el token que te da Cloudflare (Analytics & Logs > Web Analytics > Add a site >
   "Manage site" > el valor de "token" del fragmento JavaScript). Vacío = no se mide nada. */
const CF_ANALYTICS_TOKEN = "";

/* Envío del formulario de presupuesto: lo recibe la función de Cloudflare Pages
   en functions/api/presupuesto.js, que manda el mail con Resend. */
const FORM_ENDPOINT = "/api/presupuesto";
/* Lo que la persona va escribiendo se guarda también en el servidor, aunque no envíe */
const DRAFT_ENDPOINT = "/api/borrador";

(function () {
  "use strict";

  /* 0. Medición de visitas (Cloudflare Web Analytics) */
  if (CF_ANALYTICS_TOKEN) {
    var beacon = document.createElement("script");
    beacon.defer = true;
    beacon.src = "https://static.cloudflareinsights.com/beacon.min.js";
    beacon.setAttribute("data-cf-beacon", JSON.stringify({ token: CF_ANALYTICS_TOKEN }));
    document.head.appendChild(beacon);
  }

  /* 1. Portal de clientes: alterna entre la versión actual y la futura */
  if (PORTAL_URL) {
    var off = document.querySelector('[data-portal="off"]');
    var on = document.querySelector('[data-portal="on"]');
    var link = document.getElementById("portal-link");
    if (off && on && link) {
      link.href = PORTAL_URL;
      off.hidden = true;
      on.hidden = false;
    }
  }

  /* 2. Mail de contacto */
  document.querySelectorAll("[data-email]").forEach(function (a) {
    a.href = "mailto:" + EMAIL;
    a.textContent = EMAIL;
  });

  /* 3. Botón del encabezado: con borde mientras se ve el botón de la portada,
     ladrillo cuando sale de pantalla. Con movimiento reducido cambia sin transición
     (las transiciones se apagan en styles.css). */
  var headerCta = document.getElementById("header-cta");
  var heroCta = document.getElementById("hero-cta");
  if (headerCta && heroCta && "IntersectionObserver" in window) {
    new IntersectionObserver(function (entries) {
      headerCta.classList.toggle("is-accent", !entries[0].isIntersecting);
    }).observe(heroCta);
  } else if (headerCta) {
    headerCta.classList.add("is-accent");
  }

  /* 4. Menú en celular */
  var toggle = document.querySelector(".menu-toggle");
  var nav = document.getElementById("nav");
  if (toggle && nav) {
    var label = toggle.querySelector(".visually-hidden");
    var useEl = toggle.querySelector("use");
    toggle.hidden = false;

    var setOpen = function (open) {
      nav.classList.toggle("is-open", open);
      toggle.setAttribute("aria-expanded", String(open));
      label.textContent = open ? "Cerrar menú" : "Abrir menú";
      useEl.setAttribute("href", open ? "#i-cerrar" : "#i-menu");
    };

    toggle.addEventListener("click", function () {
      setOpen(toggle.getAttribute("aria-expanded") !== "true");
    });
    nav.addEventListener("click", function (e) {
      if (e.target.closest("a")) setOpen(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && nav.classList.contains("is-open")) {
        setOpen(false);
        toggle.focus();
      }
    });
    document.addEventListener("click", function (e) {
      if (nav.classList.contains("is-open") && !nav.contains(e.target) && !toggle.contains(e.target)) {
        setOpen(false);
      }
    });
  }

  /* 5. Grilla de logos de clientes, generada desde CLIENTES */
  var logos = document.getElementById("logos");
  if (logos) {
    logos.style.setProperty("--n", Math.min(CLIENTES.length, 8));
    CLIENTES.forEach(function (cliente) {
      var li = document.createElement("li");
      var img = document.createElement("img");
      img.src = "/assets/clientes/" + cliente.archivo;
      img.alt = cliente.nombre;
      img.loading = "lazy";
      img.decoding = "async";
      img.addEventListener("error", function () {
        var name = document.createElement("span");
        name.className = "logos__name";
        name.textContent = cliente.nombre;
        img.replaceWith(name);
      }, { once: true });
      li.appendChild(img);
      logos.appendChild(li);
    });
  }

  /* Botones de mail del portal */
  document.querySelectorAll("[data-email-btn]").forEach(function (a) { a.href = "mailto:" + EMAIL; });

  /* 7. Formulario de presupuesto: dos pasos, borrador guardado en este navegador
     y envío automático a FORM_ENDPOINT (sin abrir el programa de correo) */
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var form = document.getElementById("quote-form");
  if (form) {
    var steps = Array.prototype.slice.call(form.querySelectorAll(".form__step"));
    var progress = form.querySelector(".form__progress");
    var bar = document.getElementById("form-bar");
    var stepLabel = document.getElementById("form-step-label");
    var live = document.getElementById("form-live");
    var statusBox = document.getElementById("form-status");
    var statusText = document.getElementById("form-status-text");
    var doneBox = document.getElementById("form-done");
    var draftBox = document.getElementById("form-draft");
    var submitBtn = form.querySelector(".form__submit");
    var submitLabel = submitBtn.querySelector("span");
    var phoneField = form.querySelector('[data-contacto="telefono"]');
    var mailField = form.querySelector('[data-contacto="email"]');
    var phoneLabel = document.getElementById("lbl-telefono");
    var current = 0;
    var sent = false;
    var sending = false;
    var startedAt = Date.now();
    var DRAFT_KEY = "halcyon-presupuesto-borrador";
    var DRAFT_DAYS = 30;
    var FIELDS = ["problema", "nombre", "telefono", "email", "negocio"];
    var nuevoId = function () {
      if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
      return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
        var r = Math.random() * 16 | 0;
        return (c === "x" ? r : (r & 3 | 8)).toString(16);
      });
    };
    var draftId = nuevoId();

    form.classList.add("is-enhanced");
    form.querySelectorAll("[data-nojs]").forEach(function (el) { el.hidden = true; });

    var preferencia = function () {
      var r = form.querySelector('[name="preferencia"]:checked');
      return r ? r.value : "WhatsApp";
    };

    /* Según cómo prefiera el contacto, se pide teléfono o mail (uno solo) */
    var syncContact = function () {
      var byMail = preferencia() === "Mail";
      mailField.hidden = !byMail;
      phoneField.hidden = byMail;
      phoneLabel.textContent = preferencia() === "Llamada" ? "Tu teléfono" : "Tu número de WhatsApp";
      setError(byMail ? "telefono" : "email", "");
    };

    var setError = function (name, msg) {
      var el = document.getElementById("err-" + name);
      if (el) el.textContent = msg || "";
      var target = name === "necesidad" ? form.querySelector('.form__step[data-step="1"] .chips') : form.elements[name];
      if (target && target.nodeType === 1) {
        if (msg) target.setAttribute("aria-invalid", "true");
        else target.removeAttribute("aria-invalid");
      }
      return !msg;
    };

    var showStep = function (i, moveFocus) {
      steps.forEach(function (s, n) { s.hidden = n !== i; });
      current = i;
      bar.style.width = ((i + 1) / steps.length * 100) + "%";
      stepLabel.textContent = "Paso " + (i + 1) + " de " + steps.length;
      if (moveFocus) {
        live.textContent = stepLabel.textContent + ". " + steps[i].querySelector("legend").textContent;
        if (form.getBoundingClientRect().top < 0) form.scrollIntoView({ block: "start", behavior: reduceMotion ? "auto" : "smooth" });
        var first = steps[i].querySelector("input:not([type=checkbox]):not([type=radio]), textarea") || steps[i].querySelector("input");
        if (first) first.focus({ preventScroll: true });
      }
    };

    var validate = function (i) {
      var ok;
      if (i === 0) {
        ok = setError("necesidad", form.querySelector('[name="necesidad"]:checked') ? "" : "Elegí al menos una opción.");
      } else {
        var a = setError("nombre", form.elements.nombre.value.trim() ? "" : "Escribí tu nombre.");
        var b = preferencia() === "Mail"
          ? setError("email", /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.elements.email.value.trim()) ? "" : "Revisá el mail: parece incompleto.")
          : setError("telefono", form.elements.telefono.value.replace(/\D/g, "").length >= 8 ? "" : "Dejanos un número con código de área, por ejemplo 341 555 1234.");
        ok = a && b;
      }
      if (!ok) {
        var bad = steps[i].querySelector('input[aria-invalid="true"], textarea[aria-invalid="true"]') || steps[i].querySelector('[name="necesidad"]');
        if (bad) bad.focus();
      }
      return ok;
    };

    /* Datos que se envían (solo el contacto que corresponde a la preferencia) */
    var collect = function () {
      var data = {
        necesidad: Array.prototype.map.call(form.querySelectorAll('[name="necesidad"]:checked'), function (c) { return c.value; }),
        problema: form.elements.problema.value.trim(),
        nombre: form.elements.nombre.value.trim(),
        preferencia: preferencia(),
        negocio: form.elements.negocio.value.trim()
      };
      if (data.preferencia === "Mail") data.email = form.elements.email.value.trim();
      else data.telefono = form.elements.telefono.value.trim();
      return data;
    };

    /* Borrador: se guarda en este navegador mientras escribe y se borra al enviar */
    var storage = {
      get: function () { try { return JSON.parse(localStorage.getItem(DRAFT_KEY)); } catch (e) { return null; } },
      set: function (v) { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(v)); } catch (e) { /* sin almacenamiento: no pasa nada */ } },
      clear: function () { try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* idem */ } }
    };
    /* Se guarda en el navegador en cada cambio (al instante, para no perder nada si cierra)
       y se agenda la copia en el servidor */
    var saveDraft = function () {
      if (sent) return;
      var v = {
        necesidad: Array.prototype.map.call(form.querySelectorAll('[name="necesidad"]:checked'), function (c) { return c.value; }),
        preferencia: preferencia()
      };
      var hasContent = v.necesidad.length > 0;
      FIELDS.forEach(function (k) { v[k] = form.elements[k].value; if (v[k].trim()) hasContent = true; });
      if (hasContent) {
        storage.set({ v: v, t: Date.now(), id: draftId });
        scheduleServerSave();
      } else {
        storage.clear();
      }
    };

    /* Copia del borrador en el servidor: 1,5 s después de que deja de escribir,
       al cambiar de paso y al salir de la página */
    var serverTimer = null;
    var serverPending = false;
    var draftPayload = function () {
      var datos = collect();
      datos.telefono = form.elements.telefono.value.trim();
      datos.email = form.elements.email.value.trim();
      return JSON.stringify({ id: draftId, paso: current + 1, datos: datos });
    };
    var sendServerDraft = function (useBeacon) {
      clearTimeout(serverTimer);
      if (!serverPending || sent || sending) return;
      serverPending = false;
      var body = draftPayload();
      if (useBeacon && navigator.sendBeacon) {
        navigator.sendBeacon(DRAFT_ENDPOINT, new Blob([body], { type: "application/json" }));
        return;
      }
      fetch(DRAFT_ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json" }, body: body, keepalive: true })
        .catch(function () { serverPending = true; }); /* se reintenta en el próximo cambio */
    };
    var scheduleServerSave = function () {
      serverPending = true;
      clearTimeout(serverTimer);
      serverTimer = setTimeout(sendServerDraft, 1500);
    };
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") sendServerDraft(true);
    });
    window.addEventListener("pagehide", function () { sendServerDraft(true); });
    var restoreDraft = function () {
      var d = storage.get();
      if (!d || !d.v) return false;
      if (Date.now() - d.t > DRAFT_DAYS * 864e5) { storage.clear(); return false; }
      if (d.id && /^[0-9a-f-]{36}$/i.test(d.id)) draftId = d.id;
      var restored = false;
      (d.v.necesidad || []).forEach(function (val) {
        var box = form.querySelector('[name="necesidad"][value="' + String(val).replace(/"/g, "") + '"]');
        if (box) { box.checked = true; restored = true; }
      });
      FIELDS.forEach(function (k) { if (d.v[k]) { form.elements[k].value = d.v[k]; restored = true; } });
      var radio = form.querySelector('[name="preferencia"][value="' + String(d.v.preferencia || "").replace(/"/g, "") + '"]');
      if (radio) radio.checked = true;
      return restored;
    };

    form.addEventListener("input", function (e) {
      var t = e.target;
      if (t.name === "necesidad") setError("necesidad", "");
      else if (t.name === "preferencia") syncContact();
      else if (t.getAttribute("aria-invalid") === "true") setError(t.name, "");
      saveDraft();
    });

    form.addEventListener("click", function (e) {
      if (e.target.closest("[data-next]")) { if (validate(current)) { showStep(current + 1, true); sendServerDraft(false); } }
      else if (e.target.closest("[data-prev]")) showStep(current - 1, true);
    });

    document.getElementById("form-draft-clear").addEventListener("click", function () {
      form.reset();
      storage.clear();
      clearTimeout(serverTimer);
      serverPending = false;
      draftId = nuevoId();
      ["necesidad", "nombre", "telefono", "email"].forEach(function (n) { setError(n, ""); });
      draftBox.hidden = true;
      syncContact();
      showStep(0, false);
      form.querySelector('[name="necesidad"]').focus();
    });

    var setSending = function (on) {
      sending = on;
      submitBtn.disabled = on;
      submitBtn.classList.toggle("is-loading", on);
      submitLabel.textContent = on ? "Enviando…" : "Enviar pedido";
      if (on) form.setAttribute("aria-busy", "true");
      else form.removeAttribute("aria-busy");
    };

    var finish = function (data) {
      sent = true;
      storage.clear();
      steps.forEach(function (s) { s.hidden = true; });
      progress.hidden = true;
      draftBox.hidden = true;
      var how = data.preferencia === "Mail" ? "Te escribimos por mail" : data.preferencia === "Llamada" ? "Te llamamos" : "Te escribimos por WhatsApp";
      document.getElementById("form-done-text").textContent = how + " en un día hábil para coordinar la primera charla.";
      doneBox.hidden = false;
      doneBox.focus();
      /* Medición de conversiones (Google Analytics 4 o Tag Manager, si están instalados) */
      var necesidad = (data.necesidad || []).join(", ");
      if (typeof window.gtag === "function") window.gtag("event", "generate_lead", { formulario: "presupuesto", necesidad: necesidad });
      else if (window.dataLayer && window.dataLayer.push) window.dataLayer.push({ event: "generate_lead", formulario: "presupuesto", necesidad: necesidad });
    };

    var fail = function (code) {
      setSending(false);
      statusText.textContent = code === "datos"
        ? "Revisá los datos e intentá de nuevo."
        : "Probá de nuevo en un momento.";
      statusBox.hidden = false;
    };

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (sent || sending) return;
      if (current < steps.length - 1) { if (validate(current)) showStep(current + 1, true); return; }
      if (!validate(0)) { showStep(0, true); validate(0); return; }
      if (!validate(current)) return;
      statusBox.hidden = true;

      var data = collect();
      if (form.elements.web.value) { finish(data); return; } /* trampa para bots: no se envía nada */

      setSending(true);
      clearTimeout(serverTimer);
      serverPending = false;
      var payload = Object.assign({ web: "", ms: Date.now() - startedAt, pagina: location.href, borrador_id: draftId }, data);
      var ctrl = "AbortController" in window ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 15000);
      fetch(FORM_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify(payload),
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok || !j.ok) throw j;
          finish(data);
        });
      }).catch(function (err) {
        fail(err && err.error);
      }).then(function () { clearTimeout(timer); });
    });

    /* Los enlaces "Presupuestar…" de cada servicio dejan marcada esa opción en el paso 1 */
    document.addEventListener("click", function (e) {
      var link = e.target.closest("[data-intent]");
      if (!link || sent) return;
      var box = form.querySelector('[name="necesidad"][value="' + link.getAttribute("data-intent") + '"]');
      if (box) { box.checked = true; setError("necesidad", ""); saveDraft(); }
    });

    if (restoreDraft()) draftBox.hidden = false;
    syncContact();
    showStep(0, false);
  }

  /* 8. Botón fijo "Pedí tu presupuesto" en celular: aparece al pasar la portada
     y se esconde mientras se ve el formulario */
  var sticky = document.getElementById("sticky-cta");
  var quoteSection = document.getElementById("presupuesto");
  if (sticky && heroCta && quoteSection && "IntersectionObserver" in window) {
    var stickyLink = sticky.querySelector("a");
    var heroOn = true;
    var quoteOn = false;
    var updateSticky = function () {
      var visible = !heroOn && !quoteOn;
      sticky.classList.toggle("is-visible", visible);
      sticky.setAttribute("aria-hidden", String(!visible));
      stickyLink.tabIndex = visible ? 0 : -1;
    };
    new IntersectionObserver(function (en) { heroOn = en[0].isIntersecting; updateSticky(); }).observe(heroCta);
    new IntersectionObserver(function (en) { quoteOn = en[0].isIntersecting; updateSticky(); }).observe(quoteSection);
  }

  /* 9. Aparición suave al hacer scroll.
     Solo se ocultan los elementos que todavía no están en pantalla, así nunca parpadea
     lo que ya se ve. Sin efecto si el sistema pide reducir el movimiento. */
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!reduce && "IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-in");
          io.unobserve(entry.target);
        }
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.1 });

    var vh = window.innerHeight;
    document.querySelectorAll("[data-reveal]").forEach(function (el) {
      if (el.getBoundingClientRect().top < vh) return;
      var group = el.parentElement && el.parentElement.hasAttribute("data-stagger") ? el.parentElement : null;
      if (group) el.style.setProperty("--i", Array.prototype.indexOf.call(group.children, el));
      el.classList.add("reveal");
      io.observe(el);
    });
  }
})();

