/**
 * vozApp.js — micrófono de la app HypokratIA (solo con ?modo=app).
 *
 * Dentro de la app, esta página corre en una vista web de Android, que no tiene
 * el reconocimiento de voz del navegador ni le da el micrófono a la página. Aquí
 * se pone un reconocedor "de la app" con la misma forma que el del navegador
 * (start/stop, onstart/onresult/onerror/onend): escucha el teléfono y la app le
 * pasa el texto. Así useEscucha y la pantalla funcionan igual que en Chrome.
 *
 * Página → app (canal MiSaludApp): {fuente:"ica-asistente", tipo:"voz", accion:"permiso"|"escuchar"|"parar", idioma}
 * App → página: window.__vozApp.permiso(ok) / inicio() / resultado(texto, final) / error(codigo) / fin()
 *
 * Se importa en main.jsx ANTES que la app, para que exista cuando useEscucha mira
 * si hay reconocimiento de voz.
 */
const enApp = (() => {
  try {
    return new URLSearchParams(window.location.search).get("modo") === "app" && Boolean(window.MiSaludApp);
  } catch {
    return false;
  }
})();

if (enApp) {
  const enviar = (accion, extra = {}) => {
    try {
      window.MiSaludApp.postMessage(JSON.stringify({ fuente: "ica-asistente", tipo: "voz", accion, ...extra }));
    } catch {}
  };
  let actual = null;      // reconocedor que está escuchando
  let permisoPend = null; // resolver de la promesa de permiso

  class ReconocedorApp {
    constructor() {
      this.lang = "es-CL";
      this.continuous = false;
      this.interimResults = false;
      this.onstart = this.onresult = this.onerror = this.onend = null;
    }
    start() {
      actual = this;
      enviar("escuchar", { idioma: this.lang });
    }
    stop() {
      if (actual === this) enviar("parar");
    }
    abort() {
      if (actual === this) enviar("parar");
    }
  }

  window.__vozApp = {
    permiso(ok) {
      const r = permisoPend;
      permisoPend = null;
      r?.(Boolean(ok));
    },
    inicio() {
      actual?.onstart?.({});
    },
    resultado(texto, final) {
      const alt = { transcript: String(texto || ""), confidence: 1 };
      const res = Object.assign([alt], { isFinal: Boolean(final), length: 1 });
      actual?.onresult?.({ resultIndex: 0, results: Object.assign([res], { length: 1 }) });
    },
    error(codigo) {
      actual?.onerror?.({ error: codigo || "no-speech" });
    },
    fin() {
      const r = actual;
      r?.onend?.({});
    },
  };

  window.SpeechRecognition = ReconocedorApp;
  window.webkitSpeechRecognition = ReconocedorApp;

  // El permiso de micrófono lo da la app (una vez, para la app)
  const md = navigator.mediaDevices || {};
  md.getUserMedia = () =>
    new Promise((ok, falla) => {
      permisoPend = (si) => {
        if (si) ok({ getTracks: () => [] });
        else falla(Object.assign(new Error("Sin permiso"), { name: "NotAllowedError" }));
      };
      enviar("permiso");
    });
  try {
    if (!navigator.mediaDevices) Object.defineProperty(navigator, "mediaDevices", { value: md });
  } catch {}
}

export {};
