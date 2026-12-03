/**
 * firma.js — Pad de firma con el dedo (o mouse) sobre un canvas.
 * Exporta PNG con fondo blanco, máximo 600 px de ancho (~20 KB).
 */
export function crearPadFirma(canvas, alPrimerTrazo) {
  const ctx = canvas.getContext('2d');
  let dibujando = false;
  let vacio = true;
  let ultimo = null;

  function ajustar() {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ctx.fillStyle = '#1E3A8A';
  }

  function punto(e) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    dibujando = true;
    ultimo = punto(e);
    ctx.beginPath();
    ctx.arc(ultimo.x, ultimo.y, 1.2, 0, Math.PI * 2);
    ctx.fill();
    if (vacio) {
      vacio = false;
      alPrimerTrazo?.();
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dibujando) return;
    const p = punto(e);
    ctx.beginPath();
    ctx.moveTo(ultimo.x, ultimo.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ultimo = p;
  });
  ['pointerup', 'pointercancel'].forEach((t) => canvas.addEventListener(t, () => { dibujando = false; }));

  ajustar();

  return {
    estaVacio: () => vacio,
    limpiar() {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
      vacio = true;
    },
    aPng() {
      const ancho = Math.min(600, canvas.width);
      const alto = Math.round(canvas.height * (ancho / canvas.width));
      const salida = document.createElement('canvas');
      salida.width = ancho;
      salida.height = alto;
      const c = salida.getContext('2d');
      c.fillStyle = '#FFFFFF';
      c.fillRect(0, 0, ancho, alto);
      c.drawImage(canvas, 0, 0, ancho, alto);
      return salida.toDataURL('image/png');
    }
  };
}
