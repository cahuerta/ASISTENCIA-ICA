// Demo del cuerpo 3D (sin datos de nadie): una zona con puntos de dolor de ejemplo que se
// marcan solos, para mostrar en los videos de conoce.icarticular.cl cómo Ipo ve el dolor.
import { useEffect, useState } from "react";
import Cuerpo3D from "./Cuerpo3D.jsx";

const EJEMPLOS = {
  rodilla: ["interlinea_medial", "rotula", "pes_anserina"],
  cadera: ["trocanter_mayor", "bursa_trocanterica", "piriforme"],
};

export default function DemoCuerpo3D() {
  const q = new URLSearchParams(window.location.search);
  const zona = EJEMPLOS[q.get("zona")] ? q.get("zona") : "rodilla";
  const lado = q.get("lado") || "derecha";
  const [alto, setAlto] = useState(window.innerHeight);
  useEffect(() => {
    document.body.style.margin = "0";
    document.body.style.background = "transparent";
    const r = () => setAlto(window.innerHeight);
    window.addEventListener("resize", r);
    return () => window.removeEventListener("resize", r);
  }, []);
  return (
    <div style={{ height: "100vh", overflow: "hidden" }}>
      <Cuerpo3D modo="puntos" mapperId={zona} lado={lado} alto={alto} demo={EJEMPLOS[zona]} />
    </div>
  );
}
