/**
 * Utilidades de interfaz: formatos (CLP, RUT, fechas), escape HTML, toasts,
 * modales, confirmaciones y ayudas para formularios.
 */

export const TIPOS_DOC = [
  { codigo: 'FAC', nombre: 'Factura' },
  { codigo: 'BOL', nombre: 'Boleta' },
  { codigo: 'PEAJE', nombre: 'Peaje' },
  { codigo: 'VOU', nombre: 'Voucher' },
  { codigo: 'S/R', nombre: 'Sin respaldo' }
];

export const TIPOS_CUENTA = [
  { codigo: 'CTE', nombre: 'Cuenta corriente' },
  { codigo: 'VISTA', nombre: 'Cuenta vista' },
  { codigo: 'CUENTA RUT', nombre: 'CuentaRUT' },
  { codigo: 'AHORRO', nombre: 'Cuenta de ahorro' }
];

export const BANCOS = [
  'BANCO DE CHILE', 'BANCOESTADO', 'BANCO SANTANDER', 'BCI', 'BANCO SCOTIABANK', 'BANCO ITAÚ',
  'BANCO BICE', 'BANCO SECURITY', 'BANCO FALABELLA', 'BANCO RIPLEY', 'BANCO CONSORCIO',
  'BANCO INTERNACIONAL', 'COOPEUCH', 'TENPO', 'MERCADO PAGO', 'MACH'
];

/* ---------- Texto y números ---------- */

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** 59310 → "$ 59.310"; -1000 → "−$ 1.000" */
export function clp(n) {
  const v = Math.round(Number(n) || 0);
  return (v < 0 ? '−' : '') + '$ ' + Math.abs(v).toLocaleString('es-CL');
}

export function soloDigitos(s) {
  return String(s ?? '').replace(/\D/g, '');
}

/** "59310" → "59.310" (para mostrar en el campo mientras se escribe). */
export function formatoMiles(s) {
  const d = soloDigitos(s).replace(/^0+(?=\d)/, '').slice(0, 10);
  return d ? Number(d).toLocaleString('es-CL') : '';
}

export function iniciales(nombre) {
  return String(nombre || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
}

/* ---------- RUT ---------- */

export function normalizarRut(rut) {
  const s = String(rut ?? '').toUpperCase().replace(/[^0-9K]/g, '');
  if (s.length < 2) return '';
  return s.slice(0, -1).replace(/^0+/, '') + '-' + s.slice(-1);
}

function dvRut(cuerpo) {
  let suma = 0, mul = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * mul;
    mul = mul === 7 ? 2 : mul + 1;
  }
  const r = 11 - (suma % 11);
  return r === 11 ? '0' : r === 10 ? 'K' : String(r);
}

export function validarRut(rut) {
  const m = /^(\d{1,9})-([\dK])$/.exec(normalizarRut(rut));
  return !!m && dvRut(m[1]) === m[2];
}

/** "123456785" → "12.345.678-5" */
export function formatoRut(rut) {
  const n = normalizarRut(rut);
  if (!n) return String(rut ?? '');
  const [cuerpo, dv] = n.split('-');
  return cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '-' + dv;
}

/* ---------- Fechas ---------- */

/** Fecha local del dispositivo en formato yyyy-mm-dd. */
export function hoyIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "2026-11-18" → "18-11-2026" */
export function fecha(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

/** ISO con hora → "18-11-2026 14:05" en hora local. */
export function fechaHora(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* ---------- Estados ---------- */

export function chipEstado(estado) {
  const clase = String(estado || '').toLowerCase();
  return `<span class="chip chip-${esc(clase)}">${esc(estado)}</span>`;
}

/* ---------- Toasts ---------- */

export function toast(mensaje, tipo = 'ok', ms = 3200) {
  const cont = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast toast-${tipo}`;
  el.setAttribute('role', tipo === 'error' ? 'alert' : 'status');
  el.textContent = mensaje;
  cont.appendChild(el);
  setTimeout(() => {
    el.classList.add('saliendo');
    setTimeout(() => el.remove(), 200);
  }, tipo === 'error' ? Math.max(ms, 5000) : ms);
}

/* ---------- Modales ---------- */

/**
 * Abre un modal (hoja inferior en celular, diálogo centrado en pantallas grandes).
 * opciones: { titulo, cuerpo (html), pie (html), cerrarConFondo = true, alCerrar }
 */
export function abrirModal({ titulo, cuerpo, pie = '', cerrarConFondo = true, alCerrar = null }) {
  const capa = document.createElement('div');
  capa.className = 'modal-capa';
  capa.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-titulo" tabindex="-1">
      <header class="modal-cab">
        <h2 id="modal-titulo">${esc(titulo)}</h2>
        <button type="button" class="btn-icono" data-cerrar aria-label="Cerrar">${icono('cerrar')}</button>
      </header>
      <div class="modal-cuerpo">${cuerpo}</div>
      ${pie ? `<footer class="modal-pie">${pie}</footer>` : ''}
    </div>`;
  const anterior = document.activeElement;
  document.body.appendChild(capa);
  document.body.classList.add('con-modal');

  let cerrado = false;
  function cerrar() {
    if (cerrado) return;
    cerrado = true;
    document.removeEventListener('keydown', alTeclear);
    capa.classList.add('saliendo');
    setTimeout(() => {
      capa.remove();
      if (!document.querySelector('.modal-capa')) document.body.classList.remove('con-modal');
    }, 180);
    anterior?.focus?.({ preventScroll: true });
    alCerrar?.();
  }
  function alTeclear(e) {
    // Con modales apilados, Escape cierra solo el de más arriba.
    const capas = document.querySelectorAll('.modal-capa:not(.saliendo)');
    if (e.key === 'Escape' && capas[capas.length - 1] === capa) cerrar();
  }
  capa.addEventListener('click', (e) => {
    if ((e.target === capa && cerrarConFondo) || e.target.closest('[data-cerrar]')) cerrar();
  });
  document.addEventListener('keydown', alTeclear);
  const el = capa.querySelector('.modal');
  requestAnimationFrame(() => el.focus({ preventScroll: true }));
  return { el, cerrar };
}

/** Confirmación simple. Devuelve Promise<boolean>. */
export function confirmar(mensaje, { titulo = 'Confirmar', aceptar = 'Aceptar', peligro = false } = {}) {
  return new Promise((resolver) => {
    let respuesta = false;
    const m = abrirModal({
      titulo,
      cuerpo: `<p class="texto-confirmar">${esc(mensaje)}</p>`,
      pie: `<button type="button" class="btn btn-secundario" data-cerrar>Cancelar</button>
            <button type="button" class="btn ${peligro ? 'btn-peligro' : 'btn-primario'}" data-aceptar>${esc(aceptar)}</button>`,
      alCerrar: () => resolver(respuesta)
    });
    m.el.querySelector('[data-aceptar]').addEventListener('click', () => {
      respuesta = true;
      m.cerrar();
    });
  });
}

/* ---------- Formularios ---------- */

/** Pone un botón en estado "cargando" (deshabilitado con spinner). */
export function cargando(btn, activo) {
  if (!btn) return;
  btn.disabled = activo;
  btn.classList.toggle('btn-cargando', activo);
  btn.setAttribute('aria-busy', activo ? 'true' : 'false');
}

/** Muestra el error de un campo (por name) y el mensaje general del formulario. */
export function mostrarError(form, mensaje, campo) {
  limpiarErrores(form);
  const caja = form.querySelector('.error-form');
  if (caja) {
    caja.textContent = mensaje;
    caja.hidden = false;
  }
  const input = campo && form.querySelector(`[name="${campo}"]`);
  if (input) {
    input.setAttribute('aria-invalid', 'true');
    input.closest('.campo')?.classList.add('campo-error');
    input.focus({ preventScroll: false });
  } else {
    caja?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

export function limpiarErrores(form) {
  form.querySelectorAll('[aria-invalid]').forEach((i) => i.removeAttribute('aria-invalid'));
  form.querySelectorAll('.campo-error').forEach((c) => c.classList.remove('campo-error'));
  const caja = form.querySelector('.error-form');
  if (caja) caja.hidden = true;
}

/** Formatea un campo de monto con separador de miles mientras se escribe. */
export function conectarMonto(input) {
  input.addEventListener('input', () => {
    input.value = formatoMiles(input.value);
  });
}

/** Formatea un campo RUT al salir del campo. */
export function conectarRut(input) {
  input.addEventListener('blur', () => {
    if (validarRut(input.value)) input.value = formatoRut(input.value);
  });
}

/* ---------- Íconos (SVG en línea, sin dependencias) ---------- */

const ICONOS = {
  cerrar: '<path d="M6 6l12 12M18 6L6 18"/>',
  mas: '<path d="M12 5v14M5 12h14"/>',
  atras: '<path d="M15 18l-6-6 6-6"/>',
  casa: '<path d="M3.5 11L12 4l8.5 7"/><path d="M5.5 9.5V20h4.5v-5.5h4V20h4.5V9.5"/>',
  derecha: '<path d="M9 18l6-6-6-6"/>',
  enviar: '<path d="M4 12l16-8-6 16-2-7-8-1z"/>',
  usuario: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  usuarios: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1.2-3.5 3.7-5.2 6.5-5.2s5.3 1.7 6.5 5.2"/><path d="M15.5 4.8a3.5 3.5 0 010 6.4M17.5 14.9c1.8.6 3.2 2.2 4 5.1"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  alerta: '<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v4M12 17.5v.5"/>',
  documento: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
  dinero: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
  candado: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  borrar: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  camara: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  clip: '<path d="M20 11.5l-8.2 8.2a5 5 0 01-7.1-7.1l8.5-8.5a3.3 3.3 0 014.7 4.7l-8.4 8.4a1.7 1.7 0 01-2.4-2.4l7.6-7.6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.5"/>',
  ojo: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  descarga: '<path d="M12 4v11M7 10.5l5 5 5-5"/><path d="M5 20h14"/>',
  buscar: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  timbre: '<path d="M4 5v14M7 5v14M10 5v14M14 5v14M16 5v14M20 5v14"/>',
  chispa: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 17l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/>',
  salir: '<path d="M14 4h4a2 2 0 012 2v12a2 2 0 01-2 2h-4"/><path d="M10 16l-4-4 4-4M6 12h10"/>',
  arriba: '<path d="M6 15l6-6 6 6"/>'
};

/** Pantalla de escritorio: la navegación va en la barra lateral izquierda (en el celular, barras superior e inferior). */
export const MEDIA_ESCRITORIO = window.matchMedia('(min-width: 960px)');
export function esEscritorio() {
  return MEDIA_ESCRITORIO.matches;
}

export function icono(nombre, clase = '') {
  return `<svg class="icono ${clase}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONOS[nombre] || ''}</svg>`;
}
