// src/asistentes/comun/PantallaAsistentes.jsx
// La pantalla donde atienden los asistentes de voz de ICA: Ica (recepcion), Ipo
// (dolor y examenes) y Sophia (investigadora: evidencia cientifica). Aqui esta lo
// comun: la voz y el microfono, como se pregunta (por voz, repregunta y botones),
// los puntos dolorosos, la agenda en un iframe, la orden para descargar, la
// respuesta completa de Sophia con sus estudios, la burbuja de la pagina principal
// y el dibujo de quien esta atendiendo. Lo que hace cada uno esta en su carpeta:
//   ica/flujoIca.js        (recepcion, hora, pasar a Ipo)       ica/textosIca.js        ica/AvatarIca.jsx
//   ipo/flujoIpo.js        (dolor, examenes, orden)             ipo/textosIpo.js        ipo/AvatarIpo.jsx
//   sophia/flujoSophia.js  (evidencia, con o sin caso de Ipo)   sophia/textosSophia.js  sophia/AvatarSophia.jsx
//   comun/agenda.js        (buscar hora con un medico, la usan todos)
//
// QUIEN RECIBE: Ica en la burbuja de la pagina principal (?modo=widget) o con
// ?asistente=ica; Sophia con ?asistente=sophia (solo para preguntas); Ipo
// entrando directo a app.icarticular.cl (como antes).
// Los tres se pasan al paciente en esta misma pantalla (pasarA). Ipo le pasa a
// Sophia todo el caso (sin nombre ni RUT); Sophia lo manda a Backend-avatar-medico
// para buscar la evidencia.
//
// MISALUD (?modo=misalud&motivo=dolor|generales|preop|hora dentro de un iframe de
//    misalud.icarticular.cl): el asistente de MiSalud (Katia, o como el paciente lo
//    llame) le pasa el paciente a Ipo (dolor, examenes) o a Ica (hora). Los datos
//    (nombre, RUT, correo, edad, sexo, zona y lado) llegan por postMessage, nunca en
//    la URL, y solo desde un origen de confianza: no se vuelven a preguntar y la
//    orden sale sin el formulario. Al terminar avisa "terminado" a MiSalud; la ✕
//    avisa "cerrar". Con los datos llega un "codigo" (cifrado, de MiSalud): va con
//    la orden y el backend la graba en la ficha del paciente.
//    SIN "COMENZAR": el paciente ya toco a su asistente en MiSalud; apenas llegan
//    sus datos, Ipo / Ica parten solos (si el navegador deja sonar el audio dentro
//    del panel; si no, queda el boton Comenzar como siempre).
//    AL TERMINAR no se pregunta "¿algo mas?": se le devuelve el paciente a su
//    asistente junto con la orden (el PDF, para que la descargue alla) y la hora
//    reservada, por postMessage solo al origen de confianza.
//
// WIDGET (?modo=widget dentro de un iframe de icarticular.cl / hipokratia.health):
//    muestra solo una burbuja "¿Te ayudo?"; al tocarla avisa a la pagina para que
//    agrande el iframe y el asistente parte hablando al tiro (el toque ocurre en esta
//    pagina, como exige el navegador para voz y microfono). La ✕ la vuelve a burbuja.
//
// APP (?modo=app): el micrófono es el del teléfono (comun/vozApp.js) y, como la app
//    deja sonar el audio sin toque, Ipo parte solo, sin "Comenzar".
//
// MICROFONO: al tocar "Comenzar" se pide permiso con getUserMedia (dentro del toque,
// como exige el navegador). Si no hay permiso o microfono, se avisa en pantalla y
// todo sigue con botones y texto. Si el paciente no responde en 10 s, aparecen
// los botones igual.
//
// FLUIDEZ:
//  - Lo que dice el asistente se ve en pantalla: si dice algo que no es la pregunta
//    (un traspaso, un "gracias"), se deja de mostrar la pregunta anterior.
//  - Tocar un boton mientras el asistente todavia habla lo corta y toma la respuesta.
//  - Al decir una pregunta, el microfono se enciende ~0,3 s antes de que termine,
//    para escuchar apenas se calla; el silencio para dar por terminada la respuesta
//    es corto en preguntas cerradas y largo en las abiertas (el relato).
//  - Al abrir se despierta al backend y se pide el saludo; al Comenzar, las primeras
//    preguntas: suenan al tiro con la voz de Azure (PRECARGA).
//  - api.mientras(sesion, promesa): si algo demora (el agente, el analisis, la
//    agenda), el asistente dice un "mm, déjame ver" para no quedar en silencio.
"use client";
import Consentimiento, { consentimientoVigente, yaAceptado, aceptadoEnEsteEquipo, identificarConsentimiento } from "./Consentimiento.jsx";
import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import "../../app.css";
import AvatarIca from "../ica/AvatarIca.jsx";
import AvatarIpo from "../ipo/AvatarIpo.jsx";
import AvatarSophia from "../sophia/AvatarSophia.jsx";
import { PERSONAJE_ICA, MENU_ICA, TRASPASO_ICA } from "../ica/textosIca.js";
import { PERSONAJE_IPO, MENU, ACCION_FINAL, FRASES, SALUDO } from "../ipo/textosIpo.js";
import { PERSONAJE_SOPHIA, MENU_SOPHIA, FRASES_SOPHIA, etiquetaSalida } from "../sophia/textosSophia.js";
import { ZONAS, PREGUNTAS_EXTRA, CIRUGIAS, PREGUNTAS } from "../ipo/bancoPreguntas.js";
import { FRASES_COMUNES, TIPO_EXAMEN, RELLENOS, RELLENOS_LARGOS } from "./textosComunes.js";
import { crearFlujoIca } from "../ica/flujoIca.js";
import { crearFlujoIpo, ORDEN, ZONAS_MAPPER, limpiarPuntosPrevios } from "../ipo/flujoIpo.js";
import { crearFlujoSophia, despertarSophia } from "../sophia/flujoSophia.js";
import { crearAgenda, RESERVAS_ORIGEN, leerReserva, fechaEnVoz } from "./agenda.js";
import useVoz, { vozSoportada, despertarVoz, precargarVoces } from "./useVoz.js";
import useEscucha, { escuchaSoportada } from "./useEscucha.js";
import {
  interpretarZona, interpretarLado, interpretarEdad, interpretarSexo, interpretarSiNo,
  formatearRut, validarRut, interpretarMenu, interpretarItems, interpretarCirugia,
  interpretarTipoExamen, interpretarAccionFinal, interpretarNivelColumna,
} from "./interpretar.js";
// Cuerpo 3D en vez de los dibujos (se carga solo cuando se necesita)
const Cuerpo3D = lazy(() => import("./cuerpo3d/Cuerpo3D.jsx"));
import { resolveZonaKey } from "../../mappers/mapperRegistry.js";
import FormularioResonancia from "../../components/FormularioResonancia.jsx";
import logoICA from "../../assets/ica.jpg";
import { MODO_APRENDE } from "./marca.js";

// Quien es quien (nombre, rol y voz de cada asistente) y su dibujo
const PERSONAJES = { ica: PERSONAJE_ICA, ipo: PERSONAJE_IPO, sophia: PERSONAJE_SOPHIA };
const AVATARES = { ica: AvatarIca, ipo: AvatarIpo, sophia: AvatarSophia };

// Sin respuesta en este tiempo, aparecen los botones aunque haya voz
const BOTONES_TRAS_MS = 10000;

// Muletillas (los textos estan en textosComunes.js)
// Primeras frases de cada uno: se piden de antemano para que suenen al tiro con la
// voz de Azure (la primera, el saludo, apenas abre la pagina; el resto al Comenzar).
// genero = la voz: "femenina" (Ica), "masculina" (Ipo), "sophia" (Sophia)
const textoBanco = (id) => PREGUNTAS.find((p) => p.id === id)?.texto || "";
const PRECARGA = {
  ica: [
    ...[MENU_ICA.texto, TRASPASO_ICA.zona, textoBanco("lado"), TRASPASO_ICA.aDolor, FRASES_COMUNES.queMedico]
      .map((texto) => ({ texto, genero: "femenina" })),
    // lo primero que dice Ipo cuando Ica se lo pasa
    ...[textoBanco("edad"), textoBanco("sexo"), FRASES.relato, ...RELLENOS.ipo.slice(0, 2)]
      .map((texto) => ({ texto, genero: "masculina" })),
  ],
  ipo: [MENU.texto, SALUDO, textoBanco("zona"), textoBanco("lado"), textoBanco("edad"), textoBanco("sexo"),
    FRASES.relato, ...RELLENOS.ipo].map((texto) => ({ texto, genero: "masculina" })),
  sophia: [MENU_SOPHIA.texto, FRASES_SOPHIA.buscando, ...RELLENOS.sophia]
    .map((texto) => ({ texto, genero: "sophia" })),
};

const RELLENO_TRAS_MS = 700;         // esperas mas cortas no llevan muletilla
const RELLENO_LARGO_TRAS_MS = 6500;

// ---------- modo widget (burbuja en www.icarticular.cl) ----------
const ORIGEN_WIDGET = /^https:\/\/([a-z0-9-]+\.)*(icarticular\.cl|hipokratia\.health)$/;
const MODO_WIDGET = (() => {
  try {
    return window.parent !== window && new URLSearchParams(window.location.search).get("modo") === "widget";
  } catch {
    return false;
  }
})();

// ---------- modo app (dentro de la app HypokratIA, en una vista web) ----------
// ?modo=app: la app abre esta página en pantalla completa. No hay página "padre":
// los datos llegan con window.recibirPacienteApp(datos) y los avisos ("listo",
// "terminado" con la orden en base64, "cerrar") se mandan por el canal
// JavaScript MiSaludApp que pone la app. Lo demás es igual que el modo MiSalud.
const MODO_APP = (() => {
  try {
    return new URLSearchParams(window.location.search).get("modo") === "app";
  } catch {
    return false;
  }
})();

function avisarApp(tipo, extra = {}) {
  try { window.MiSaludApp?.postMessage(JSON.stringify({ fuente: "ica-asistente", tipo, ...extra })); } catch {}
}

const blobABase64 = (b) => new Promise((ok) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result || "").split(",")[1] || "");
  r.onerror = () => ok("");
  r.readAsDataURL(b);
});

// ---------- modo MiSalud (dentro del portal del paciente, o de la app) ----------
const MODO_MISALUD = MODO_APP || (() => {
  try {
    return window.parent !== window && new URLSearchParams(window.location.search).get("modo") === "misalud";
  } catch {
    return false;
  }
})();
const MOTIVO_MISALUD = (() => {
  try {
    const m = new URLSearchParams(window.location.search).get("motivo") || "";
    return ["dolor", "generales", "preop", "hora", "profundizar"].includes(m) ? m : "";
  } catch {
    return "";
  }
})();

// Quien recibe al paciente: Ica en la burbuja de la pagina principal (o con
// ?asistente=ica, o desde MiSalud para una hora); Sophia con ?asistente=sophia;
// Ipo entrando directo a la app
const PERSONAJE_INICIAL = (() => {
  try {
    const q = new URLSearchParams(window.location.search);
    if (PERSONAJES[q.get("asistente")]) return q.get("asistente");
  } catch {}
  if (MODO_MISALUD) return MOTIVO_MISALUD === "hora" ? "ica" : MOTIVO_MISALUD === "profundizar" ? "sophia" : "ipo";
  return MODO_WIDGET ? "ica" : "ipo";
})();

// Datos que manda MiSalud: solo lo esperado y con forma valida
function leerDatosMiSalud(d) {
  if (!d || typeof d !== "object") return null;
  const texto = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const edad = Number(d.edad);
  const zona = ZONAS.includes(d.zona) ? d.zona : "";
  return {
    quien: texto(d.quien, 20) || "tu asistente de MiSalud",
    nombre: texto(d.nombre, 120),
    rut: texto(d.rut, 12),
    email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(texto(d.email, 120)) ? texto(d.email, 120) : "",
    edad: Number.isInteger(edad) && edad > 0 && edad <= 110 ? edad : null,
    sexo: d.sexo === "Masculino" || d.sexo === "Femenino" ? d.sexo : "",
    zona,
    lado: zona && !zona.startsWith("Columna") && (d.lado === "Derecha" || d.lado === "Izquierda") ? d.lado : "",
    // Código cifrado que emite MiSalud (paciente con sesión): con él la orden se
    // graba en su ficha. Se pasa tal cual; lo valida la ficha.
    codigo: /^[A-Za-z0-9_=-]{40,600}$/.test(texto(d.codigo, 600)) ? texto(d.codigo, 600) : "",
    // Para profundizar con Sophia: el diagnóstico y el tratamiento de una atención
    // (sin nombre ni RUT; a Sophia solo le llegan estos dos y edad, sexo y zona)
    diagnostico: texto(d.diagnostico, 300),
    tratamiento: texto(d.tratamiento, 3000),
  };
}

// Origen de la pagina que contiene la burbuja, solo si es de confianza
function origenWidget() {
  let origen = "";
  try { origen = window.location.ancestorOrigins?.[0] || ""; } catch {}
  if (!origen) { try { origen = new URL(document.referrer).origin; } catch {} }
  return ORIGEN_WIDGET.test(origen) ? origen : null;
}

function avisarWidget(estado) {
  const origen = origenWidget();
  if (MODO_WIDGET && origen) window.parent.postMessage({ fuente: "ica-asistente", tipo: "widget", estado }, origen);
}

// Avisos a MiSalud: "listo" (esperando los datos), "terminado", "cerrar"
function avisarMiSalud(tipo, extra = {}) {
  if (MODO_APP) {
    // La orden (Blob) va a la app en base64
    if (extra.orden instanceof Blob) {
      blobABase64(extra.orden).then((b64) => avisarApp(tipo, { ...extra, orden: b64 }));
    } else {
      avisarApp(tipo, extra);
    }
    return;
  }
  const origen = origenWidget();
  if (MODO_MISALUD && origen) window.parent.postMessage({ fuente: "ica-asistente", tipo, ...extra }, origen);
}

// Pide permiso de microfono dentro del toque del usuario. Devuelve "" o el motivo.
async function pedirMicrofono() {
  if (!navigator.mediaDevices?.getUserMedia) return "";
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    return "";
  } catch (e) {
    if (e?.name === "NotAllowedError" || e?.name === "SecurityError") {
      return "El micrófono está bloqueado. Toca el candado junto a la dirección, permite el micrófono y recarga. Mientras tanto puedes responder con los botones.";
    }
    if (e?.name === "NotFoundError") return "No encontré un micrófono. Puedes responder con los botones.";
    return "No pude activar el micrófono. Puedes responder con los botones.";
  }
}

// Modo MiSalud: ¿el navegador deja sonar audio sin un toque en esta pagina?
// (con allow="autoplay" del panel y el toque que el paciente ya hizo en MiSalud,
// Chrome lo permite; Safari a veces no: entonces queda el boton Comenzar)
// 50 ms de silencio real (con muestras: el navegador lo trata como audio con sonido)
const SILENCIO_PRUEBA =
  "data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA";
async function puedeSonarSolo() {
  try {
    // Con volumen normal (es silencio): un audio mudo el navegador lo deja sonar siempre
    const a = new Audio(SILENCIO_PRUEBA);
    await a.play();
    a.pause();
    return true;
  } catch {
    return false;
  }
}

class Interrumpido extends Error {}

export default function PantallaAsistentes({ onUsarFormulario }) {
  const [fase, setFase] = useState("inicio");
  // inicio | conversacion | puntos | analizando | resultado | datos | resonancia | generando | lista | agenda | urgencia | fin | error
  const [pregunta, setPreguntaEstado] = useState(null); // { texto, tipo, respaldo }
  const [dicho, setDicho] = useState("");           // lo que dice el asistente cuando no es una pregunta
  const [entendido, setEntendido] = useState("");
  const [progreso, setProgreso] = useState(0);
  const [informe, setInforme] = useState(null);
  const [ordenUrl, setOrdenUrl] = useState("");
  const [conCorreo, setConCorreo] = useState(false);
  const [error, setError] = useState("");
  const [textoLibre, setTextoLibre] = useState("");
  const [edadEscrita, setEdadEscrita] = useState("");
  const [esperando, setEsperando] = useState(false); // esperando respuesta del paciente
  const [pensando, setPensando] = useState(false);   // Ipo (agente) eligiendo la siguiente pregunta
  const [avisoMic, setAvisoMic] = useState("");       // por que no hay microfono
  const [seleccion, setSeleccion] = useState([]);     // enfermedades marcadas en la pregunta actual
  const [marcadas, setMarcadas] = useState([]);       // resumen de lo marcado (chips)
  const [modulo, setModulo] = useState("trauma");     // trauma | generales | preop | hora
  const [agenda, setAgenda] = useState(null);         // { url } de la pagina de reservas
  const [reserva, setReserva] = useState(null);       // hora reservada { date, time, professionalName, tipo }
  const [resumen, setResumen] = useState(false);      // muestra orden/hora al preguntar "¿algo mas?"
  const [abierto, setAbierto] = useState(!MODO_WIDGET); // widget: burbuja cerrada / asistente abierta
  const [personaje, setPersonaje] = useState(PERSONAJE_INICIAL); // "ica" | "ipo" | "sophia": quien habla ahora
  const [misalud, setMisalud] = useState(null);       // datos que mando MiSalud (modo misalud)
  const [cuerpo, setCuerpo] = useState(null);       // { zona, lado }: cuerpo 3D con la zona ya dicha
  // PC (pantalla ancha): avatar y pregunta a la izquierda, cuerpo 3D grande a la derecha
  const [ancho, setAncho] = useState(() => typeof window !== "undefined" && window.innerWidth >= 1000);
  const [altoVentana, setAltoVentana] = useState(() => (typeof window !== "undefined" ? window.innerHeight : 800));
  useEffect(() => {
    const medir = () => { setAncho(window.innerWidth >= 1000); setAltoVentana(window.innerHeight); };
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, []);
  const [evidencia, setEvidencia] = useState(null);   // respuesta de Sophia { resumen, texto, papers }

  const { hablar, callar, desbloquear, usarVoz, hablando, boca } = useVoz();

  const sesionRef = useRef(0);            // cada "Comenzar" invalida la conversacion anterior
  const esperaRef = useRef(null);         // resolver de la respuesta que se espera
  const puntosRef = useRef(null);         // resolver del esquema de puntos
  const ctxRef = useRef({});
  const registroRef = useRef([]);
  const idPagoRef = useRef("");
  const avisosRef = useRef([]);   // mensajes de las alarmas "aviso" respondidas con si
  const escuchaRef = useRef(null);
  const conCorreoRef = useRef(false);
  const vozOkRef = useRef(escuchaSoportada);   // false si no hay permiso/microfono
  const botonesTimerRef = useRef(null);
  const moduloRef = useRef("trauma");
  const examenesRef = useRef({});              // { examenes, informeIA, comorbilidades, tipoCirugia }
  const ordenRef = useRef(null);               // resolver: la orden quedo lista
  const datosRef = useRef(null);               // { nombre, rut, email } que dio para la orden
  const iframeRef = useRef(null);
  const agendaRef = useRef(null);              // resolver mientras la agenda esta abierta
  const actividadRef = useRef(null);           // reinicia el recordatorio de la agenda
  const prefillRef = useRef(null);             // datos que se mandan a la agenda por postMessage
  const pendienteRef = useRef({});             // { volver, reservado } llegados mientras hablaba
  const personajeRef = useRef(PERSONAJE_INICIAL);
  const misaludRef = useRef(null);
  const comenzarRef = useRef(null);            // modo MiSalud: para partir solo al llegar los datos
  const arrancoRef = useRef(false);            // modo MiSalud: ya partio solo una vez
  const ordenUrlRef = useRef("");              // la orden lista (para devolverla a MiSalud)
  const reservaRef = useRef(null);             // la hora reservada (para devolverla a MiSalud)
  const desdeIcaRef = useRef(false);           // Ipo atiende porque Ica se lo paso
  const desdeIpoRef = useRef(false);           // Sophia atiende porque Ipo se lo paso (con su caso)
  const informeRef = useRef(null);             // el informe al dia (los flujos largos no ven el estado nuevo)
  const preguntaRef = useRef(null);            // la pregunta en pantalla, al dia (sin esperar el render)
  const adelantadaRef = useRef(null);          // boton tocado mientras el asistente hablaba
  const diciendoRef = useRef(false);           // el asistente esta diciendo algo (o cargando su voz)
  const rellenoRef = useRef(-1);               // ultima muletilla, para no repetirla

  // La pregunta en pantalla (con su referencia al dia para decir y los botones)
  const setPregunta = useCallback((p) => {
    if (typeof p !== "function") {
      preguntaRef.current = p;
      if (p) adelantadaRef.current = null;
    }
    setPreguntaEstado((prev) => {
      const nueva = typeof p === "function" ? p(prev) : p;
      preguntaRef.current = nueva;
      return nueva;
    });
  }, []);

  // El informe en pantalla y en su referencia (Sophia lo lee para armar el caso)
  const ponerInforme = useCallback((i) => {
    informeRef.current = i || null;
    setInforme(i || null);
  }, []);

  // Cambia quien habla: dibujo, nombre y voz
  const cambiarPersonaje = useCallback((p) => {
    personajeRef.current = p;
    setPersonaje(p);
    usarVoz(PERSONAJES[p].voz);
  }, [usarVoz]);

  useEffect(() => { usarVoz(PERSONAJES[PERSONAJE_INICIAL].voz); }, [usarVoz]);

  // Al abrir: despierta al backend y pide el saludo, para que suene al tiro al Comenzar
  useEffect(() => {
    despertarVoz();
    if (PERSONAJE_INICIAL === "sophia") despertarSophia();
    precargarVoces(PRECARGA[PERSONAJE_INICIAL].slice(0, 1));
  }, []);

  // ---------- escucha: cada frase completa resuelve la respuesta pendiente ----------
  const alEscuchar = useCallback((texto) => {
    const resolver = esperaRef.current;
    if (!resolver) return;
    esperaRef.current = null;
    setEsperando(false);
    escuchaRef.current?.pausar();
    resolver({ texto });
  }, []);

  const escucha = useEscucha({ onFrase: alEscuchar });
  escuchaRef.current = escucha;

  // Si el reconocimiento falla (permiso denegado, sin microfono), se sigue con botones
  useEffect(() => {
    if (!escucha.error) return;
    vozOkRef.current = false;
    setAvisoMic(escucha.error);
    setPregunta((p) => (p ? { ...p, respaldo: true } : p));
  }, [escucha.error]);

  useEffect(() => () => {
    sesionRef.current += 1;
    callar();
  }, [callar]);

  useEffect(() => () => { if (ordenUrl) URL.revokeObjectURL(ordenUrl); }, [ordenUrl]);

  // ---------- modo MiSalud: pide los datos y los recibe (solo de la pagina que nos contiene) ----------
  useEffect(() => {
    if (!MODO_MISALUD) return undefined;
    const alMensaje = (e) => {
      if (!e.desdeApp && (e.source !== window.parent || e.origin !== origenWidget())) return;
      const d = e.data;
      if (!d || d.fuente !== "misalud" || d.tipo !== "paciente") return;
      const datos = leerDatosMiSalud(d.datos);
      if (datos?.rut) identificarConsentimiento(datos);
      misaludRef.current = datos;
      setMisalud(datos);
      if (!arrancoRef.current) {
        arrancoRef.current = true;
        puedeSonarSolo().then((ok) => { if (ok) comenzarRef.current?.(); });
      }
    };
    window.addEventListener("message", alMensaje);
    // App: la app llama window.recibirPacienteApp(datos) cuando le avisamos "listo"
    if (MODO_APP) {
      window.recibirPacienteApp = (datos) =>
        alMensaje({ desdeApp: true, data: { fuente: "misalud", tipo: "paciente", datos } });
    }
    avisarMiSalud("listo");
    return () => {
      window.removeEventListener("message", alMensaje);
      if (MODO_APP) delete window.recibirPacienteApp;
    };
  }, []);

  // ---------- mensajes de la pagina de reservas (solo de su origen y de nuestro iframe) ----------
  useEffect(() => {
    const alMensaje = (e) => {
      if (e.origin !== RESERVAS_ORIGEN) return;
      if (!iframeRef.current || e.source !== iframeRef.current.contentWindow) return;
      const d = e.data;
      if (!d || d.fuente !== "ica-reservas") return;
      if (d.tipo === "listo" && prefillRef.current) {
        iframeRef.current.contentWindow.postMessage(
          { fuente: "ica-asistente", tipo: "paciente", datos: prefillRef.current }, RESERVAS_ORIGEN,
        );
      } else if (d.tipo === "actividad") {
        actividadRef.current?.();
      } else if (d.tipo === "reservado") {
        const r = leerReserva(d);
        if (!r) return;
        if (agendaRef.current) agendaRef.current({ reservado: r });
        else pendienteRef.current.reservado = r;
      }
    };
    window.addEventListener("message", alMensaje);
    return () => window.removeEventListener("message", alMensaje);
  }, []);

  // ---------- utilidades del flujo ----------
  const vigente = (sesion) => {
    if (sesion !== sesionRef.current) throw new Interrumpido();
  };

  // Dice algo. Si no es la pregunta que esta en pantalla, la pregunta anterior se
  // quita y se muestra lo que dice (asi no queda un texto viejo mientras habla).
  const decir = async (sesion, texto) => {
    vigente(sesion);
    const esPregunta = preguntaRef.current?.texto === texto;
    if (!esPregunta) {
      setPregunta(null);
      setEntendido("");
      setDicho(texto);
    }
    return decirLo(sesion, texto, esPregunta);
  };

  // Dice algo sin tocar la pantalla (preguntas y repreguntas). esPregunta: despues
  // viene una respuesta, asi que el microfono se prepara antes de que termine.
  const decirLo = async (sesion, texto, esPregunta = true) => {
    vigente(sesion);
    escuchaRef.current?.pausar();
    diciendoRef.current = true;
    const alTerminarPronto = esPregunta && vozOkRef.current
      ? () => { if (sesion === sesionRef.current) escuchaRef.current?.preparar(); }
      : null;
    try {
      await hablar(texto, { alTerminarPronto });
    } finally {
      diciendoRef.current = false;
    }
    vigente(sesion);
  };

  // Mientras se espera algo lento, una muletilla ("mm, déjame ver"); si sigue
  // demorando, otra mas larga. Al llegar la respuesta se deja terminar la muletilla.
  const mientras = async (sesion, promesa) => {
    let listo = false;
    let voz = null;
    const elegir = (lista) => {
      let i = Math.floor(Math.random() * lista.length);
      if (lista.length > 1 && i === rellenoRef.current) i = (i + 1) % lista.length;
      rellenoRef.current = i;
      return lista[i];
    };
    const decirRelleno = (lista) => {
      if (listo || sesion !== sesionRef.current) return;
      const anterior = voz || Promise.resolve();
      voz = anterior.then(() => (listo || sesion !== sesionRef.current ? null : hablar(elegir(lista))));
    };
    escuchaRef.current?.pausar();
    const t1 = setTimeout(() => decirRelleno(RELLENOS[personajeRef.current]), RELLENO_TRAS_MS);
    const t2 = setTimeout(() => decirRelleno(RELLENOS_LARGOS[personajeRef.current]), RELLENO_LARGO_TRAS_MS);
    try {
      return await promesa;
    } finally {
      listo = true;
      clearTimeout(t1);
      clearTimeout(t2);
      if (voz) await voz.catch(() => {});
    }
  };

  // Respuesta por voz o por el respaldo en pantalla (botones / texto)
  const esperarRespuesta = (sesion) =>
    new Promise((resolve) => {
      // Ya toco un boton mientras el asistente hablaba: esa es la respuesta
      if (adelantadaRef.current) {
        const r = adelantadaRef.current;
        adelantadaRef.current = null;
        resolve(r);
        return;
      }
      esperaRef.current = resolve;
      setEsperando(true);
      if (vozOkRef.current) {
        escuchaRef.current?.reanudar({ silencio: preguntaRef.current?.tipo === "abierta" ? "largo" : "corto" });
      }
      // Si no responde por voz, aparecen los botones
      clearTimeout(botonesTimerRef.current);
      botonesTimerRef.current = setTimeout(
        () => setPregunta((p) => (p ? { ...p, respaldo: true } : p)),
        vozOkRef.current ? BOTONES_TRAS_MS : 0,
      );
    }).then((r) => {
      clearTimeout(botonesTimerRef.current);
      vigente(sesion);
      return r;
    });

  // texto: lo que "dijo" (ej. el cuerpo 3D manda "Rodilla Derecha": zona y lado de una vez)
  const responderEnPantalla = (valor, texto = String(valor)) => {
    const resolver = esperaRef.current;
    if (!resolver) {
      // Todavia esta diciendo la pregunta: se corta y se toma la respuesta
      if (preguntaRef.current && diciendoRef.current) {
        adelantadaRef.current = { valor, texto };
        callar();
      }
      return;
    }
    esperaRef.current = null;
    setEsperando(false);
    escuchaRef.current?.pausar();
    resolver({ valor, texto });
  };

  const INTERPRETES = {
    zona: interpretarZona,
    lado: interpretarLado,
    edad: interpretarEdad,
    sexo: interpretarSexo,
    sino: interpretarSiNo,
    menu: interpretarMenu,
    tipoExamen: interpretarTipoExamen,
    accion: interpretarAccionFinal,
    columna: interpretarNivelColumna,
    cirugia: (t) => interpretarCirugia(t)?.valor || null,
  };

  const OPCIONES = {
    zona: ZONAS.map((z) => ({ etiqueta: z, valor: z })),
    lado: [{ etiqueta: "Derecho", valor: "Derecha" }, { etiqueta: "Izquierdo", valor: "Izquierda" }],
    sexo: [{ etiqueta: "Hombre", valor: "Masculino" }, { etiqueta: "Mujer", valor: "Femenino" }],
    sino: [{ etiqueta: "Sí", valor: true }, { etiqueta: "No", valor: false }],
    menu: (personaje === "ica" ? MENU_ICA : MENU).opciones,
    tipoExamen: TIPO_EXAMEN.opciones,
    accion: ACCION_FINAL.opciones,
    columna: [
      { etiqueta: "Cuello", valor: "Columna cervical" },
      { etiqueta: "Parte media", valor: "Columna dorsal" },
      { etiqueta: "Parte baja", valor: "Columna lumbar" },
    ],
    cirugia: CIRUGIAS.map((c) => ({ etiqueta: c.etiqueta, valor: c.valor })),
  };

  const MOSTRAR = {
    zona: (v) => v,
    lado: (v) => (v === "Derecha" ? "Lado derecho" : "Lado izquierdo"),
    edad: (v) => `${v} años`,
    sexo: (v) => (v === "Masculino" ? "Hombre" : "Mujer"),
    sino: (v) => (v ? "Sí" : "No"),
    menu: (v) => (v === "examenes" ? "Exámenes" : { ipo: "Con Ipo", ica: "Con Ica", sophia: "Con Sophia" }[v] || MENU.opciones.find((o) => o.valor === v)?.etiqueta || v),
    tipoExamen: (v) => TIPO_EXAMEN.opciones.find((o) => o.valor === v)?.etiqueta || v,
    accion: (v) => ACCION_FINAL.opciones.find((o) => o.valor === v)?.etiqueta || v,
    columna: (v) => v,
    medico: (v) => (v.medico ? v.medico.name : v.varios ? v.varios.map((m) => m.name).join(" o ") : "No sé con quién"),
    cirugia: (v) => CIRUGIAS.find((c) => c.valor === v)?.etiqueta || v,
    salida: etiquetaSalida, // lo que sigue despues de una respuesta de Sophia
  };

  // Pregunta cerrada: voz -> si no entiende repregunta -> si falla de nuevo, botones.
  // siempreBotones: los botones se ven desde el inicio (menu, enfermedades, cirugia).
  // interprete: reemplaza al interprete del tipo (ej. grupo de enfermedades).
  // opciones: botones propios (ej. la lista de medicos).
  const preguntarCerrada = async (sesion, tipo, texto, repregunta, siempreBotones = false, interprete = null, opciones = null) => {
    let intentos = 0;
    let dicho = texto;
    for (;;) {
      const respaldo = siempreBotones || !vozOkRef.current || intentos >= 2;
      setPregunta({ texto, tipo, respaldo, opciones });
      setEntendido("");
      if (dicho) await decirLo(sesion, dicho);
      const r = await esperarRespuesta(sesion);
      const valor = r.valor !== undefined ? r.valor : (interprete || INTERPRETES[tipo])(r.texto);
      if (valor !== null && valor !== undefined) {
        setEntendido(MOSTRAR[tipo](valor));
        return { valor, texto: r.texto };
      }
      intentos += 1;
      setEntendido(r.texto ? `No entendí: "${r.texto}"` : "");
      dicho = intentos === 1 ? repregunta : intentos === 2 ? FRASES_COMUNES.tocarPantalla : null;
    }
  };

  // opcional: muestra el boton "No, nada más"
  const preguntarAbierta = async (sesion, texto, opcional = false) => {
    setPregunta({ texto, tipo: "abierta", respaldo: !vozOkRef.current, opcional });
    setEntendido("");
    setTextoLibre("");
    await decirLo(sesion, texto);
    const r = await esperarRespuesta(sesion);
    setEntendido(r.texto);
    return r.texto;
  };

  // Enfermedades de un grupo: "¿Tienes A, B o C?" (Si/No) -> si es si y hay
  // varias, "¿Cuál o cuáles?" con chips para marcar. Devuelve las claves.
  const preguntarGrupo = async (sesion, grupo) => {
    // Nombrar una enfermedad ("diabetes") cuenta como si, aunque no diga "si"
    const r1 = await preguntarCerrada(
      sesion, "sino", grupo.texto, `Responde sí o no, por favor: ${grupo.texto}`, true,
      (t) => (interpretarItems(grupo.items, t).length ? true : interpretarSiNo(t)),
    );
    // Si ya dijo cuales en la misma frase ("tengo diabetes"), no se repregunta
    const dichas = r1.texto ? interpretarItems(grupo.items, r1.texto) : [];
    if (dichas.length) return dichas;
    if (!r1.valor) return [];
    if (grupo.items.length === 1) return [grupo.items[0].key];

    let intentos = 0;
    let dicho = PREGUNTAS_EXTRA.cual;
    for (;;) {
      setSeleccion([]);
      setPregunta({ texto: PREGUNTAS_EXTRA.cual, tipo: "items", items: grupo.items, respaldo: true });
      setEntendido("");
      if (dicho) await decirLo(sesion, dicho);
      const r = await esperarRespuesta(sesion);
      const claves = Array.isArray(r.valor) ? r.valor : interpretarItems(grupo.items, r.texto);
      if (claves.length) return claves;
      intentos += 1;
      setEntendido(r.texto ? `No entendí: "${r.texto}"` : "");
      dicho = intentos === 1 ? FRASES_COMUNES.marcalas : null;
    }
  };


  // ---------- puntos dolorosos ----------
  const esperarPuntos = (sesion) =>
    new Promise((resolve) => {
      puntosRef.current = resolve;
    }).then((r) => {
      vigente(sesion);
      return r;
    });

  const terminarPuntos = (resultado) => {
    const resolver = puntosRef.current;
    if (!resolver) return;
    puntosRef.current = null;
    resolver(resultado);
  };

  useEffect(() => {
    if (fase !== "puntos") return undefined;
    const volver = () => terminarPuntos(null);
    const eventos = ZONAS_MAPPER.map((z) => `${z}:volver`).concat("mapper:volver");
    eventos.forEach((e) => window.addEventListener(e, volver));
    return () => eventos.forEach((e) => window.removeEventListener(e, volver));
  }, [fase]);

  // ---------- menu inicial ----------
  const elegirModulo = (m) => {
    moduloRef.current = m;
    setModulo(m);
  };

  // Cada opcion del menu empieza limpia (se conservan la orden, la hora y los datos)
  const nuevoFlujo = () => {
    limpiarPuntosPrevios();
    ctxRef.current = {};
    registroRef.current = [];
    avisosRef.current = [];
    examenesRef.current = {};
    desdeIpoRef.current = false;
    ponerInforme(null);
    setEvidencia(null);
    setMarcadas([]);
    setSeleccion([]);
    setCuerpo(null);
    setError("");
  };

  // texto: "inicio" | "otraVez" | "volver" (cada asistente tiene su version)

  // ---------- quien atiende: traspaso entre Ica, Ipo y Sophia ----------
  const PAUSA_TRASPASO_MS = 200;

  // Cambia de asistente en la misma pantalla (dibujo, nombre y voz)
  const pasarA = async (sesion, p) => {
    cambiarPersonaje(p);
    setPregunta(null);
    setEntendido("");
    setDicho("");
    adelantadaRef.current = null;
    await new Promise((r) => setTimeout(r, PAUSA_TRASPASO_MS)); // se ve el cambio de asistente
    vigente(sesion);
  };

  // Menu de quien este atendiendo. cual: "inicio" | "otraVez" | "volver"
  const menu = (sesion, cual = "inicio") => {
    if (personajeRef.current === "ica") return f.menuIca(sesion, cual);
    if (personajeRef.current === "sophia") return f.menuSophia(sesion, cual);
    return f.menuIpo(sesion, cual);
  };

  // ---------- "¿Te ayudo en algo mas?" ----------
  const algoMas = async (sesion) => {
    setFase("conversacion");
    setProgreso(0);
    setResumen(true);
    // Si Ica se lo paso a Ipo, la que despide (o sigue ayudando) es Ica
    await f.devolverAIca(sesion, "fin");
    if (MODO_MISALUD) return devolverAMiSalud(sesion);
    const { valor } = await preguntarCerrada(sesion, "sino", FRASES_COMUNES.algoMas, FRASES_COMUNES.repreguntaAlgoMas, true);
    if (valor) return menu(sesion, "otraVez");
    return despedir(sesion);
  };

  // Se despide quien este atendiendo (en MiSalud: vuelve a su asistente)
  const despedir = async (sesion) => {
    if (MODO_MISALUD) return devolverAMiSalud(sesion);
    setPregunta(null);
    setFase("fin");
    await decir(sesion, FRASES_COMUNES.despedida);
    avisarMiSalud("terminado");
  };

  // MiSalud: se devuelve el paciente a su asistente con la orden (PDF) y la hora
  const devolverAMiSalud = async (sesion) => {
    let orden = null;
    if (ordenUrlRef.current) {
      try {
        const b = await (await fetch(ordenUrlRef.current)).blob();
        if (b.size) orden = b;
      } catch {}
    }
    vigente(sesion);
    const quien = misaludRef.current?.quien || "tu asistente";
    setPregunta(null);
    setFase("fin");
    await decir(sesion, FRASES_COMUNES.devolverMiSalud(quien, Boolean(orden)));
    avisarMiSalud("terminado", { orden, reserva: reservaRef.current });
  };

  // Desde MiSalud: datos que no se vuelven a preguntar y a quien le toca
  const empezarDesdeMiSalud = async (sesion) => {
    const m = misaludRef.current || {};
    const ctx = ctxRef.current;
    if (m.edad) ctx.edad = m.edad;
    if (m.sexo) ctx.sexo = m.sexo;
    if (m.nombre && m.rut) datosRef.current = { nombre: m.nombre, rut: m.rut, email: m.email || "", codigo: m.codigo || "" };
    if (MOTIVO_MISALUD === "hora") {
      await f.recibirDeIpo(sesion, { primeraVez: true });
      return f.flujoHora(sesion);
    }
    if (MOTIVO_MISALUD === "generales" || MOTIVO_MISALUD === "preop") {
      elegirModulo(MOTIVO_MISALUD);
      return f.recibirExamenesDeIca(sesion, MOTIVO_MISALUD);
    }
    if (MOTIVO_MISALUD === "profundizar" && m.diagnostico) {
      return f.sophiaRecibeDeMiSalud(sesion, m);
    }
    if (MOTIVO_MISALUD === "dolor") {
      elegirModulo("trauma");
      setFase("conversacion");
      if (m.zona) {
        ctx.zona = m.zona;
        if (m.lado) ctx.lado = m.lado;
        return f.recibirDolorDeIca(sesion, { quien: m.quien });
      }
      return f.conversar(sesion);
    }
    return menu(sesion);
  };

  // ---------- herramientas para los flujos de cada asistente ----------
  // api: lo que la pantalla les presta (hablar, preguntar, estados, referencias).
  // f: las funciones de todos (Ica, Ipo, Sophia y la agenda) para que se llamen entre si.
  const api = {
    vigente, decir, mientras, hablar, callar, preguntarCerrada, preguntarAbierta, preguntarGrupo, esperarPuntos,
    elegirModulo, nuevoFlujo, pasarA, menu, algoMas, despedir, getInforme: () => informeRef.current, esperarRespuesta,
    setPensando, setEvidencia, setCuerpo,
    setFase, setPregunta, setEntendido, setProgreso, setResumen, setInforme: ponerInforme, setError, setMarcadas,
    setOrdenUrl: (u) => { ordenUrlRef.current = u || ""; setOrdenUrl(u); },
    setConCorreo, setAgenda,
    setReserva: (r) => { reservaRef.current = r || null; setReserva(r); },
    setEsperando,
    sesionRef, ctxRef, registroRef, idPagoRef, avisosRef, examenesRef, ordenRef, datosRef, conCorreoRef,
    moduloRef, personajeRef, desdeIcaRef, desdeIpoRef, informeRef, agendaRef, actividadRef, esperaRef,
    prefillRef, pendienteRef, escuchaRef, vozOkRef,
  };
  const f = {};
  Object.assign(f, crearAgenda(api, f), crearFlujoIca(api, f), crearFlujoIpo(api, f), crearFlujoSophia(api, f));
  // "Pásame con Ipo / Ica / Sophia" desde el menú de cualquiera: cambia y muestra el menú del otro
  f.irConAsistente = async (sesion, quien) => {
    setPregunta(null);
    setEntendido("");
    await pasarA(sesion, quien);
    return menu(sesion);
  };

  // Consentimiento (Ley 21.719, datos de salud): antes de la primera pregunta
  const [pedirConsentimiento, setPedirConsentimiento] = useState(false);
  const consentidoRef = useRef(false);
  useEffect(() => {
    consentimientoVigente().then((c) => { if (yaAceptado(c)) consentidoRef.current = true; }).catch(() => {});
  }, []);

  const comenzar = async () => {
    // Si este equipo ya aceptó, se parte al tiro dentro del toque (si no, el teléfono no deja
    // pedir el micrófono ni activar el sonido). Si el texto cambió, se pide en la próxima vez.
    if (!consentidoRef.current && aceptadoEnEsteEquipo()) {
      consentidoRef.current = true;
      consentimientoVigente().then((c) => { if (!yaAceptado(c)) consentidoRef.current = false; }).catch(() => {});
    }
    if (!consentidoRef.current) { setPedirConsentimiento(true); return; }
    sesionRef.current += 1;
    const sesion = sesionRef.current;
    callar();
    desbloquear();
    despertarVoz();
    precargarVoces(PRECARGA[PERSONAJE_INICIAL]); // las primeras preguntas, mientras saluda
    limpiarPuntosPrevios();
    ctxRef.current = {};
    registroRef.current = [];
    avisosRef.current = [];
    esperaRef.current = null;
    adelantadaRef.current = null;
    setEsperando(false);
    setDicho("");
    puntosRef.current = null;
    ponerInforme(null);
    setEvidencia(null);
    setOrdenUrl("");
    setError("");
    setProgreso(0);
    setMarcadas([]);
    setSeleccion([]);
    examenesRef.current = {};
    ordenRef.current = null;
    datosRef.current = null;
    agendaRef.current = null;
    actividadRef.current = null;
    prefillRef.current = null;
    pendienteRef.current = {};
    setAgenda(null);
    setReserva(null);
    ordenUrlRef.current = "";
    reservaRef.current = null;
    setResumen(false);
    setConCorreo(false);
    conCorreoRef.current = false;
    elegirModulo("trauma");
    cambiarPersonaje(PERSONAJE_INICIAL);
    desdeIcaRef.current = false;
    desdeIpoRef.current = false;
    setAvisoMic("");
    vozOkRef.current = escuchaSoportada;
    if (escuchaSoportada) {
      // Permiso de microfono dentro del toque (el navegador lo exige); si no hay,
      // se avisa y se sigue con botones
      const motivo = await pedirMicrofono();
      if (sesion !== sesionRef.current) return;
      if (motivo) {
        vozOkRef.current = false;
        setAvisoMic(motivo);
      } else {
        escucha.iniciar();
        escucha.pausar();
      }
    } else {
      setAvisoMic(`Este navegador no permite hablarle a ${PERSONAJES[PERSONAJE_INICIAL].nombre}. Abre la página en Chrome para usar la voz, o responde con los botones.`);
    }
    try {
      if (MODO_MISALUD) await empezarDesdeMiSalud(sesion);
      else await menu(sesion);
    } catch (e) {
      if (!(e instanceof Interrumpido)) {
        console.error(e);
        setError("Ocurrió un problema. Intenta de nuevo.");
        setFase("error");
      }
    }
  };

  comenzarRef.current = comenzar;

  const reintentarAnalisis = async () => {
    const sesion = sesionRef.current;
    try {
      await f.analizar(sesion, informe?.marcadores);
    } catch (e) {
      if (!(e instanceof Interrumpido)) setFase("error");
    }
  };


  // ---------- render ----------
  const estadoAvatar = hablando ? "hablando" : pensando || fase === "analizando" || fase === "generando" ? "pensando"
    : esperando && escucha.escuchando ? "escuchando" : "reposo";

  // ---------- widget ----------
  useEffect(() => {
    if (!MODO_WIDGET) return;
    // La burbuja flota sobre la pagina: fondo transparente
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
  }, []);

  // El toque ocurre en esta pagina: la voz y el microfono quedan autorizados
  const abrirWidget = () => {
    setAbierto(true);
    avisarWidget("abierto");
    comenzar();
  };

  const cerrarWidget = () => {
    sesionRef.current += 1; // corta la conversacion en curso
    callar();
    escuchaRef.current?.pausar();
    esperaRef.current = null;
    agendaRef.current = null;
    actividadRef.current = null;
    adelantadaRef.current = null;
    setEsperando(false);
    setPregunta(null);
    setDicho("");
    setAgenda(null);
    setFase("inicio");
    cambiarPersonaje(PERSONAJE_INICIAL); // la burbuja vuelve a mostrar a quien recibe
    desdeIcaRef.current = false;
    setAbierto(false);
    avisarWidget("cerrado");
  };

  const soportado = vozSoportada;
  const P = PERSONAJES[personaje];
  const AvatarActual = AVATARES[personaje] || AvatarIpo;
  const verEvidencia = personaje === "sophia" && evidencia && fase === "conversacion";
  const enCurso = fase !== "inicio";
  const avatarGrande = ["inicio", "conversacion", "urgencia", "fin", "analizando"].includes(fase) && !resumen
    && !(MODO_APRENDE && fase === "inicio");   // en Aprende el inicio cabe en la pantalla, con el botón a la vista
  const verResumen = resumen && ["conversacion", "fin"].includes(fase);

  if (MODO_WIDGET && !abierto) {
    return (
      <div style={S.widgetCaja}>
        <button type="button" style={S.widgetBoton} onClick={abrirWidget} aria-label={`Abrir a ${P.nombre}, ${P.rol.toLowerCase()} de ICA`}>
          <span style={S.widgetCara}><AvatarActual estado="reposo" boca={0} /></span>
          <span style={S.widgetTexto}>¿Te ayudo?</span>
        </button>
      </div>
    );
  }

  // Qué cuerpo 3D toca mostrar ahora (si alguno)
  const cuerpoActual =
    fase === "puntos" ? "puntos"
    : pregunta?.tipo === "zona" ? "zona"
    : pregunta?.tipo === "columna" ? "columna"
    : cuerpo && pregunta ? "ver" : null;
  const ladoALado = ancho && !!cuerpoActual && fase !== "agenda" && !MODO_WIDGET;
  const nodoCuerpo = (alto) => (
    <Suspense fallback={<p style={S.estado}>Cargando cuerpo…</p>}>
      {cuerpoActual === "zona" && (
        <Cuerpo3D modo="zona" sexo={ctxRef.current.sexo} alto={alto}
          onElegir={(z, l) => { ctxRef.current.zonaConfirmada = true; responderEnPantalla(z, l ? `${z} ${l}` : z); }} />
      )}
      {cuerpoActual === "columna" && (
        <Cuerpo3D modo="columna" sexo={ctxRef.current.sexo} alto={alto}
          onColumna={(z) => { ctxRef.current.zonaConfirmada = true; responderEnPantalla(z); }} />
      )}
      {cuerpoActual === "ver" && (
        <Cuerpo3D modo="ver" sexo={ctxRef.current.sexo} zona={cuerpo.zona} lado={cuerpo.lado} alto={alto} />
      )}
      {cuerpoActual === "puntos" && (
        <Cuerpo3D modo="puntos" sexo={ctxRef.current.sexo}
          mapperId={resolveZonaKey(ctxRef.current.zona)}
          zona={ctxRef.current.zona} lado={ctxRef.current.lado || "Derecha"}
          alto={alto} onGuardar={(r) => terminarPuntos(r)} />
      )}
    </Suspense>
  );

  return (
    <div className="app" style={{ ...S.pagina, ...(fase === "agenda" || MODO_WIDGET ? S.paginaAncha : null) }}>
      {/* En Hipokratia Aprende la página ya tiene su cabecera: sin la de ICA */}
      {!MODO_APRENDE && <header style={S.cabecera}>
        <img src={logoICA} alt="ICA" style={S.logo} />
        <div style={{ flex: 1 }}>
          <p style={S.marca}>Instituto de Cirugía Articular</p>
          <p style={S.sub}>{P.nombre} · {P.rol}</p>
        </div>
        {MODO_WIDGET && (
          <button type="button" style={S.cerrar} onClick={cerrarWidget} aria-label={`Cerrar a ${P.nombre}`}>✕</button>
        )}
        {MODO_MISALUD && (
          <button type="button" style={S.cerrar}
            onClick={() => { sesionRef.current += 1; callar(); escuchaRef.current?.pausar(); avisarMiSalud("cerrar"); }}
            aria-label="Volver a MiSalud">✕</button>
        )}
      </header>}

      <div style={ladoALado ? S.dosColumnas : S.unaColumna}>
      <main style={{ ...S.main, ...(fase === "agenda" ? S.mainAgenda : null), ...(ladoALado ? S.mainIzquierda : null) }}>
        {fase !== "agenda" && (
          <div key={personaje} className="avatar-cambio" style={{ ...S.avatar, ...(avatarGrande ? {} : S.avatarChico) }}>
            <AvatarActual estado={estadoAvatar} boca={boca} />
          </div>
        )}

        {avisoMic && enCurso && <p style={S.aviso}>{avisoMic}</p>}

        {enCurso && fase === "conversacion" && modulo !== "hora" && progreso > 0 && (
          <div style={S.barra}><div style={{ ...S.barraLlena, width: `${progreso}%` }} /></div>
        )}

        {/* ---------- INICIO ---------- */}
        {fase === "inicio" && (
          <section style={S.tarjetaCentro}>
            {personaje === "ica" ? (
              <>
                <h1 style={S.titulo}>Hola, soy Ica, de recepción</h1>
                <p style={S.texto}>
                  Te ayudo a tomar hora con un médico. Si tienes un dolor o necesitas exámenes, te paso con Ipo,
                  nuestro asistente, que te orienta y te entrega la orden.
                </p>
              </>
            ) : personaje === "sophia" ? (
              <>
                <h1 style={S.titulo}>Hola, soy Sophia, investigadora</h1>
                <p style={S.texto}>
                  Pregúntame lo que quieras saber sobre una lesión, una enfermedad o un tratamiento, y te respondo
                  con la mejor evidencia científica disponible.
                </p>
              </>
            ) : (
              <>
                <h1 style={S.titulo}>Hola, soy Ipo, tu asistente virtual</h1>
                <p style={S.texto}>
                  Cuéntame qué necesitas: orientarte por un dolor, o exámenes generales o para una cirugía.
                  Te respondo por voz y te entrego la orden; si necesitas hora con el especialista, Ica te la busca.
                </p>
              </>
            )}
            {MODO_MISALUD && misalud && (
              <p style={S.texto}><strong>{misalud.quien}</strong> te pasó conmigo desde MiSalud.</p>
            )}
            <p style={S.legal}>Al comenzar, el navegador te pedirá permiso para usar el micrófono: toca "Permitir".</p>
            {!soportado && (
              <p style={S.aviso}>Tu navegador no permite voz. Igual puedes responder tocando o escribiendo.</p>
            )}
            <button type="button" style={S.btnPrimario} onClick={comenzar}>Comenzar</button>
            {!MODO_WIDGET && !MODO_MISALUD && personaje !== "sophia" && (
              <button type="button" style={S.enlace} onClick={onUsarFormulario}>Prefiero usar el formulario</button>
            )}
            <p style={S.legal}>
              {personaje === "sophia"
                ? "Información educativa. No reemplaza la evaluación con un especialista."
                : "Orientación preliminar. No reemplaza la evaluación presencial con un especialista."}
            </p>
          </section>
        )}

        {/* ---------- PUNTOS DOLOROSOS ---------- */}
        {fase === "puntos" && (
          <section style={S.tarjeta}>
            <p style={S.preguntaTexto}>Marca dónde te duele y toca guardar.</p>
            {ancho ? <p style={S.texto}>Usa el cuerpo de la derecha.</p> : nodoCuerpo(420)}
            <button type="button" style={S.enlace} onClick={() => terminarPuntos(null)}>Omitir este paso</button>
          </section>
        )}

        {fase === "analizando" && <p style={S.estado}>Revisando tu información…</p>}

        {/* ---------- URGENCIA ---------- */}
        {fase === "urgencia" && (
          <section style={{ ...S.tarjetaCentro, ...S.tarjetaAlerta }}>
            <h2 style={S.tituloAlerta}>Necesitas evaluación médica pronto</h2>
            <p style={S.texto}>{FRASES.urgencia}</p>
            <button type="button" style={S.btnSecundario} onClick={comenzar}>Volver a empezar</button>
          </section>
        )}

        {/* ---------- RESULTADO (y pregunta por la orden / la hora) ---------- */}
        {informe && (["resultado", "datos", "resonancia", "generando", "lista", "fin"].includes(fase) || verResumen) && (
          <section style={S.tarjeta}>
            {informe.diagnosticos.length > 0 && (
              <>
                <p style={S.rotulo}>Diagnóstico presuntivo</p>
                <ul style={S.lista}>{informe.diagnosticos.map((d, i) => <li key={i}>{d}</li>)}</ul>
              </>
            )}
            {informe.explicacion && (
              <>
                <p style={S.rotulo}>Fundamento</p>
                <p style={S.texto}>{informe.explicacion}</p>
              </>
            )}
            {informe.tipoCirugia && (
              <>
                <p style={S.rotulo}>Cirugía</p>
                <p style={S.texto}>{informe.tipoCirugia}</p>
              </>
            )}
            {modulo !== "trauma" && marcadas.length > 0 && (
              <>
                <p style={S.rotulo}>Antecedentes</p>
                <div style={{ ...S.chips, justifyContent: "flex-start" }}>
                  {marcadas.map((m, i) => <span key={i} style={S.chip}>{m}</span>)}
                </div>
              </>
            )}
            {informe.examenes.length > 0 && (
              <>
                <p style={S.rotulo}>{modulo === "preop" ? "Exámenes preoperatorios" : modulo === "generales" ? "Exámenes generales" : "Exámenes propuestos"}</p>
                <ul style={S.lista}>{informe.examenes.map((e, i) => <li key={i}>{e}</li>)}</ul>
              </>
            )}
            {informe.avisos?.map((m, i) => <p key={i} style={{ ...S.aviso, marginTop: 10 }}>{m}</p>)}
            <p style={S.legal}>{FRASES.cierre}</p>

            {fase === "resultado" && pregunta && (
              <>
                <p style={S.preguntaTexto}>{pregunta.texto}</p>
                {vozOkRef.current && esperando && (
                  <p style={S.escuchando}>{escucha.parcial ? <em>{escucha.parcial}</em> : "Te escucho…"}</p>
                )}
                {entendido && <p style={S.entendido}>{entendido}</p>}
                <div style={S.opciones}>
                  {(pregunta.tipo === "accion" ? ACCION_FINAL.opciones : [
                    { etiqueta: "Sí, quiero la orden", valor: true },
                    { etiqueta: "No, gracias", valor: false },
                  ]).map((o, i) => (
                    <button key={i} type="button" style={S.opcion} onClick={() => responderEnPantalla(o.valor)}>{o.etiqueta}</button>
                  ))}
                </div>
              </>
            )}
          </section>
        )}

        {/* ---------- LO QUE YA QUEDO LISTO (al preguntar "¿algo mas?" y al final) ---------- */}
        {verResumen && (reserva || ordenUrl) && (
          <section style={S.tarjeta}>
            {reserva && (
              <>
                <p style={{ ...S.rotulo, marginTop: 0 }}>Tu hora reservada</p>
                {reserva.professionalName && <p style={S.derivNombre}>{reserva.professionalName}</p>}
                <p style={S.texto}>
                  {fechaEnVoz(reserva.date).replace(/^./, (c) => c.toUpperCase())} · {reserva.time} · {reserva.tipo === "telemedicina" ? "Telemedicina" : "Presencial"}
                </p>
                <p style={S.legal}>Te llegará la confirmación por correo.</p>
              </>
            )}
            {ordenUrl && (
              <a href={ordenUrl} download={ORDEN[modulo]?.archivo || "orden_ICA.pdf"} style={{ ...S.btnSecundario, display: "inline-block", marginTop: reserva ? 12 : 0, textDecoration: "none" }}>
                Descargar orden
              </a>
            )}
          </section>
        )}

        {/* ---------- SOPHIA: respuesta completa con los estudios ---------- */}
        {verEvidencia && <TarjetaEvidencia evidencia={evidencia} />}

        {/* ---------- LO QUE DICE (cuando no es una pregunta) ---------- */}
        {fase === "conversacion" && !pregunta && dicho && (
          <section style={S.tarjeta}>
            <p style={{ ...S.preguntaTexto, margin: 0 }}>{dicho}</p>
          </section>
        )}

        {/* ---------- CONVERSACION ---------- */}
        {fase === "conversacion" && pregunta && (
          <section style={S.tarjeta}>
            <p style={S.preguntaTexto}>{pregunta.texto}</p>

            {vozOkRef.current && esperando && (
              <p style={S.escuchando}>
                {escucha.parcial ? <em>{escucha.parcial}</em> : "Te escucho…"}
              </p>
            )}
            {entendido && <p style={S.entendido}>{entendido}</p>}

            {/* Enfermedades de un grupo: marcar una o varias */}
            {pregunta.tipo === "items" && (
              <>
                <div style={S.opciones}>
                  {pregunta.items.map((it) => {
                    const activo = seleccion.includes(it.key);
                    return (
                      <button key={it.key} type="button"
                        style={{ ...S.opcion, ...(activo ? S.opcionActiva : null) }}
                        onClick={() => setSeleccion((sel) => (activo ? sel.filter((k) => k !== it.key) : [...sel, it.key]))}>
                        {activo ? "✓ " : ""}{it.etiqueta}
                      </button>
                    );
                  })}
                </div>
                <div style={S.opciones}>
                  <button type="button" style={S.btnSecundario} disabled={!seleccion.length}
                    onClick={() => responderEnPantalla(seleccion)}>Listo</button>
                </div>
              </>
            )}

            {/* Respaldo: botones para preguntas cerradas */}
            {pregunta.respaldo && (pregunta.opciones || OPCIONES[pregunta.tipo]) && (
              <div style={S.opciones}>
                {(pregunta.opciones || OPCIONES[pregunta.tipo]).map((o, i) => (
                  <button key={i} type="button" style={S.opcion} onClick={() => responderEnPantalla(o.valor)}>
                    {o.etiqueta}
                  </button>
                ))}
              </div>
            )}
            {/* Zona del dolor: se toca en el cuerpo 3D (o se dice, como siempre) */}
            {/* Cuerpo 3D (zona, espalda o zona ya dicha): en el celular va aquí; en el PC, al lado */}
            {!ancho && cuerpoActual && <div style={{ marginTop: 10 }}>{nodoCuerpo(cuerpoActual === "ver" ? 300 : 380)}</div>}
            {pregunta.respaldo && pregunta.tipo === "edad" && (
              <form
                style={S.filaEscribir}
                onSubmit={(e) => {
                  e.preventDefault();
                  const n = Number(edadEscrita);
                  if (Number.isInteger(n) && n > 0 && n <= 110) { responderEnPantalla(n); setEdadEscrita(""); }
                }}
              >
                <input style={S.input} inputMode="numeric" placeholder="Edad" value={edadEscrita}
                  onChange={(e) => setEdadEscrita(e.target.value.replace(/\D/g, "").slice(0, 3))} />
                <button type="submit" style={S.btnSecundario}>Listo</button>
              </form>
            )}

            {marcadas.length > 0 && modulo !== "trauma" && (
              <div style={S.chips}>
                {marcadas.map((m, i) => <span key={i} style={S.chip}>{m}</span>)}
              </div>
            )}

            {/* Respaldo: escribir en vez de hablar (preguntas abiertas) */}
            {pregunta.tipo === "abierta" && (
              <form
                style={S.escribir}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (textoLibre.trim()) { responderEnPantalla(textoLibre.trim()); setTextoLibre(""); }
                }}
              >
                <textarea style={S.textarea} rows={2} placeholder="O escribe tu respuesta aquí"
                  value={textoLibre} onChange={(e) => setTextoLibre(e.target.value)} />
                <button type="submit" style={S.btnSecundario} disabled={!textoLibre.trim()}>Enviar</button>
              </form>
            )}
            {pregunta.tipo === "abierta" && pregunta.opcional && (
              <div style={S.opciones}>
                <button type="button" style={S.opcion} onClick={() => responderEnPantalla("no")}>No, nada más</button>
              </div>
            )}
          </section>
        )}

        {/* ---------- AGENDA DE LA FICHA CLINICA ---------- */}
        {fase === "agenda" && agenda && (
          <section style={S.agenda}>
            {/* Barra compacta: la agenda usa casi toda la pantalla */}
            <div style={S.agendaBarra}>
              <div style={S.avatarMini}><AvatarActual estado={estadoAvatar} boca={boca} /></div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <button type="button" style={S.btnSecundario} onClick={f.volverDeAgenda}>← Volver con {P.nombre}</button>
                {vozOkRef.current && esperando && <p style={{ ...S.escuchando, margin: "4px 0 0", fontSize: 12 }}>O dime "volver".</p>}
              </div>
              {ordenUrl && (
                <a href={ordenUrl} download={ORDEN.trauma.archivo} style={S.enlace}>Descargar orden</a>
              )}
            </div>
            <iframe ref={iframeRef} src={agenda.url} title="Agenda de horas" style={S.iframe} />
          </section>
        )}

        {fase === "datos" && <FormularioDatos onEnviar={f.enviarDatos} />}

        {fase === "resonancia" && (
          <section style={S.tarjeta}>
            <FormularioResonancia initial={{}} onSave={(form) => f.guardarResonancia(form)} onCancel={() => setFase("datos")} />
          </section>
        )}

        {fase === "generando" && <p style={S.estado}>Generando tu orden…</p>}

        {fase === "lista" && ordenUrl && (
          <section style={S.tarjetaCentro}>
            <a href={ordenUrl} download={ORDEN[modulo]?.archivo || "orden_ICA.pdf"} style={S.btnPrimario}>Descargar orden</a>
            {conCorreo && <p style={S.texto}>También te la enviamos por correo.</p>}
          </section>
        )}

        {error && <p style={S.error}>{error}</p>}
        {fase === "error" && (
          <div style={S.opciones}>
            {informe === null && modulo === "trauma" && ctxRef.current.zona && (
              <button type="button" style={S.btnSecundario} onClick={reintentarAnalisis}>Reintentar</button>
            )}
            <button type="button" style={S.btnSecundario} onClick={comenzar}>Volver a empezar</button>
          </div>
        )}

        {fase === "fin" && (
          <button type="button" style={S.enlace} onClick={comenzar}>Nueva consulta</button>
        )}
      </main>
      {ladoALado && <aside style={S.columnaCuerpo}>{nodoCuerpo(Math.max(460, altoVentana - 120))}</aside>}
      </div>
      {pedirConsentimiento && (
        <Consentimiento
          onAceptar={() => { consentidoRef.current = true; setPedirConsentimiento(false); comenzar(); }}
          onCancelar={() => setPedirConsentimiento(false)}
        />
      )}
    </div>
  );
}

// ---------- respuesta de Sophia ----------
// Arriba lo que dijo (resumen); abajo, desplegable, la respuesta completa de
// EvidenciaMed (markdown simple: titulos y viñetas, sin HTML externo) y los estudios.
function TarjetaEvidencia({ evidencia }) {
  const bloques = [];
  let lista = [];
  const cerrarLista = () => {
    if (!lista.length) return;
    const items = lista;
    bloques.push(<ul key={`ul-${bloques.length}`} style={S.lista}>{items.map((it, i) => <li key={i}>{it}</li>)}</ul>);
    lista = [];
  };
  String(evidencia.texto || "").split("\n").forEach((linea) => {
    const limpia = linea.replace(/\*\*/g, "").trim();
    if (!limpia) cerrarLista();
    else if (/^#{1,6}\s/.test(limpia)) {
      cerrarLista();
      bloques.push(<p key={`h-${bloques.length}`} style={S.rotulo}>{limpia.replace(/^#{1,6}\s*/, "")}</p>);
    } else if (/^[-•*]\s/.test(limpia)) lista.push(limpia.replace(/^[-•*]\s*/, ""));
    else {
      cerrarLista();
      bloques.push(<p key={`p-${bloques.length}`} style={S.texto}>{limpia}</p>);
    }
  });
  cerrarLista();
  const papers = Array.isArray(evidencia.papers) ? evidencia.papers : [];
  const conDetalle = bloques.length > 0 || papers.length > 0;

  return (
    <section style={S.tarjeta}>
      {evidencia.resumen && (
        <>
          <p style={{ ...S.rotulo, marginTop: 0 }}>Lo que encontré</p>
          <p style={S.texto}>{evidencia.resumen}</p>
        </>
      )}
      {conDetalle && (
        <details style={{ marginTop: 10 }}>
          <summary style={S.resumenEvidencia}>Ver la respuesta completa y los estudios</summary>
          {bloques}
          {papers.length > 0 && (
            <>
              <p style={S.rotulo}>Estudios revisados</p>
              <ul style={S.lista}>
                {papers.map((p, i) => {
                  const titulo = String(p?.titulo || p?.title || "Estudio sin título");
                  const doi = typeof p?.doi === "string" && /^10\.\S+$/.test(p.doi.trim()) ? p.doi.trim() : "";
                  return (
                    <li key={doi || i} style={{ marginBottom: 6 }}>
                      {doi ? <a href={`https://doi.org/${doi}`} target="_blank" rel="noopener noreferrer" style={S.enlaceTexto}>{titulo}</a> : titulo}
                      {p?.nivel_evidencia_oxford ? ` — Nivel de evidencia ${p.nivel_evidencia_oxford}` : ""}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </details>
      )}
      <p style={S.legal}>Información educativa. No reemplaza la evaluación con un especialista.</p>
    </section>
  );
}

// ---------- formulario final (nombre, RUT, correo) ----------
function FormularioDatos({ onEnviar }) {
  const [datos, setDatos] = useState({ nombre: "", rut: "", email: "" });
  const [errores, setErrores] = useState({});
  const [enviando, setEnviando] = useState(false);

  const cambiar = (campo, valor) => {
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrores((e) => ({ ...e, [campo]: "" }));
  };

  const enviar = async (e) => {
    e.preventDefault();
    const err = {};
    if (datos.nombre.trim().length < 3) err.nombre = "Ingresa tu nombre completo";
    const errRut = validarRut(datos.rut);
    if (errRut) err.rut = errRut;
    if (datos.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(datos.email.trim())) err.email = "Correo inválido";
    setErrores(err);
    if (Object.keys(err).length) return;
    setEnviando(true);
    await onEnviar({ nombre: datos.nombre.trim(), rut: formatearRut(datos.rut), email: datos.email.trim() });
    setEnviando(false);
  };

  return (
    <form style={S.tarjeta} onSubmit={enviar} noValidate>
      <p style={S.preguntaTexto}>Datos para tu orden</p>
      <label style={S.campo}>
        <span>Nombre completo</span>
        <input style={S.input} value={datos.nombre} onChange={(e) => cambiar("nombre", e.target.value)} autoComplete="name" />
        {errores.nombre && <small style={S.errorCampo}>{errores.nombre}</small>}
      </label>
      <label style={S.campo}>
        <span>RUT</span>
        <input style={S.input} value={datos.rut} placeholder="12.345.678-9"
          onChange={(e) => cambiar("rut", e.target.value)}
          onBlur={() => datos.rut && cambiar("rut", formatearRut(datos.rut))} />
        {errores.rut && <small style={S.errorCampo}>{errores.rut}</small>}
      </label>
      <label style={S.campo}>
        <span>Correo (para recibir la orden)</span>
        <input style={S.input} type="email" value={datos.email} placeholder="Opcional"
          onChange={(e) => cambiar("email", e.target.value)} autoComplete="email" />
        {errores.email && <small style={S.errorCampo}>{errores.email}</small>}
      </label>
      <button type="submit" style={S.btnPrimario} disabled={enviando}>{enviando ? "Guardando…" : "Continuar"}</button>
    </form>
  );
}

// ---------- estilos (paleta de ICA) ----------
const PRIMARIO = "#1E3A5F";
const ACENTO = "#3F7FBF";
const S = {
  pagina: { minHeight: "100svh", background: "#F4F7FB", color: "#111827", fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif" },
  cabecera: { display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", background: "#0E1115", color: "#fff" },
  logo: { width: 40, height: 40, objectFit: "cover", borderRadius: 8 },
  marca: { margin: 0, fontWeight: 700, fontSize: 15 },
  sub: { margin: 0, fontSize: 12, color: "#9CA3AF" },
  // agenda y widget: sin los margenes de .app (en el celular la agenda quedaba angosta)
  paginaAncha: { padding: 0, maxWidth: "none" },
  mainAgenda: { maxWidth: 980, width: "100%", boxSizing: "border-box", padding: "10px 8px 12px" },
  cerrar: { font: "inherit", fontSize: 20, lineHeight: 1, color: "#fff", background: "transparent", border: "1px solid #4B5563", borderRadius: 10, padding: "8px 12px", cursor: "pointer" },
  widgetCaja: { position: "fixed", inset: 0, display: "flex", alignItems: "center", justifyContent: "flex-end", padding: 6, boxSizing: "border-box", background: "transparent" },
  widgetBoton: { display: "flex", alignItems: "center", gap: 8, font: "inherit", fontSize: 15, fontWeight: 700, color: "#fff", background: PRIMARIO, border: "none", borderRadius: 999, padding: "6px 16px 6px 6px", cursor: "pointer", boxShadow: "0 6px 18px rgba(15,23,42,0.30)" },
  widgetCara: { width: 52, aspectRatio: "400 / 460", display: "block", background: "#fff", borderRadius: 999, overflow: "hidden" },
  widgetTexto: { whiteSpace: "nowrap" },
  agenda: { width: "100%", display: "flex", flexDirection: "column", gap: 8 },
  agendaBarra: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" },
  avatarMini: { width: 52, aspectRatio: "400 / 460", flexShrink: 0 },
  iframe: { width: "100%", height: "calc(100svh - 170px)", minHeight: 480, border: "1px solid #D1D8E5", borderRadius: 16, background: "#fff" },
  unaColumna: { display: "contents" },
  dosColumnas: { display: "grid", gridTemplateColumns: "minmax(380px, 520px) minmax(0, 1fr)", gap: 24, maxWidth: 1400, margin: "0 auto", padding: "0 24px", alignItems: "start" },
  mainIzquierda: { margin: 0, maxWidth: "none", width: "100%" },
  columnaCuerpo: { position: "sticky", top: 12, paddingTop: 16, minWidth: 0 },
  main: { maxWidth: 560, margin: "0 auto", padding: "16px 16px 40px", display: "flex", flexDirection: "column", alignItems: "center", gap: 14 },
  avatar: { width: "min(62vw, 260px)", aspectRatio: "400 / 460", transition: "width 0.3s ease" },
  avatarChico: { width: "min(34vw, 140px)" },
  barra: { width: "100%", height: 6, background: "#D1D8E5", borderRadius: 4, overflow: "hidden" },
  barraLlena: { height: "100%", background: ACENTO, transition: "width 0.4s ease" },
  tarjeta: { width: "100%", boxSizing: "border-box", background: "#fff", border: "1px solid #D1D8E5", borderRadius: 16, padding: 18, boxShadow: "0 2px 8px rgba(15,23,42,0.06)" },
  tarjetaCentro: { width: "100%", boxSizing: "border-box", background: "#fff", border: "1px solid #D1D8E5", borderRadius: 16, padding: 20, textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 10 },
  tarjetaAlerta: { borderColor: "#E5A3A3", background: "#FFF7F7" },
  titulo: { margin: 0, fontSize: 21, color: PRIMARIO },
  tituloAlerta: { margin: 0, fontSize: 19, color: "#9B2C2C" },
  texto: { margin: "4px 0", fontSize: 15, lineHeight: 1.5, color: "#374151" },
  preguntaTexto: { margin: "0 0 10px", fontSize: 18, fontWeight: 600, lineHeight: 1.35, color: PRIMARIO },
  escuchando: { margin: "6px 0", fontSize: 14, color: ACENTO },
  entendido: { margin: "6px 0", fontSize: 15, fontWeight: 600, color: "#065F46", background: "#ECFDF5", borderRadius: 8, padding: "6px 10px" },
  rotulo: { margin: "12px 0 4px", fontSize: 12, fontWeight: 700, letterSpacing: 0.5, textTransform: "uppercase", color: "#6B7280" },
  lista: { margin: "0 0 4px", paddingLeft: 20, lineHeight: 1.5 },
  opciones: { display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10, justifyContent: "center" },
  opcion: { font: "inherit", fontSize: 15, padding: "10px 16px", borderRadius: 999, border: `1px solid ${ACENTO}`, background: "#fff", color: PRIMARIO, cursor: "pointer" },
  opcionActiva: { background: ACENTO, color: "#fff" },
  chips: { display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10, justifyContent: "center" },
  chip: { fontSize: 13, padding: "4px 10px", borderRadius: 999, background: "#E8F0FA", color: PRIMARIO },
  derivNombre: { margin: "2px 0", fontSize: 17, fontWeight: 700, color: PRIMARIO },
  escribir: { display: "flex", gap: 8, marginTop: 12, alignItems: "flex-end" },
  filaEscribir: { display: "flex", gap: 8, marginTop: 10 },
  textarea: { flex: 1, font: "inherit", fontSize: 15, padding: 10, borderRadius: 10, border: "1px solid #D1D8E5", resize: "vertical" },
  input: { font: "inherit", fontSize: 16, padding: "10px 12px", borderRadius: 10, border: "1px solid #D1D8E5", width: "100%", boxSizing: "border-box" },
  campo: { display: "flex", flexDirection: "column", gap: 4, fontSize: 13, fontWeight: 600, color: "#374151", marginBottom: 12 },
  errorCampo: { color: "#B42318", fontWeight: 500 },
  btnPrimario: { font: "inherit", fontSize: 17, fontWeight: 700, color: "#fff", background: PRIMARIO, border: "none", borderRadius: 12, padding: "14px 28px", cursor: "pointer", textDecoration: "none", display: "inline-block", width: "100%", boxSizing: "border-box", textAlign: "center" },
  btnSecundario: { font: "inherit", fontSize: 15, fontWeight: 600, color: PRIMARIO, background: "#fff", border: `1px solid ${PRIMARIO}`, borderRadius: 10, padding: "10px 18px", cursor: "pointer" },
  enlace: { font: "inherit", fontSize: 14, color: ACENTO, background: "none", border: "none", textDecoration: "underline", cursor: "pointer", padding: 6 },
  enlaceTexto: { color: ACENTO },
  resumenEvidencia: { cursor: "pointer", fontSize: 15, fontWeight: 600, color: PRIMARIO },
  estado: { fontSize: 15, color: "#6B7280", margin: 0 },
  aviso: { margin: 0, fontSize: 14, color: "#92400E", background: "#FFFBEB", borderRadius: 8, padding: "8px 10px" },
  legal: { margin: "8px 0 0", fontSize: 12, color: "#6B7280" },
  error: { color: "#B42318", fontSize: 14, textAlign: "center", margin: 0 },
};
