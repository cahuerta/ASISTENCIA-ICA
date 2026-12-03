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
