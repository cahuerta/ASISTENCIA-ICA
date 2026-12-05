// Marca del sitio donde se abre el asistente.
// ?marca=aprende: Sophia sola dentro de Hipokratia Aprende (aprende.hipokratia.health):
// sin la cabecera ni el logo ICA, y sin pasar a Ipo ni a Ica.
export const MODO_APRENDE = (() => {
  try {
    return new URLSearchParams(window.location.search).get("marca") === "aprende";
  } catch {
    return false;
  }
})();

// Por dónde entró la persona (se guarda con su consentimiento, para saber qué canal se usa)
export const CANAL = (() => {
  try {
    const q = new URLSearchParams(window.location.search);
    if (q.get("modo") === "app") return "app";
    if (q.get("modo") === "misalud" && window.parent !== window) return "misalud";
    if (q.get("marca") === "aprende") return "aprende";
  } catch { /* sin URL */ }
  return "web";
})();
