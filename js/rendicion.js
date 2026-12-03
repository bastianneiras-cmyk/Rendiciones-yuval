/**
 * rendicion.js — Vistas del trabajador: lista de rendiciones, detalle,
 * documentos (líneas), abonos y envío con firma.
 */
import { api } from './api.js';
import { estado, tieneRol } from './estado.js';
import {
  esc, clp, fecha, fechaHora, hoyIso, chipEstado, toast, abrirModal, confirmar, cargando,
  mostrarError, limpiarErrores, conectarMonto, conectarRut, validarRut, formatoRut, normalizarRut,
  soloDigitos, formatoMiles, icono, TIPOS_DOC, esEscritorio
} from './utils.js';
import { crearPadFirma } from './firma.js';
import { elegirArchivo, prepararArchivo, leerTimbre, interpretarTed } from './captura.js';

/** Estados de una rendición, en orden. Rechazada vuelve al trabajador para corregir y reenviar. */
export const ESTADOS_REND = ['Borrador', 'Enviada', 'Aprobada', 'Pagada', 'Rechazada'];
const EDITABLES = ['Borrador', 'Rechazada'];
const MONTO_MAXIMO = 5000000; // referencial; el servidor aplica el valor de CONFIG
const RUT_EMPRESA = '77282915-9';
/** Alertas de posible duplicado (Fase 3), según su tipo. */
const TITULO_ALERTA = {
  n_operacion: 'mismo N° de operación que otro voucher',
  mismo_gasto: 'posible gasto ya rendido',
  foto_repetida: 'la misma foto ya respalda otro documento',
  foto_parecida: 'foto muy parecida a la de otro documento',
  receptor: 'factura a nombre de otro RUT'
};
/** Campos del formulario que pueden venir del timbre o de la IA. */
const CAMPOS_LECTURA = ['tipo', 'fecha_doc', 'monto', 'folio', 'rut_emisor', 'proveedor', 'descripcion', 'n_operacion'];

/* ============================================================
 * Listas de rendiciones (Mis rendiciones y Revisar)
 * ============================================================ */

/** Último conteo por estado de cada lista, para mostrar números en el submenú de la barra inferior. */
const conteos = {};
export function conteosPorEstado(clave) {
  return conteos[clave] || null;
}

/** Pide la lista al servidor solo para contar por estado (submenú abierto antes de visitar la lista). */
export async function cargarConteos(clave) {
  const lista = await api(clave === 'todas' ? 'rend.listarTodas' : 'rend.listarMias');
  return (conteos[clave] = contarPorEstado(lista));
}

function contarPorEstado(lista) {
  const cuenta = { Todas: lista.length };
  lista.forEach((r) => { cuenta[r.estado] = (cuenta[r.estado] || 0) + 1; });
  return cuenta;
}

/** Nombre en plural de cada estado, para menús y títulos. */
const PLURAL_ESTADO = { Borrador: 'Borradores', Enviada: 'Enviadas', Aprobada: 'Aprobadas', Pagada: 'Pagadas', Rechazada: 'Rechazadas' };
/** Estados que despliega el panel "Mis rendiciones" (más "Todas" al final). */
const ESTADOS_PANEL = ['Borrador', 'Enviada', 'Aprobada', 'Pagada', 'Rechazada'];
/** El panel parte cerrado; si el usuario lo abre, sigue abierto al volver durante la sesión. */
let panelMiasAbierto = false;

/**
 * Mis rendiciones. Sin estado en la ruta muestra el panel con los estados;
 * con estado ('Enviada', …, o 'Todas') muestra la lista filtrada.
 */
export function vistaListaRendiciones(raiz, ctx, estadoRuta = '') {
  const filtro = decodeURIComponent(estadoRuta || '');
  if (!filtro) {
    // En escritorio los estados están en la barra lateral: el inicio muestra todas las rendiciones
    if (!esEscritorio()) return vistaPanelMias(raiz, ctx);
    return vistaListado(raiz, ctx, {
      clave: 'mias',
      titulo: 'Mis rendiciones',
      accion: 'rend.listarMias',
      base: '#/rendiciones',
      filtro: '',
      conTrabajador: false,
      sinFiltros: true,
      nueva: true
    });
  }
  return vistaListado(raiz, ctx, {
    clave: 'mias',
    titulo: filtro === 'Todas' ? 'Todas mis rendiciones' : PLURAL_ESTADO[filtro] || 'Mis rendiciones',
    accion: 'rend.listarMias',
    base: '#/rendiciones',
    filtro: filtro === 'Todas' ? '' : filtro,
    conTrabajador: false,
    sinFiltros: true,
    volver: { href: '#/rendiciones', texto: 'Mis rendiciones' }
  });
}

/**
 * Panel central: botón desplegable "Mis rendiciones"; al tocarlo muestra sus estados
 * (Borradores … Rechazadas y Todas) con la cantidad de cada uno.
 */
async function vistaPanelMias(raiz, ctx) {
  const fila = (estado, texto, clase) => `
    <li>
      <a class="panel-estado" href="#/rendiciones/${estado}">
        <span class="punto-estado ${clase}" aria-hidden="true"></span>
        <span class="panel-estado-texto">${texto}</span>
        <span class="panel-n panel-n-cargando" data-n="${estado}"></span>
        ${icono('derecha', 'panel-flecha')}
      </a>
    </li>`;
  raiz.innerHTML = `
    <section class="panel-mias tarjeta ${panelMiasAbierto ? 'abierto' : ''}">
      <h1 class="panel-titulo">
        <button type="button" class="panel-cab" aria-expanded="${panelMiasAbierto}" aria-controls="estados-mias">
          <span class="panel-cab-icono">${icono('documento')}</span>
          <span class="panel-cab-texto">Mis rendiciones</span>
          <span class="panel-n panel-n-cargando" data-n="Todas" aria-hidden="true"></span>
          ${icono('derecha', 'panel-chevron')}
        </button>
      </h1>
      <div class="panel-cuerpo" id="estados-mias">
        <div class="panel-cuerpo-interior">
          <ul class="panel-estados">
            ${ESTADOS_PANEL.map((e) => fila(e, PLURAL_ESTADO[e], 'punto-' + e.toLowerCase())).join('')}
            ${fila('Todas', 'Todas', 'punto-todas')}
          </ul>
        </div>
      </div>
    </section>
    <div id="vacio-mias"></div>`;

  const panel = raiz.querySelector('.panel-mias');
  const cuerpo = raiz.querySelector('.panel-cuerpo');
  const cab = raiz.querySelector('.panel-cab');
  // Cerrado, los enlaces no deben recibir foco con el teclado
  cuerpo.inert = !panelMiasAbierto;
  cab.addEventListener('click', () => {
    panelMiasAbierto = !panelMiasAbierto;
    panel.classList.toggle('abierto', panelMiasAbierto);
    cab.setAttribute('aria-expanded', String(panelMiasAbierto));
    cuerpo.inert = !panelMiasAbierto;
  });
  raiz.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-nueva]');
    if (btn) nuevaRendicion(btn);
  });

  const llenar = (cuenta) => {
    raiz.querySelectorAll('[data-n]').forEach((el) => {
      el.textContent = cuenta[el.dataset.n] || 0;
      el.classList.remove('panel-n-cargando');
    });
    raiz.querySelector('#vacio-mias').innerHTML = cuenta.Todas ? '' : `
      <div class="vacio vacio-chico">
        <p><strong>Aún no tienes rendiciones.</strong><br>Toca el botón <strong>+</strong> para crear una y agregar tus boletas, facturas, peajes y vouchers.</p>
        <button type="button" class="btn btn-primario" data-nueva>${icono('mas')} Crear mi primera rendición</button>
      </div>`;
  };
  if (conteos.mias) llenar(conteos.mias);
  const cuenta = await cargarConteos('mias');
  if (!ctx.esVigente()) return;
  llenar(cuenta);
}

/** Revisar (admin): rendiciones de todos. Sin estado en la ruta muestra las Enviadas (por revisar). */
export function vistaRevisar(raiz, ctx, estadoRuta = '') {
  const filtro = decodeURIComponent(estadoRuta || 'Enviada');
  return vistaListado(raiz, ctx, {
    clave: 'todas',
    titulo: 'Revisar rendiciones',
    accion: 'rend.listarTodas',
    base: '#/revisar',
    filtro: filtro === 'Todas' ? '' : filtro,
    conTrabajador: true,
    exportar: true,
    rutaTodas: '#/revisar/Todas',
    estados: ESTADOS_REND.filter((e) => e !== 'Borrador')   // los borradores son del trabajador
  });
}

async function vistaListado(raiz, ctx, op) {
  const estados = op.estados || ESTADOS_REND;
  const filtro = estados.includes(op.filtro) ? op.filtro : '';
  const enlace = (estado) => (estado ? `${op.base}/${encodeURIComponent(estado)}` : op.rutaTodas || op.base);
  const chips = (cuenta) => [''].concat(estados).map((e) => `
      <a class="filtro ${e === filtro ? 'activo' : ''}" href="${enlace(e)}" ${e === filtro ? 'aria-current="page"' : ''}>
        ${e || 'Todas'}${cuenta ? ` <span class="filtro-n">${cuenta[e || 'Todas'] || 0}</span>` : ''}
      </a>`).join('');

  raiz.innerHTML = `
    ${op.volver ? `<a class="volver" href="${op.volver.href}">${icono('atras')} ${esc(op.volver.texto)}</a>` : ''}
    <div class="encabezado-vista">
      <h1>${esc(op.titulo)}</h1>
      ${op.exportar ? `<a class="btn btn-secundario btn-chico" href="#/exportar">${icono('descarga')} Exportar</a>` : ''}
      ${op.nueva ? `<button type="button" class="btn btn-primario btn-chico" data-nueva>${icono('mas')} Nueva rendición</button>` : ''}
    </div>
    ${op.sinFiltros ? '' : `<nav class="filtros" aria-label="Filtrar por estado">${chips(conteos[op.clave])}</nav>`}
    ${op.conTrabajador ? `
      <label class="buscador">
        ${icono('buscar')}
        <input type="search" name="buscar" placeholder="Buscar por trabajador, RUT o N°" autocomplete="off" value="${esc(busquedaRevisar)}" aria-label="Buscar rendiciones">
      </label>` : ''}
    <div id="lista">${esqueleto(3)}</div>`;
  raiz.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-nueva]');
    if (btn) nuevaRendicion(btn);
  });

  const lista = await api(op.accion);
  if (!ctx.esVigente()) return;
  const cuenta = contarPorEstado(lista);
  conteos[op.clave] = cuenta;
  const filtros = raiz.querySelector('.filtros');
  if (filtros) {
    filtros.innerHTML = chips(cuenta);
    raiz.querySelector('.filtro.activo')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  const cont = raiz.querySelector('#lista');
  const delEstado = filtro ? lista.filter((r) => r.estado === filtro) : lista;
  if (!lista.length && !op.conTrabajador) {
    cont.innerHTML = `
      <div class="vacio">
        ${icono('documento', 'icono-grande')}
        <p><strong>Aún no tienes rendiciones.</strong><br>${esEscritorio() ? 'Crea una' : 'Toca el botón <strong>+</strong> para crear una'} y agregar tus boletas, facturas, peajes y vouchers.</p>
        <button type="button" class="btn btn-primario" data-nueva>${icono('mas')} Crear mi primera rendición</button>
      </div>`;
    return;
  }

  const pintar = () => {
    const q = op.conTrabajador ? busquedaRevisar : '';
    const visibles = q ? delEstado.filter((r) => coincideBusqueda(r, q)) : delEstado;
    if (!visibles.length) {
      cont.innerHTML = `
        <div class="vacio vacio-chico">
          ${icono('documento', 'icono-grande')}
          <p>${q ? `Sin resultados para <strong>${esc(q)}</strong>${filtro ? ` en ${esc(PLURAL_ESTADO[filtro]?.toLowerCase() || filtro)}` : ''}.`
            : filtro ? `No hay rendiciones en estado <strong>${esc(filtro)}</strong>.` : 'No hay rendiciones.'}</p>
        </div>`;
      return;
    }
    cont.innerHTML = `<ul class="lista-rend">${visibles.map((r) => tarjetaRendicion(r, op.conTrabajador)).join('')}</ul>`;
  };
  pintar();
  raiz.querySelector('[name=buscar]')?.addEventListener('input', (e) => {
    busquedaRevisar = e.target.value.trim();
    pintar();
  });
}

/** Texto del buscador de Revisar (se mantiene al volver desde el detalle durante la sesión). */
let busquedaRevisar = '';

/** Busca por nombre del trabajador (sin tildes), RUT (con o sin puntos) o N° de rendición. */
function coincideBusqueda(r, q) {
  const plano = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const texto = plano(q);
  const digitos = q.replace(/[^\dkK]/g, '').toLowerCase();
  if (plano(r.nombre_trabajador).includes(texto)) return true;
  if (/^\d+$/.test(q) && String(r.n_rendicion) === q) return true;
  return digitos.length >= 3 && String(r.rut_trabajador || '').replace(/[^\dkK]/g, '').toLowerCase().includes(digitos);
}

/** Crea una rendición nueva (o abre el borrador vacío que ya exista). La usa también el botón "+". */
export async function nuevaRendicion(btn) {
  if (btn) cargando(btn, true);
  try {
    const d = await api('rend.crear');
    if (d.reutilizada) toast(`Abrimos tu rendición N° ${d.rendicion.n_rendicion}, que estaba vacía.`);
    location.hash = '#/rendicion/' + d.rendicion.id;
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    if (btn) cargando(btn, false);
  }
}

function tarjetaRendicion(r, conTrabajador) {
  const n = r.n_lineas || 0;
  return `
    <li>
      <a class="tarjeta tarjeta-rend" href="#/rendicion/${esc(r.id)}">
        <div class="tr-fila">
          <span class="tr-numero">N° ${esc(r.n_rendicion)}</span>
          <span class="tr-chips">
            ${r.n_alertas ? `<span class="chip chip-alertas" title="Alertas de posible duplicado">${icono('alerta')}${esc(r.n_alertas)}</span>` : ''}
            ${chipEstado(r.estado)}
          </span>
        </div>
        ${conTrabajador ? `<div class="tr-fila"><span class="tr-trabajador">${esc(r.nombre_trabajador)}</span></div>` : ''}
        <div class="tr-fila">
          <span class="sutil">${esc(fecha(r.fecha))} · ${n} ${n === 1 ? 'documento' : 'documentos'}</span>
          <span class="tr-total">${clp(r.total_gastos)}</span>
        </div>
        ${r.total_abonos ? `<div class="tr-fila"><span class="sutil">Abonos ${clp(r.total_abonos)}</span><span class="sutil">${etiquetaSaldo(r.saldo)} ${clp(Math.abs(r.saldo))}</span></div>` : ''}
      </a>
    </li>`;
}

function esqueleto(n) {
  return `<div class="esqueleto" aria-label="Cargando">${'<div class="esq-bloque"></div>'.repeat(n)}</div>`;
}

function etiquetaSaldo(saldo) {
  return saldo > 0 ? 'A pagar al trabajador' : saldo < 0 ? 'A devolver a la empresa' : 'Saldo';
}

/* ============================================================
 * Detalle de rendición
 * ============================================================ */

export async function vistaRendicion(raiz, ctx, id) {
  raiz.innerHTML = esqueleto(4);
  let det = await api('rend.obtener', { id });
  if (!ctx.esVigente()) return;

  const actualizar = (nuevo) => {
    det = nuevo;
    raiz.innerHTML = htmlDetalle(det);
    // El estado o los totales pudieron cambiar: los números del submenú se vuelven a pedir
    Object.keys(conteos).forEach((k) => delete conteos[k]);
  };
  actualizar(det);

  raiz.addEventListener('click', (e) => {
    const el = e.target.closest('[data-accion]');
    if (!el) return;
    const { accion, id: idItem } = el.dataset;
    if (accion === 'nueva-linea') formLinea(det, null, actualizar);
    if (accion === 'editar-linea') formLinea(det, det.lineas.find((l) => l.id === idItem), actualizar);
    if (accion === 'nuevo-abono') formAbono(det, null, actualizar);
    if (accion === 'editar-abono') formAbono(det, det.abonos.find((a) => a.id === idItem), actualizar);
    if (accion === 'enviar') formEnviar(det, actualizar);
    // Al aprobar o pagar se genera el PDF (al pagar, de nuevo, para que incluya la fecha de pago)
    if (accion === 'aprobar') formAprobar(det, (nuevo) => { actualizar(nuevo); generarPdf(raiz, nuevo, actualizar, true); });
    if (accion === 'rechazar') formRechazar(det, actualizar);
    if (accion === 'pagar') formPagar(det, (nuevo) => { actualizar(nuevo); generarPdf(raiz, nuevo, actualizar, true); });
    if (accion === 'generar-pdf') generarPdf(raiz, det, actualizar, false);
    if (accion === 'ver-pdf') verPdf(det.rendicion);
    if (accion === 'previa-pdf') verPdf(det.rendicion, true);
    if (accion === 'pdf-cab') pdfDesdeCabecera(raiz, det, actualizar);
    if (accion === 'relacion') relacionar(det, el, actualizar);
    if (accion === 'alerta') resolverAlerta(el, actualizar);
    if (accion === 'ver-respaldo') {
      const l = det.lineas.find((x) => x.id === idItem);
      verRespaldo({ linea_id: idItem }, l ? `Respaldo ${l.tipo}${l.folio ? ' N° ' + l.folio : ''}` : 'Respaldo');
    }
  });

  raiz.addEventListener('change', async (e) => {
    if (e.target.name !== 'fecha_rend') return;
    const input = e.target;
    const anterior = det.rendicion.fecha;
    if (!input.value) {
      input.value = anterior;
      return;
    }
    input.disabled = true;
    try {
      actualizar(await api('rend.actualizar', { id: det.rendicion.id, fecha: input.value }));
      toast('Fecha actualizada.');
    } catch (err) {
      input.value = anterior;
      input.disabled = false;
      toast(err.message, 'error');
    }
  });
}

function esEditable(r) {
  return EDITABLES.includes(r.estado) && r.rut_trabajador === estado.sesion.usuario.rut;
}

function esPropia(r) {
  return r.rut_trabajador === estado.sesion.usuario.rut;
}

/** Aviso de la observación de revisión, según el estado. */
function htmlObservacion(r) {
  if (!r.comentario_revisor) return '';
  if (r.estado === 'Rechazada') {
    return `<div class="aviso aviso-error">${icono('alerta')}<span><strong>Rechazada${r.revisado_por ? ' por ' + esc(r.revisado_por) : ''}:</strong> ${esc(r.comentario_revisor)}</span></div>`;
  }
  if (r.estado === 'Enviada') {
    return `<div class="aviso aviso-info">${icono('info')}<span><strong>Observación del rechazo anterior:</strong> ${esc(r.comentario_revisor)}</span></div>`;
  }
  return `<div class="aviso aviso-info">${icono('info')}<span><strong>Comentario de revisión:</strong> ${esc(r.comentario_revisor)}</span></div>`;
}

function htmlDetalle({ rendicion: r, lineas, abonos, sugerencias = [], alertas = [] }) {
  const editable = esEditable(r);
  const admin = tieneRol('admin');
  const abiertas = alertas.filter((a) => a.estado === 'abierta');
  const alertasPorLinea = {};
  alertas.forEach((a) => { (alertasPorLinea[a.linea_id] ||= []).push(a); });
  const puedeResolver = admin && r.estado === 'Enviada';
  const nSR = lineas.filter((l) => l.tipo === 'S/R').length;
  const max = r.max_documentos || 20;
  const lleno = lineas.length >= max;
  const porId = Object.fromEntries(lineas.map((l) => [l.id, l]));
  const volver = admin && !esPropia(r)
    ? `<a class="volver" href="#/revisar">${icono('atras')} Revisar rendiciones</a>`
    : `<a class="volver" href="#/rendiciones">${icono('atras')} Mis rendiciones</a>`;
  return `
    ${volver}

    <section class="tarjeta cab-rend">
      <div class="cab-rend-top">
        <div>
          <p class="sobretitulo">Rendición de gastos</p>
          <h1 class="cab-numero">N° ${esc(r.n_rendicion)}</h1>
        </div>
        <div class="cab-rend-lado">
          ${chipEstado(r.estado)}
          ${hayPdf(r, lineas) ? `<button type="button" class="btn btn-secundario btn-chico btn-pdf-cab" data-accion="pdf-cab">${icono('descarga')} PDF</button>` : ''}
        </div>
      </div>
      <dl class="datos">
        <div class="datos-ancho"><dt>Nombre</dt><dd>${esc(r.nombre_trabajador)}</dd></div>
        <div><dt>RUT</dt><dd>${esc(formatoRut(r.rut_trabajador))}</dd></div>
        <div><dt>Fecha</dt><dd>${editable
          ? `<input type="date" name="fecha_rend" class="input-compacto" value="${esc(r.fecha)}" max="${hoyIso()}" aria-label="Fecha de la rendición">`
          : esc(fecha(r.fecha))}</dd></div>
        <div class="datos-ancho"><dt>Cuenta bancaria</dt><dd>${r.cuenta_bancaria
          ? esc(r.cuenta_bancaria)
          : '<span class="sutil">Sin cuenta registrada. Pide a Control de Gestión que la agregue.</span>'}</dd></div>
        ${r.fecha_envio ? `<div class="datos-ancho"><dt>Enviada</dt><dd>${esc(fechaHora(r.fecha_envio))}</dd></div>` : ''}
        ${r.fecha_revision && (r.estado === 'Aprobada' || r.estado === 'Pagada')
          ? `<div class="datos-ancho"><dt>Aprobada</dt><dd>${esc(fechaHora(r.fecha_revision))}${r.revisado_por ? ' · ' + esc(r.revisado_por) : ''}</dd></div>` : ''}
        ${r.estado === 'Pagada' ? `<div class="datos-ancho"><dt>Pagada</dt><dd>${esc(fecha(r.fecha_pago))}${r.pagado_por ? ' · ' + esc(r.pagado_por) : ''}</dd></div>` : ''}
      </dl>
      ${htmlObservacion(r)}
    </section>

    ${htmlResumen(r)}

    ${abiertas.length ? `
      <p class="aviso aviso-error aviso-alertas">${icono('alerta')}<span><strong>${abiertas.length === 1 ? '1 alerta' : abiertas.length + ' alertas'} de posible duplicado.</strong>
        ${puedeResolver
          ? 'Revisa los documentos marcados: si no es duplicado, márcalo; si lo es, rechaza la rendición.'
          : editable
            ? 'Revisa los documentos marcados. Si te equivocaste, corrígelos o elimínalos; si no, Control de Gestión lo revisará.'
            : 'Control de Gestión revisará los documentos marcados.'}</span></p>` : ''}

    ${admin && r.estado === 'Enviada' && sugerencias.length ? htmlSugerencias(sugerencias, porId) : ''}

    <section class="seccion">
      <div class="seccion-cab">
        <h2>Documentos <span class="contador">${editable ? `${lineas.length}/${max}` : lineas.length}</span></h2>
        ${editable && lineas.length ? `<button type="button" class="btn btn-secundario btn-chico" data-accion="nueva-linea" ${lleno ? 'disabled' : ''}>${icono('mas')} Agregar</button>` : ''}
      </div>
      ${editable && lleno ? `<p class="aviso aviso-info">${icono('info')}<span>Llegaste al máximo de ${max} documentos. Envía esta rendición y crea una nueva para los demás gastos.</span></p>` : ''}
      ${lineas.length
        ? `<ul class="items">${lineas.map((l) => itemLinea(l, editable, porId, admin && r.estado === 'Enviada', alertasPorLinea[l.id], puedeResolver)).join('')}</ul>`
        : `<div class="vacio vacio-chico">
             ${icono('documento', 'icono-grande')}
             <p>${editable ? 'Agrega las boletas, facturas, peajes y vouchers de esta rendición.' : 'Sin documentos.'}</p>
             ${editable ? `<button type="button" class="btn btn-primario" data-accion="nueva-linea">${icono('mas')} Agregar documento</button>` : ''}
           </div>`}
      ${nSR ? `<p class="aviso aviso-alerta">${icono('alerta')}<span>${nSR} ${nSR === 1 ? 'gasto' : 'gastos'} sin respaldo SII (S/R). Quedan marcados para revisión.</span></p>` : ''}
    </section>

    <section class="seccion">
      <div class="seccion-cab">
        <h2>Abonos <span class="contador">${abonos.length}</span></h2>
        ${editable ? `<button type="button" class="btn btn-secundario btn-chico" data-accion="nuevo-abono">${icono('mas')} Registrar</button>` : ''}
      </div>
      ${abonos.length
        ? `<ul class="items">${abonos.map((a) => itemAbono(a, editable)).join('')}</ul>`
        : `<p class="sutil texto-chico">${editable
            ? 'Si recibiste un anticipo (transferencia o efectivo) para estos gastos, regístralo aquí. Se descuenta del total.'
            : 'Sin abonos.'}</p>`}
    </section>

    ${htmlPdf(r, admin, lineas)}

    ${editable
      ? `<div class="barra-accion">
           <button type="button" class="btn btn-primario btn-bloque btn-grande" data-accion="enviar" ${lineas.length ? '' : 'disabled'}>
             ${icono('enviar')} ${r.estado === 'Rechazada' ? 'Reenviar rendición' : 'Enviar rendición'}
           </button>
           ${lineas.length ? '' : '<p class="ayuda centrado">Agrega al menos un documento para enviar.</p>'}
         </div>`
      : admin && !esPropia(r) ? '' : `<p class="aviso aviso-info">${esc(textoEstado(r))}</p>`}
    ${admin ? htmlAccionesAdmin(r, sugerencias, abiertas) : ''}`;
}

/** Botones de revisión para el admin, según el estado. */
function htmlAccionesAdmin(r, sugerencias, alertasAbiertas = []) {
  if (r.estado === 'Enviada') {
    const pendiente = sugerencias.length
      ? 'Revisa primero los posibles gastos repetidos (arriba).'
      : alertasAbiertas.length ? 'Revisa primero las alertas de posible duplicado en los documentos marcados.' : '';
    return `
      <div class="barra-accion barra-revision">
        <p class="sobretitulo">Revisión</p>
        <div class="botones-revision">
          <button type="button" class="btn btn-secundario texto-peligro btn-grande" data-accion="rechazar">${icono('cerrar')} Rechazar</button>
          <button type="button" class="btn btn-primario btn-grande" data-accion="aprobar" ${pendiente ? 'disabled' : ''}>${icono('check')} Aprobar</button>
        </div>
        ${pendiente ? `<p class="ayuda centrado">${pendiente}</p>` : ''}
      </div>`;
  }
  if (r.estado === 'Aprobada') {
    return `
      <div class="barra-accion barra-revision">
        <p class="sobretitulo">Pago</p>
        <button type="button" class="btn btn-primario btn-bloque btn-grande" data-accion="pagar">${icono('dinero')} Marcar como pagada</button>
      </div>`;
  }
  return '';
}

/* ============================================================
 * PDF de la rendición (Fase 4)
 * ============================================================ */

const ESTADOS_CON_PDF = ['Aprobada', 'Pagada'];

/** ¿Hay algún PDF para mostrar? Oficial (aprobada/pagada) o de revisión (si tiene documentos). */
function hayPdf(r, lineas) {
  if (ESTADOS_CON_PDF.includes(r.estado)) return !!r.pdf_file_id || tieneRol('admin');
  return lineas.length > 0;
}

/** Botón "PDF" de la cabecera: abre el PDF oficial, lo genera (admin) o muestra el de revisión. */
function pdfDesdeCabecera(raiz, det, actualizar) {
  const r = det.rendicion;
  if (!ESTADOS_CON_PDF.includes(r.estado)) return verPdf(r, true);
  if (r.pdf_file_id) return verPdf(r);
  if (tieneRol('admin')) return generarPdf(raiz, det, actualizar, false);
  toast('Control de Gestión generará el PDF en breve.');
}

/** Tarjeta "PDF de la rendición": ver/descargar (dueño y admin) y generar (admin). */
function htmlPdf(r, admin, lineas = []) {
  // Antes de aprobar: PDF de revisión (se arma en el momento, no se guarda en Drive)
  if (!ESTADOS_CON_PDF.includes(r.estado)) {
    if (!lineas.length) return '';
    return `
      <section class="seccion tarjeta tarjeta-pdf" data-pdf>
        <div class="pdf-fila">
          <span class="pdf-icono" aria-hidden="true">${icono('documento')}</span>
          <div class="pdf-texto">
            <strong>${admin && r.estado === 'Enviada' ? 'PDF para revisar' : 'PDF de la rendición'}</strong>
            <span class="sutil texto-chico">Mismo formato del Excel, con la firma y las fotos. Indica que está pendiente de aprobación; el PDF oficial se genera al aprobarla.</span>
          </div>
          <button type="button" class="btn btn-primario btn-chico" data-accion="previa-pdf">${icono('descarga')} Ver PDF</button>
        </div>
      </section>`;
  }
  const hay = !!r.pdf_file_id;
  const texto = hay
    ? 'Mismo formato del Excel, con la firma y las fotos de respaldo.'
    : admin ? 'Aún no está generado.' : 'Control de Gestión lo generará en breve.';
  return `
    <section class="seccion tarjeta tarjeta-pdf" data-pdf>
      <div class="pdf-fila">
        <span class="pdf-icono" aria-hidden="true">${icono('documento')}</span>
        <div class="pdf-texto">
          <strong>PDF de la rendición</strong>
          <span class="sutil texto-chico" data-pdf-estado>${texto}</span>
        </div>
        ${hay
          ? `<button type="button" class="btn btn-primario btn-chico" data-accion="ver-pdf">${icono('descarga')} Ver PDF</button>`
          : admin ? `<button type="button" class="btn btn-primario btn-chico" data-accion="generar-pdf">Generar PDF</button>` : ''}
      </div>
      ${hay && admin ? '<button type="button" class="btn-enlace texto-chico pdf-regenerar" data-accion="generar-pdf">Generar de nuevo</button>' : ''}
    </section>`;
}

/**
 * Admin: genera el PDF (tarda unos segundos: Drive arma el documento con las fotos).
 * automatico = true cuando se llama justo después de aprobar o pagar.
 */
async function generarPdf(raiz, det, actualizar, automatico) {
  const r = det.rendicion;
  if (!ESTADOS_CON_PDF.includes(r.estado)) return;
  const caja = raiz.querySelector('[data-pdf]');
  if (caja) {
    caja.classList.add('generando');
    caja.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    const btn = caja.querySelector('.btn');
    if (btn) cargando(btn, true);
    caja.querySelector('[data-pdf-estado]').textContent = 'Generando el PDF con las fotos de respaldo… puede tardar hasta un minuto.';
  }
  try {
    const nuevo = await api('pdf.generar', { id: r.id }, { tiempoMaximo: 240000 });
    if (raiz.isConnected) actualizar(nuevo);
    const omitidas = nuevo.pdf?.fotos_omitidas || 0;
    toast(omitidas
      ? `PDF generado. ${omitidas === 1 ? '1 respaldo no se incluyó' : omitidas + ' respaldos no se incluyeron'} en el PDF (siguen en Drive).`
      : 'PDF generado.');
  } catch (err) {
    if (raiz.isConnected) actualizar(det);
    toast(automatico
      ? `La rendición quedó ${r.estado.toLowerCase()}, pero no se pudo generar el PDF: ${err.message} Usa "Generar PDF" para reintentar.`
      : err.message, 'error');
  }
}

/**
 * Descarga el PDF y ofrece abrirlo o guardarlo.
 * previa = true: PDF de revisión de una rendición enviada (se arma en el momento; tarda más).
 */
async function verPdf(r, previa = false) {
  let url = null;
  const m = abrirModal({
    titulo: `${previa ? 'PDF de revisión' : 'PDF rendición'} N° ${r.n_rendicion}`,
    cuerpo: `<div class="visor">${previa
      ? `<div class="vacio vacio-chico"><span class="spinner"></span><p class="sutil">Armando el PDF con las fotos de respaldo… puede tardar hasta un minuto.</p></div>`
      : '<div class="esqueleto" aria-label="Cargando"><div class="esq-bloque"></div></div>'}</div>`,
    alCerrar: () => { if (url) setTimeout(() => URL.revokeObjectURL(url), 60000); }
  });
  const visor = m.el.querySelector('.visor');
  try {
    const d = previa
      ? await api('pdf.previa', { id: r.id }, { tiempoMaximo: 240000 })
      : await api('pdf.ver', { id: r.id }, { tiempoMaximo: 120000 });
    if (!m.el.isConnected) return;
    const bytes = Uint8Array.from(atob(d.datos), (c) => c.charCodeAt(0));
    url = URL.createObjectURL(new Blob([bytes], { type: d.mime }));
    // En el simulador local el "PDF" es el HTML del formato
    const nombre = d.mime === 'application/pdf' ? d.nombre : d.nombre.replace(/\.\w+$/, '') + '.html';
    const mb = bytes.length / 1048576;
    visor.innerHTML = `
      <div class="vacio vacio-chico">
        ${icono('documento', 'icono-grande')}
        <p><strong>${esc(nombre)}</strong><br><span class="sutil">${mb >= 0.1 ? mb.toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(bytes.length / 1024)) + ' KB'}</span></p>
        <div class="botones-pdf">
          <a class="btn btn-primario" href="${url}" target="_blank" rel="noopener">${icono('ojo')} Abrir</a>
          <a class="btn btn-secundario" href="${url}" download="${esc(nombre)}">${icono('descarga')} Descargar</a>
        </div>
      </div>`;
  } catch (err) {
    visor.innerHTML = `<p class="aviso aviso-alerta">${icono('alerta')}<span>${esc(err.message)}</span></p>`;
  }
}

/** Pre-relaciones voucher ↔ factura/boleta que el admin confirma o descarta. */
function htmlSugerencias(sugerencias, porId) {
  const desc = (l) => `${esc(l.tipo)}${l.folio ? ' N° ' + esc(l.folio) : ''} · ${esc(l.proveedor)} · ${esc(fecha(l.fecha_doc))}`;
  return `
    <section class="seccion tarjeta sugerencias">
      <h2>${icono('alerta')} ¿Mismo gasto?</h2>
      <p class="sutil texto-chico">Estos vouchers coinciden en monto y fecha con una factura o boleta de la rendición. Si son el mismo gasto, el voucher deja de sumar para no pagarlo dos veces.</p>
      <ul class="lista-sugerencias">
        ${sugerencias.map((s) => {
          const v = porId[s.voucher_id];
          const f = porId[s.linea_id];
          if (!v || !f) return '';
          return `
            <li class="sugerencia">
              <div class="sug-par">
                <span><span class="badge badge-vou">VOU</span> ${desc(v)}</span>
                <span><span class="badge badge-${claseTipo(f.tipo)}">${esc(f.tipo)}</span> ${desc(f)}</span>
              </div>
              <p class="sug-meta">${clp(v.monto)} · ${s.dias === 0 ? 'misma fecha' : s.dias === 1 ? '1 día de diferencia' : s.dias + ' días de diferencia'} · ${s.comercio_similar ? 'comercio parecido' : 'comercio distinto'}</p>
              <div class="sug-botones">
                <button type="button" class="btn btn-secundario btn-chico" data-accion="relacion" data-tipo="descartar" data-voucher="${esc(v.id)}" data-linea="${esc(f.id)}">No, son distintos</button>
                <button type="button" class="btn btn-primario btn-chico" data-accion="relacion" data-tipo="confirmar" data-voucher="${esc(v.id)}" data-linea="${esc(f.id)}">Es el mismo gasto</button>
              </div>
            </li>`;
        }).join('')}
      </ul>
    </section>`;
}

async function relacionar(det, btn, actualizar) {
  const { tipo, voucher, linea } = btn.dataset;
  cargando(btn, true);
  try {
    actualizar(await api('linea.relacionar', { rendicion_id: det.rendicion.id, voucher_id: voucher, linea_id: linea || '', accion: tipo }));
    toast(tipo === 'confirmar' ? 'Relacionados: el voucher ya no suma al total.' : tipo === 'descartar' ? 'Sugerencia descartada.' : 'Relación deshecha: el voucher vuelve a sumar.');
  } catch (err) {
    cargando(btn, false);
    toast(err.message, 'error');
  }
}

function htmlResumen(r) {
  const s = r.saldo || 0;
  return `
    <section class="resumen" aria-label="Resumen de la rendición">
      <div><span>Total gastos</span><strong>${clp(r.total_gastos)}</strong></div>
      <div><span>Abonos</span><strong>${r.total_abonos ? '−' : ''}${clp(r.total_abonos)}</strong></div>
      <div class="resumen-saldo ${s < 0 ? 'negativo' : ''}">
        <span>${etiquetaSaldo(s)}</span><strong>${clp(Math.abs(s))}</strong>
      </div>
    </section>`;
}

function textoEstado(r) {
  switch (r.estado) {
    case 'Enviada': return 'Rendición enviada. Control de Gestión la revisará; si hay algo que corregir, volverá a ti como Rechazada con la observación.';
    case 'Aprobada': return 'Rendición aprobada. Queda pendiente el pago.';
    case 'Pagada': return 'Rendición pagada' + (r.fecha_pago ? ` el ${fecha(r.fecha_pago)}.` : '.');
    case 'Rechazada': return 'Rendición rechazada. Corrige lo indicado en la observación y vuelve a enviarla.';
    default: return 'Esta rendición no se puede modificar.';
  }
}

function claseTipo(tipo) {
  return tipo === 'S/R' ? 'sr' : String(tipo).toLowerCase();
}

/**
 * porId: líneas de la rendición por id (para mostrar la relación voucher ↔ factura).
 * puedeDeshacer: el admin puede deshacer una relación confirmada (rendición enviada).
 * alertas: alertas de posible duplicado de la línea; puedeResolver: el admin las marca como revisadas.
 */
function itemLinea(l, editable, porId = {}, puedeDeshacer = false, alertas = [], puedeResolver = false) {
  const etiqueta = editable ? 'button' : 'div';
  const abierta = alertas.some((a) => a.estado === 'abierta');
  const meta = [fecha(l.fecha_doc), l.folio ? `N° ${l.folio}` : '', l.tipo === 'S/R' ? 'Sin respaldo SII' : '']
    .filter(Boolean).join(' · ');
  const rel = l.tipo === 'VOU' && l.relacion_estado === 'confirmada' ? porId[l.relacion_linea_id] : null;
  return `
    <li>
      <${etiqueta} class="item ${rel ? 'item-relacionado' : ''} ${abierta ? 'item-con-alerta' : ''} ${alertas.length ? 'item-alertado' : ''}" ${editable ? `type="button" data-accion="editar-linea" data-id="${esc(l.id)}"` : ''}>
        <span class="badge badge-${claseTipo(l.tipo)}">${esc(l.tipo)}</span>
        <span class="item-cuerpo">
          <span class="item-titulo">${esc(l.proveedor)}</span>
          ${l.descripcion ? `<span class="item-sub">${esc(l.descripcion)}</span>` : ''}
          ${l.observaciones ? `<span class="item-obs">${esc(l.observaciones)}</span>` : ''}
          <span class="item-meta">${l.foto_file_id ? `<span class="item-adjunto" title="Con respaldo">${icono('clip')}</span>` : ''}${esc(meta)}</span>
          ${rel ? `<span class="item-rel">Mismo gasto que ${esc(rel.tipo)}${rel.folio ? ' N° ' + esc(rel.folio) : ''}: no suma al total.${puedeDeshacer
            ? ` <button type="button" class="btn-enlace" data-accion="relacion" data-tipo="deshacer" data-voucher="${esc(l.id)}">Deshacer</button>` : ''}</span>` : ''}
        </span>
        <span class="item-monto">${clp(l.monto)}</span>
        ${!editable && l.foto_file_id
          ? `<button type="button" class="btn-icono item-ver" data-accion="ver-respaldo" data-id="${esc(l.id)}" aria-label="Ver respaldo">${icono('ojo')}</button>`
          : ''}
        ${alertas.length ? `<span class="item-alertas">${alertas.map((a) => htmlAlerta(a, puedeResolver && !editable)).join('')}</span>` : ''}
      </${etiqueta}>
    </li>`;
}

/** Nota de una alerta bajo el documento. El admin la marca "No es duplicado" (o la reabre). */
function htmlAlerta(a, puedeResolver) {
  const abierta = a.estado === 'abierta';
  const titulo = TITULO_ALERTA[a.tipo] || 'posible duplicado';
  const boton = puedeResolver
    ? (abierta
      ? `<button type="button" class="btn btn-secundario btn-chico" data-accion="alerta" data-tipo="descartar" data-id="${esc(a.id)}">${icono('check')} No es duplicado</button>`
      : `<button type="button" class="btn-enlace" data-accion="alerta" data-tipo="reabrir" data-id="${esc(a.id)}">Reabrir</button>`)
    : '';
  return `
    <span class="item-alerta ${abierta ? '' : 'item-alerta-revisada'}">
      <span class="item-alerta-titulo">${icono(abierta ? 'alerta' : 'check')}${abierta ? esc(titulo[0].toUpperCase() + titulo.slice(1)) : 'Revisada: no es duplicado'}</span>
      <span class="item-alerta-detalle">${esc(a.detalle || '')}${!abierta && a.resuelto_por ? ` <em>(${esc(a.resuelto_por)})</em>` : ''}</span>
      ${boton}
    </span>`;
}

async function resolverAlerta(btn, actualizar) {
  const { tipo, id } = btn.dataset;
  cargando(btn, true);
  try {
    actualizar(await api('alerta.resolver', { id, accion: tipo }));
    toast(tipo === 'descartar' ? 'Alerta revisada: no es duplicado.' : 'Alerta reabierta.');
  } catch (err) {
    cargando(btn, false);
    toast(err.message, 'error');
  }
}

function itemAbono(a, editable) {
  const etiqueta = editable ? 'button' : 'div';
  return `
    <li>
      <${etiqueta} class="item" ${editable ? `type="button" data-accion="editar-abono" data-id="${esc(a.id)}"` : ''}>
        <span class="badge badge-abono">${icono('dinero')}</span>
        <span class="item-cuerpo">
          <span class="item-titulo">${a.tipo === 'EFECTIVO' ? 'Efectivo' : 'Transferencia'}</span>
          ${a.comentario ? `<span class="item-sub">${esc(a.comentario)}</span>` : ''}
          <span class="item-meta">${esc(fecha(a.fecha))}</span>
        </span>
        <span class="item-monto">${clp(a.monto)}</span>
      </${etiqueta}>
    </li>`;
}

/* ============================================================
 * Formulario de documento (línea)
 * ============================================================ */

const ETIQUETA_FOLIO = {
  FAC: 'N° de factura (folio)',
  BOL: 'N° de boleta (folio)',
  PEAJE: 'N° de ticket (opcional)',
  VOU: 'N° de voucher (opcional)'
};

/** Etiqueta pequeña que indica de dónde salió el dato (timbre / IA / manual). */
const chipOrigen = (campo) => `<span class="origen" data-origen="${campo}" hidden></span>`;

function htmlRespaldo() {
  return `
    <section class="respaldo" aria-label="Respaldo del documento">
      <div class="respaldo-vacio" data-r-vacio>
        <div class="respaldo-texto">
          <strong>Foto del documento</strong>
          <span class="ayuda">Leemos el timbre electrónico y completamos los datos por ti.</span>
        </div>
        <div class="respaldo-botones">
          <button type="button" class="btn btn-primario" data-r-elegir="camara">${icono('camara')} Sacar foto</button>
          <button type="button" class="btn btn-secundario" data-r-elegir="archivo">${icono('clip')} Subir archivo</button>
        </div>
      </div>
      <div class="respaldo-lleno" data-r-lleno hidden>
        <button type="button" class="respaldo-mini" data-r-ver aria-label="Ver respaldo">
          <img alt="" data-r-img hidden>
          <span class="respaldo-icono" data-r-icono>${icono('documento')}</span>
        </button>
        <div class="respaldo-info">
          <p class="respaldo-estado" data-r-estado aria-live="polite"></p>
          <div class="respaldo-acciones">
            <button type="button" class="btn-enlace" data-r-elegir="camara">${icono('camara')} Otra foto</button>
            <button type="button" class="btn-enlace" data-r-elegir="archivo">${icono('clip')} Otro archivo</button>
          </div>
        </div>
      </div>
      <div class="respaldo-avisos" data-r-avisos></div>
    </section>`;
}

function htmlFormLinea() {
  return `
    <form id="form-linea" novalidate>
      ${htmlRespaldo()}
      <fieldset class="campo">
        <legend>Tipo de documento ${chipOrigen('tipo')}</legend>
        <div class="segmentado segmentado-5" role="radiogroup">
          ${TIPOS_DOC.map((t) => `
            <label>
              <input type="radio" name="tipo" value="${t.codigo}">
              <span><b>${t.codigo}</b><small>${t.nombre}</small></span>
            </label>`).join('')}
        </div>
      </fieldset>

      <p class="aviso aviso-alerta" data-solo="S/R">${icono('alerta')}
        <span>Sin respaldo válido ante el SII (transferencia, "vale por" o compra sin boleta). Quedará marcado para revisión.</span>
      </p>

      <div class="grid-2">
        <label class="campo">
          <span>Fecha ${chipOrigen('fecha_doc')}</span>
          <input type="date" name="fecha_doc" max="${hoyIso()}" required>
        </label>
        <label class="campo">
          <span>Monto ${chipOrigen('monto')}</span>
          <span class="input-prefijo"><i aria-hidden="true">$</i>
            <input name="monto" inputmode="numeric" autocomplete="off" placeholder="0" required>
          </span>
        </label>
      </div>

      <label class="campo" data-ocultar="S/R">
        <span><span data-etiqueta-folio>N° de documento</span> ${chipOrigen('folio')}</span>
        <input name="folio" inputmode="numeric" autocomplete="off" maxlength="15">
      </label>

      <label class="campo" data-solo="FAC BOL">
        <span>RUT del emisor ${chipOrigen('rut_emisor')}</span>
        <input name="rut_emisor" autocomplete="off" class="mayus" autocapitalize="characters" placeholder="Ej.: 76.123.456-0" maxlength="12">
        <small class="ayuda">Aparece en el recuadro rojo, arriba a la derecha del documento.</small>
      </label>

      <label class="campo">
        <span>Proveedor o comercio ${chipOrigen('proveedor')}</span>
        <input name="proveedor" class="mayus" autocapitalize="characters" maxlength="80" placeholder="Ej.: COPEC">
      </label>

      <label class="campo">
        <span>Descripción del gasto ${chipOrigen('descripcion')}</span>
        <textarea name="descripcion" rows="2" maxlength="200" class="mayus" autocapitalize="characters" placeholder="Ej.: COMPRA ADBLUE"></textarea>
      </label>

      <label class="campo">
        <span>Observaciones <small class="sutil">(opcional)</small></span>
        <textarea name="observaciones" rows="2" maxlength="300" placeholder="Cualquier detalle que ayude a revisar el gasto"></textarea>
      </label>

      <label class="campo" data-solo="VOU">
        <span>N° de operación o autorización <small class="sutil">(opcional)</small> ${chipOrigen('n_operacion')}</span>
        <input name="n_operacion" inputmode="numeric" autocomplete="off" maxlength="30">
      </label>

      <p class="error-form" role="alert" hidden></p>
    </form>`;
}

function leerFormLinea(form) {
  const f = new FormData(form);
  const tipo = f.get('tipo') || '';
  const txt = (k) => String(f.get(k) || '').trim();
  return {
    tipo,
    fecha_doc: txt('fecha_doc'),
    monto: Number(soloDigitos(f.get('monto'))) || 0,
    folio: tipo === 'S/R' ? '' : txt('folio'),
    rut_emisor: tipo === 'FAC' || tipo === 'BOL' ? txt('rut_emisor') : '',
    proveedor: txt('proveedor').toUpperCase(),
    descripcion: txt('descripcion').toUpperCase(),
    observaciones: txt('observaciones'),
    n_operacion: tipo === 'VOU' ? txt('n_operacion') : ''
  };
}

/** Mismas reglas que el servidor, para avisar antes de enviar. Devuelve [campo, mensaje] o null. */
function validarLineaCliente(d) {
  if (!d.tipo) return ['tipo', 'Selecciona el tipo de documento.'];
  if (!d.fecha_doc) return ['fecha_doc', 'Ingresa la fecha del documento.'];
  if (d.fecha_doc > hoyIso()) return ['fecha_doc', 'La fecha del documento no puede ser futura.'];
  if (!(d.monto > 0)) return ['monto', 'Ingresa el monto en pesos.'];
  if (d.monto > MONTO_MAXIMO) return ['monto', `El monto supera el máximo por documento (${clp(MONTO_MAXIMO)}).`];
  if (d.folio && !/^[\d\s.]+$/.test(d.folio)) return ['folio', 'El N° de documento debe tener solo números.'];
  if (d.tipo === 'FAC' || d.tipo === 'BOL') {
    if (!soloDigitos(d.folio).replace(/^0+/, '')) return ['folio', 'Ingresa el N° (folio) del documento.'];
    if (!d.rut_emisor) return ['rut_emisor', 'Ingresa el RUT del emisor.'];
    if (!validarRut(d.rut_emisor)) return ['rut_emisor', 'El RUT del emisor no es válido. Revisa el dígito verificador.'];
  }
  if (!d.proveedor) return ['proveedor', 'Ingresa el proveedor o comercio.'];
  if (!d.descripcion) return ['descripcion', 'Describe el gasto.'];
  return null;
}

function leerBorrador(clave) {
  try { return JSON.parse(localStorage.getItem(clave)); } catch { return null; }
}
function guardarBorrador(clave, datos) {
  try { localStorage.setItem(clave, JSON.stringify(datos)); } catch { /* sin almacenamiento */ }
}
function borrarBorrador(clave) {
  try { localStorage.removeItem(clave); } catch { /* sin almacenamiento */ }
}

const TIPO_POR_DTE = { 33: 'FAC', 34: 'FAC', 39: 'BOL', 41: 'BOL' };
const CONFIANZA_MINIMA_IA = 0.6;
const TIEMPO_MAXIMO_IA_MS = 40000;

function formLinea(det, linea, alGuardar) {
  const r = det.rendicion;
  const esNueva = !linea;
  const claveBorrador = `rendYuval.borradorLinea.${r.id}`;
  const borrador = esNueva ? leerBorrador(claveBorrador) : null;
  const datos = linea || borrador || { tipo: 'BOL', fecha_doc: hoyIso() };

  // Estado del respaldo y de la lectura automática
  let foto = null;                 // respaldo nuevo subido en este formulario: { id, esPdf, vista }
  let origen = {};                 // campo → 'timbre' | 'ia' | 'manual'
  let extra = {};                  // tipo_dte, rut_receptor, razon_receptor, confianza_ia
  const tocados = new Set();       // campos que la persona escribió a mano
  let procesando = false;
  let turno = 0;                   // descarta resultados de una foto que ya fue reemplazada
  let cerrado = false;
  let guardada = null;             // { mime, datos } del respaldo ya guardado (para verlo)

  if (linea) {
    origen = linea.origen && typeof linea.origen === 'object' ? { ...linea.origen } : {};
    extra = { tipo_dte: linea.tipo_dte || '', rut_receptor: linea.rut_receptor || '', confianza_ia: linea.confianza_ia ?? null };
  } else if (borrador) {
    origen = borrador._origen || {};
    extra = borrador._extra || {};
    if (borrador._foto?.id) foto = { id: borrador._foto.id, esPdf: !!borrador._foto.esPdf, vista: null };
  }

  const m = abrirModal({
    titulo: esNueva ? 'Agregar documento' : `Editar documento ${linea.linea ? '#' + linea.linea : ''}`,
    cuerpo: (borrador ? `<p class="aviso aviso-info">Recuperamos el documento que estabas ingresando. <button type="button" class="btn-enlace" data-descartar>Descartar</button></p>` : '') + htmlFormLinea(),
    pie: `
      ${esNueva ? '' : `<button type="button" class="btn btn-texto texto-peligro" data-eliminar>${icono('borrar')} Eliminar</button>`}
      <span class="espaciador"></span>
      <button type="button" class="btn btn-secundario" data-cerrar>Cancelar</button>
      <button type="submit" form="form-linea" class="btn btn-primario">Guardar</button>`,
    cerrarConFondo: false,
    alCerrar: () => { cerrado = true; }
  });
  const form = m.el.querySelector('form');
  const btnGuardar = m.el.querySelector('[type=submit]');
  const $ = (sel) => m.el.querySelector(sel);

  /* ---------- Respaldo: vista ---------- */

  function pintarRespaldo(texto) {
    const hay = !!(foto || linea?.foto_file_id);
    $('[data-r-vacio]').hidden = hay;
    $('[data-r-lleno]').hidden = !hay;
    if (!hay) return;
    const vista = foto ? foto.vista : (guardada && guardada.mime.startsWith('image/') ? `data:${guardada.mime};base64,${guardada.datos}` : null);
    pintarMiniatura(vista);
    $('[data-r-estado]').innerHTML = texto || (foto ? 'Respaldo listo. Se guardará con el documento.' : 'Respaldo guardado.');
  }

  function pintarMiniatura(vista) {
    const img = $('[data-r-img]');
    img.hidden = !vista;
    if (vista) img.src = vista; else img.removeAttribute('src');
    $('[data-r-icono]').hidden = !!vista;
  }

  function mostrarProceso(texto) {
    $('[data-r-vacio]').hidden = true;
    $('[data-r-lleno]').hidden = false;
    $('[data-r-estado]').innerHTML = `<span class="spinner-chico" aria-hidden="true"></span>${esc(texto)}`;
  }

  function aviso(tipo, texto, clave = '') {
    const cont = $('[data-r-avisos]');
    if (clave) cont.querySelector(`[data-clave="${clave}"]`)?.remove();
    cont.insertAdjacentHTML('beforeend',
      `<p class="aviso aviso-${tipo}" data-clave="${esc(clave)}">${icono(tipo === 'info' ? 'info' : 'alerta')}<span>${esc(texto)}</span></p>`);
  }
  function quitarAviso(clave) { $(`[data-r-avisos] [data-clave="${clave}"]`)?.remove(); }
  function limpiarAvisos() { $('[data-r-avisos]').innerHTML = ''; }

  function ocupado(activo) {
    procesando = activo;
    m.el.querySelectorAll('[data-r-elegir]').forEach((b) => { b.disabled = activo; });
    btnGuardar.disabled = activo;
  }

  /** Carga en segundo plano la miniatura del respaldo ya guardado (o subido en un borrador). */
  async function cargarGuardada() {
    const params = foto?.id ? { foto_id: foto.id } : linea?.foto_file_id ? { linea_id: linea.id } : null;
    if (!params) return;
    try {
      const res = await api('foto.ver', params);
      if (cerrado || procesando) return;
      if (foto?.id && params.foto_id === foto.id) {
        foto.vista = res.mime.startsWith('image/') ? `data:${res.mime};base64,${res.datos}` : null;
        foto.datos = res;
      } else if (!foto) {
        guardada = res;
      }
      pintarRespaldo($('[data-r-estado]').innerHTML);
    } catch (err) {
      if (params.foto_id && foto?.id === params.foto_id && !cerrado && !procesando) {
        // El temporal del borrador ya no existe (se limpian a los 2 días)
        foto = null;
        pintarRespaldo();
        aviso('alerta', 'La foto del borrador ya no está disponible. Vuelve a sacarla.', 'foto');
      }
    }
  }

  /* ---------- Origen de cada dato ---------- */

  function pintarOrigenes() {
    const hayLectura = Object.values(origen).some((v) => v === 'timbre' || v === 'ia');
    m.el.querySelectorAll('[data-origen]').forEach((el) => {
      const o = origen[el.dataset.origen] || 'manual';
      el.hidden = !hayLectura;
      el.className = `origen origen-${o}`;
      el.innerHTML = o === 'timbre' ? `${icono('timbre')}Timbre` : o === 'ia' ? `${icono('chispa')}IA` : 'Manual';
      el.title = o === 'timbre' ? 'Leído del timbre electrónico' : o === 'ia' ? 'Leído con IA: revísalo' : 'Ingresado a mano';
    });
  }

  function tipoActual() {
    return form.querySelector('[name=tipo]:checked')?.value || '';
  }

  /** Los datos de una lectura anterior (otra foto) dejan de contar como leídos. */
  function olvidarLecturas() {
    Object.keys(origen).forEach((k) => { if (origen[k] !== 'manual') origen[k] = 'manual'; });
    extra = {};
    pintarOrigenes();
  }

  /**
   * Vuelca al formulario lo leído del timbre o por la IA, sin pisar lo que la persona escribió.
   * El timbre manda: la IA solo completa los campos que el timbre no trae (llegue antes o después).
   */
  function aplicarLectura(d, fuente) {
    let n = 0;
    const poner = (campo, valor, fn) => {
      if (valor === null || valor === undefined || valor === '' || tocados.has(campo)) return;
      if (fuente === 'ia' && origen[campo] === 'timbre') return;
      if (fn(valor) === false) return;
      origen[campo] = fuente;
      n++;
    };
    poner('tipo', d.tipo, (v) => {
      const radio = form.querySelector(`[name=tipo][value="${CSS.escape(v)}"]`);
      if (!radio) return false;
      radio.checked = true;
      aplicarTipo();
    });
    poner('fecha_doc', d.fecha_doc, (v) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v > hoyIso()) return false;
      form.fecha_doc.value = v;
    });
    poner('monto', d.monto, (v) => { form.monto.value = formatoMiles(v); });
    poner('folio', d.folio, (v) => { form.folio.value = String(v).replace(/^0+(?=\d)/, ''); });
    poner('rut_emisor', d.rut_emisor, (v) => {
      if (!validarRut(v)) return false;
      form.rut_emisor.value = formatoRut(v);
    });
    poner('proveedor', d.proveedor, (v) => { form.proveedor.value = String(v).toUpperCase().slice(0, 80); });
    poner('descripcion', d.descripcion, (v) => { form.descripcion.value = String(v).toUpperCase().slice(0, 200); });
    poner('n_operacion', d.n_operacion, (v) => { form.n_operacion.value = String(v).slice(0, 30); });

    if (fuente === 'timbre') {
      extra = {
        ...extra,
        tipo_dte: d.tipo_dte || '',
        rut_receptor: d.rut_receptor || '',
        razon_receptor: d.razon_receptor || ''
      };
      if (extra.tipo_dte) origen.tipo_dte = 'timbre';
      if (extra.rut_receptor) origen.rut_receptor = 'timbre';
    } else {
      extra.confianza_ia = d.confianza ?? null;
      if (d.rut_receptor && origen.rut_receptor !== 'timbre') {
        extra.rut_receptor = d.rut_receptor;
        extra.razon_receptor = '';
        origen.rut_receptor = 'ia';
      }
    }
    pintarOrigenes();
    revisarReceptor();
    return n;
  }

  /** Factura emitida a otro RUT: no sirve como gasto de la empresa. */
  function revisarReceptor() {
    const rr = extra.rut_receptor;
    if (tipoActual() === 'FAC' && rr && validarRut(rr) && normalizarRut(rr) !== RUT_EMPRESA) {
      aviso('alerta',
        `La factura está a nombre de ${extra.razon_receptor ? extra.razon_receptor + ', ' : ''}RUT ${formatoRut(rr)}, no de Inversiones Yuval SpA (77.282.915-9). Pide que la emitan a la empresa.`,
        'receptor');
    } else {
      quitarAviso('receptor');
    }
  }

  /* ---------- Respaldo: sacar foto o subir archivo ---------- */

  /**
   * Foto nueva. Tres trabajos en paralelo para no hacer esperar:
   *  - el celular busca el timbre (PDF417);
   *  - la foto se sube a Drive (foto.subir) y, apenas termina, se puede guardar el documento;
   *  - si el timbre aún no apareció, el servidor la lee con IA (foto.leer).
   * Lo que llega se vuelca al formulario; el timbre manda sobre la IA.
   */
  async function procesar(archivo) {
    const miTurno = ++turno;
    const vigente = () => miTurno === turno && !cerrado;
    // Estado de cada trabajo: 'pendiente' | 'ok' | 'no' | 'error'
    const est = { subida: 'pendiente', timbre: 'no', ia: 'no', iaN: 0 };
    let ted = null;

    const pintarEstado = () => {
      if (!vigente()) return;
      const timbreOk = !!ted?.tipo;
      let texto = '';
      if (timbreOk) {
        texto = `<strong>Timbre leído:</strong> ${esc(ted.nombre_dte)}${ted.folio ? ' N° ' + esc(ted.folio) : ''}. Revisa los datos y guarda.`;
      } else if (est.ia === 'ok') {
        texto = est.iaN ? '<strong>Datos leídos con IA.</strong> Revísalos con el documento a la vista.' : 'No pudimos leer los datos: complétalos a mano.';
      } else if (est.ia === 'error') {
        texto = 'Completa los datos a mano.';
      }
      let espera = '';
      if (est.subida === 'pendiente') espera = timbreOk ? 'Guardando el respaldo…' : 'Subiendo y leyendo el documento…';
      else if (!timbreOk && est.ia === 'pendiente') espera = 'Leyendo el documento con IA… (puedes ir completando)';
      else if (!timbreOk && est.timbre === 'pendiente' && est.ia !== 'ok') espera = 'Buscando el timbre electrónico…';

      if (est.subida === 'error') return;   // pintado en el catch de la subida
      $('[data-r-vacio]').hidden = true;
      $('[data-r-lleno]').hidden = false;
      const listo = est.subida === 'ok' ? (texto ? '' : 'Respaldo listo. ') : '';
      $('[data-r-estado]').innerHTML = (listo || texto ? `${listo}${texto}` : '')
        + (espera ? `${listo || texto ? '<br>' : ''}<span class="spinner-chico" aria-hidden="true"></span>${esc(espera)}` : '')
        || 'Respaldo listo. Se guardará con el documento.';
    };

    const aplicarIa = (resp) => {
      if (!vigente() || est.ia === 'ok') return;
      if (resp?.ia) {
        est.ia = 'ok';
        est.iaN = aplicarLectura(resp.ia, 'ia');
        if (est.iaN && !ted?.tipo && Number(resp.ia.confianza) < CONFIANZA_MINIMA_IA) {
          aviso('alerta', 'La IA no está segura de algunos datos. Compáralos con cuidado con el documento.', 'confianza');
        }
      } else {
        est.ia = 'error';
        if (!ted?.tipo && resp?.ia_error) aviso('info', resp.ia_error, 'ia');
      }
      pintarEstado();
      guardarBorradorActual();
    };

    ocupado(true);
    limpiarAvisos();
    olvidarLecturas();
    mostrarProceso('Preparando la imagen…');
    let p;
    try {
      p = await prepararArchivo(archivo);
    } catch (err) {
      if (!vigente()) return;
      ocupado(false);
      pintarRespaldo();
      aviso('alerta', err.message, 'foto');
      return;
    }
    if (!vigente()) return;
    pintarMiniatura(p.vista);

    // 1) Subida (empieza ya; el navegador la envía mientras se busca el timbre)
    const subida = api('foto.subir', { rendicion_id: r.id, archivo: p.dataUrl, dhash: p.dhash || '', leer_ia: false });

    // 2) Timbre en el celular
    if (p.lienzoTimbre) {
      est.timbre = 'pendiente';
      leerTimbre(p.lienzoTimbre).then((texto) => {
        p.lienzoTimbre.width = 0;            // libera memoria en celulares
        if (!vigente()) return;
        ted = interpretarTed(texto);
        est.timbre = ted ? 'ok' : 'no';
        if (ted?.tipo) {
          aplicarLectura(ted, 'timbre');
          quitarAviso('ia');
          quitarAviso('confianza');
        } else if (ted) {
          aviso('alerta', `El timbre corresponde a ${ted.nombre_dte}. Aquí se rinden boletas, facturas, peajes y vouchers: revisa si corresponde.`, 'dte');
        }
        pintarEstado();
        guardarBorradorActual();
      });
    }
    pintarEstado();

    // 3) Al terminar la subida ya se puede guardar; si no hay timbre todavía, se lee con IA
    let resp;
    try {
      resp = await subida;
    } catch (err) {
      if (!vigente()) return;
      est.subida = 'error';
      ocupado(false);
      pintarRespaldo();
      aviso('alerta', ted?.tipo
        ? `Los datos del timbre quedaron cargados, pero no se pudo guardar la foto: ${err.message}`
        : err.message, 'foto');
      return;
    }
    if (!vigente()) return;
    foto = { id: resp.foto_id, esPdf: p.esPdf, vista: p.vista, datos: p.esPdf ? dataUrlAPartes(p.dataUrl) : null };
    if (resp.aviso_duplicado) aviso('alerta', resp.aviso_duplicado, 'duplicado');
    est.subida = 'ok';
    ocupado(false);
    guardarBorradorActual();
    if (ted) return pintarEstado();          // el timbre ya llegó: no hace falta la IA

    est.ia = 'pendiente';
    pintarEstado();
    try {
      aplicarIa(await api('foto.leer', { rendicion_id: r.id, foto_id: resp.foto_id }, { tiempoMaximo: TIEMPO_MAXIMO_IA_MS }));
    } catch (err) {
      aplicarIa({ ia: null, ia_error: err.codigo === 'TIEMPO_AGOTADO'
        ? 'La lectura con IA está tardando demasiado. Completa los datos a mano.'
        : err.message });
    }
  }

  m.el.querySelectorAll('[data-r-elegir]').forEach((b) => b.addEventListener('click', async () => {
    if (procesando) return;
    const archivo = await elegirArchivo(b.dataset.rElegir === 'camara');
    if (archivo && !cerrado) procesar(archivo);
  }));

  $('[data-r-ver]').addEventListener('click', () => {
    const titulo = 'Respaldo del documento';
    if (foto) {
      if (foto.datos) verRespaldo(null, titulo, foto.datos);
      else if (foto.vista) verRespaldo(null, titulo, dataUrlAPartes(foto.vista));
      else verRespaldo({ foto_id: foto.id }, titulo);
    } else if (linea?.foto_file_id) {
      verRespaldo({ linea_id: linea.id }, titulo, guardada);
    }
  });

  function guardarBorradorActual() {
    if (!esNueva || cerrado) return;
    guardarBorrador(claveBorrador, {
      ...leerFormLinea(form),
      _foto: foto ? { id: foto.id, esPdf: foto.esPdf } : null,
      _origen: origen,
      _extra: extra
    });
  }

  function llenar(d) {
    const radio = form.querySelector(`[name=tipo][value="${CSS.escape(d.tipo || 'BOL')}"]`);
    if (radio) radio.checked = true;
    form.fecha_doc.value = d.fecha_doc || hoyIso();
    form.monto.value = d.monto ? formatoMiles(d.monto) : '';
    form.folio.value = d.folio || '';
    form.rut_emisor.value = d.rut_emisor ? (validarRut(d.rut_emisor) ? formatoRut(d.rut_emisor) : d.rut_emisor) : '';
    form.proveedor.value = d.proveedor || '';
    form.descripcion.value = d.descripcion || '';
    form.observaciones.value = d.observaciones || '';
    form.n_operacion.value = d.n_operacion || '';
    aplicarTipo();
  }

  function aplicarTipo() {
    const tipo = form.querySelector('[name=tipo]:checked')?.value || '';
    m.el.querySelectorAll('[data-solo]').forEach((el) => { el.hidden = !el.dataset.solo.split(' ').includes(tipo); });
    m.el.querySelectorAll('[data-ocultar]').forEach((el) => { el.hidden = el.dataset.ocultar.split(' ').includes(tipo); });
    form.querySelector('[data-etiqueta-folio]').textContent = ETIQUETA_FOLIO[tipo] || 'N° de documento';
    if (tipo === 'PEAJE' && !form.proveedor.value.trim()) form.proveedor.value = 'PEAJE';
  }

  conectarMonto(form.monto);
  conectarRut(form.rut_emisor);
  form.addEventListener('change', (e) => {
    if (e.target.name === 'tipo') {
      aplicarTipo();
      revisarReceptor();
    }
  });
  // Lo que la persona escribe a mano pasa a ser "manual" y ya no lo pisa una lectura posterior
  form.addEventListener('input', (e) => {
    const campo = e.target.name;
    if (CAMPOS_LECTURA.includes(campo)) {
      tocados.add(campo);
      if (origen[campo] && origen[campo] !== 'manual') {
        origen[campo] = 'manual';
        pintarOrigenes();
      }
    }
    guardarBorradorActual();
  });
  m.el.querySelector('[data-descartar]')?.addEventListener('click', (e) => {
    borrarBorrador(claveBorrador);
    e.target.closest('.aviso').remove();
    turno++;
    ocupado(false);
    foto = null;
    origen = {};
    extra = {};
    tocados.clear();
    limpiarAvisos();
    form.reset();
    llenar({ tipo: 'BOL', fecha_doc: hoyIso() });
    pintarRespaldo();
    pintarOrigenes();
  });
  llenar(datos);
  pintarRespaldo();
  pintarOrigenes();
  cargarGuardada();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (procesando) return;
    limpiarErrores(form);
    const d = leerFormLinea(form);
    const error = validarLineaCliente(d);
    if (error) return mostrarError(form, error[1], error[0]);
    // El tipo DTE del timbre solo vale si sigue calzando con el tipo elegido
    const tipoDte = TIPO_POR_DTE[extra.tipo_dte] === d.tipo ? extra.tipo_dte : '';
    const envio = {
      ...d,
      rendicion_id: r.id,
      id: linea?.id || null,
      origen: { ...origen, tipo_dte: tipoDte ? origen.tipo_dte : 'manual' },
      confianza_ia: extra.confianza_ia ?? null,
      tipo_dte: tipoDte,
      rut_receptor: d.tipo === 'FAC' ? extra.rut_receptor || '' : '',
      foto_id: foto?.id || ''
    };
    const btn = btnGuardar;
    cargando(btn, true);
    try {
      const nuevo = await api('linea.guardar', envio);
      if (esNueva) borrarBorrador(claveBorrador);
      m.cerrar();
      alGuardar(nuevo);
      // Alertas de posible duplicado que aparecieron con este documento
      const antes = new Set((det.alertas || []).map((a) => a.id));
      const nuevas = (nuevo.alertas || []).filter((a) => a.estado === 'abierta' && !antes.has(a.id));
      if (nuevas.length) {
        toast(`${esNueva ? 'Documento agregado' : 'Documento actualizado'}, pero quedó marcado para revisión: ${TITULO_ALERTA[nuevas[0].tipo] || 'posible duplicado'}.`, 'error', 6000);
      } else {
        toast(esNueva ? 'Documento agregado.' : 'Documento actualizado.');
      }
    } catch (err) {
      cargando(btn, false);
      mostrarError(form, err.message, err.extra?.campo);
    }
  });

  m.el.querySelector('[data-eliminar]')?.addEventListener('click', async (e) => {
    const ok = await confirmar(`¿Eliminar el documento de ${linea.proveedor} por ${clp(linea.monto)}?`, {
      titulo: 'Eliminar documento', aceptar: 'Eliminar', peligro: true
    });
    if (!ok) return;
    const btn = e.target.closest('button');
    cargando(btn, true);
    try {
      const nuevo = await api('linea.eliminar', { rendicion_id: r.id, id: linea.id });
      m.cerrar();
      alGuardar(nuevo);
      toast('Documento eliminado.');
    } catch (err) {
      cargando(btn, false);
      toast(err.message, 'error');
    }
  });
}

/** "data:image/jpeg;base64,xxx" → { mime, datos } */
function dataUrlAPartes(dataUrl) {
  const i = dataUrl.indexOf(',');
  return { mime: dataUrl.slice(5, dataUrl.indexOf(';')), datos: dataUrl.slice(i + 1) };
}

/**
 * Muestra el respaldo (foto o PDF) en un modal.
 * params: { linea_id } o { foto_id } para pedirlo al servidor; o bien se pasa `datos` ya cargado ({ mime, datos }).
 */
function verRespaldo(params, titulo, datos = null) {
  let urlBlob = null;
  const m = abrirModal({
    titulo,
    cuerpo: `<div class="visor"><div class="esqueleto" aria-label="Cargando"><div class="esq-bloque esq-alto"></div></div></div>`,
    alCerrar: () => { if (urlBlob) setTimeout(() => URL.revokeObjectURL(urlBlob), 60000); }
  });
  m.el.classList.add('modal-ancho');
  const visor = m.el.querySelector('.visor');

  const mostrar = ({ mime, datos: b64 }) => {
    if (mime.startsWith('image/')) {
      visor.innerHTML = `<img class="visor-img" alt="Respaldo del documento" src="data:${esc(mime)};base64,${b64}">`;
      return;
    }
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    urlBlob = URL.createObjectURL(new Blob([bytes], { type: mime }));
    visor.innerHTML = `
      <div class="vacio vacio-chico">
        ${icono('documento', 'icono-grande')}
        <p>Respaldo en PDF.</p>
        <a class="btn btn-secundario" href="${urlBlob}" target="_blank" rel="noopener">${icono('ojo')} Abrir PDF</a>
      </div>`;
  };

  if (datos) return mostrar(datos);
  api('foto.ver', params)
    .then(mostrar)
    .catch((err) => { visor.innerHTML = `<p class="aviso aviso-alerta">${icono('alerta')}<span>${esc(err.message)}</span></p>`; });
}

/* ============================================================
 * Formulario de abono
 * ============================================================ */

function formAbono(det, abono, alGuardar) {
  const r = det.rendicion;
  const esNuevo = !abono;
  const m = abrirModal({
    titulo: esNuevo ? 'Registrar abono' : 'Editar abono',
    cuerpo: `
      <form id="form-abono" novalidate>
        <p class="sutil texto-chico">Anticipo que recibiste de la empresa para estos gastos. Se descuenta del total a pagar.</p>
        <fieldset class="campo">
          <legend>Tipo</legend>
          <div class="segmentado" role="radiogroup">
            <label><input type="radio" name="tipo" value="TRANSFERENCIA"><span><b>Transferencia</b></span></label>
            <label><input type="radio" name="tipo" value="EFECTIVO"><span><b>Efectivo</b></span></label>
          </div>
        </fieldset>
        <div class="grid-2">
          <label class="campo"><span>Fecha</span><input type="date" name="fecha" max="${hoyIso()}" required></label>
          <label class="campo"><span>Monto</span>
            <span class="input-prefijo"><i aria-hidden="true">$</i><input name="monto" inputmode="numeric" autocomplete="off" placeholder="0" required></span>
          </label>
        </div>
        <label class="campo"><span>Comentario <small class="sutil">(opcional)</small></span>
          <input name="comentario" maxlength="120" class="mayus" autocapitalize="characters" placeholder="Ej.: ANTICIPO CONTINGENCIA">
        </label>
        <p class="error-form" role="alert" hidden></p>
      </form>`,
    pie: `
      ${esNuevo ? '' : `<button type="button" class="btn btn-texto texto-peligro" data-eliminar>${icono('borrar')} Eliminar</button>`}
      <span class="espaciador"></span>
      <button type="button" class="btn btn-secundario" data-cerrar>Cancelar</button>
      <button type="submit" form="form-abono" class="btn btn-primario">Guardar</button>`,
    cerrarConFondo: false
  });
  const form = m.el.querySelector('form');
  const datos = abono || { tipo: 'TRANSFERENCIA', fecha: hoyIso() };
  form.querySelector(`[name=tipo][value="${datos.tipo}"]`).checked = true;
  form.fecha.value = datos.fecha;
  form.monto.value = datos.monto ? formatoMiles(datos.monto) : '';
  form.comentario.value = datos.comentario || '';
  conectarMonto(form.monto);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    limpiarErrores(form);
    const f = new FormData(form);
    const d = {
      tipo: f.get('tipo'),
      fecha: String(f.get('fecha') || ''),
      monto: Number(soloDigitos(f.get('monto'))) || 0,
      comentario: String(f.get('comentario') || '').trim().toUpperCase()
    };
    if (!d.fecha) return mostrarError(form, 'Ingresa la fecha del abono.', 'fecha');
    if (d.fecha > hoyIso()) return mostrarError(form, 'La fecha del abono no puede ser futura.', 'fecha');
    if (!(d.monto > 0)) return mostrarError(form, 'Ingresa el monto en pesos.', 'monto');
    const btn = m.el.querySelector('[type=submit]');
    cargando(btn, true);
    try {
      const nuevo = await api('abono.guardar', { ...d, rendicion_id: r.id, id: abono?.id || null });
      m.cerrar();
      alGuardar(nuevo);
      toast(esNuevo ? 'Abono registrado.' : 'Abono actualizado.');
    } catch (err) {
      cargando(btn, false);
      mostrarError(form, err.message, err.extra?.campo);
    }
  });

  m.el.querySelector('[data-eliminar]')?.addEventListener('click', async (e) => {
    if (!(await confirmar(`¿Eliminar el abono de ${clp(abono.monto)}?`, { titulo: 'Eliminar abono', aceptar: 'Eliminar', peligro: true }))) return;
    const btn = e.target.closest('button');
    cargando(btn, true);
    try {
      const nuevo = await api('abono.eliminar', { rendicion_id: r.id, id: abono.id });
      m.cerrar();
      alGuardar(nuevo);
      toast('Abono eliminado.');
    } catch (err) {
      cargando(btn, false);
      toast(err.message, 'error');
    }
  });
}

/* ============================================================
 * Envío con firma
 * ============================================================ */

function formEnviar(det, alGuardar) {
  const r = det.rendicion;
  const nSR = det.lineas.filter((l) => l.tipo === 'S/R').length;
  const sinCuenta = (r.tiene_cuenta === undefined ? !r.cuenta_bancaria : !r.tiene_cuenta) && r.saldo > 0;
  const m = abrirModal({
    titulo: `Enviar rendición N° ${r.n_rendicion}`,
    cuerpo: `
      <dl class="resumen-envio">
        <div><dt>Documentos</dt><dd>${det.lineas.length}</dd></div>
        <div><dt>Total gastos</dt><dd>${clp(r.total_gastos)}</dd></div>
        <div><dt>Abonos</dt><dd>${clp(r.total_abonos)}</dd></div>
        <div class="fuerte"><dt>${etiquetaSaldo(r.saldo)}</dt><dd>${clp(Math.abs(r.saldo))}</dd></div>
      </dl>
      ${nSR ? `<p class="aviso aviso-alerta">${icono('alerta')}<span>Incluye ${nSR} ${nSR === 1 ? 'gasto' : 'gastos'} sin respaldo SII.</span></p>` : ''}
      ${sinCuenta ? `<p class="aviso aviso-error">${icono('alerta')}<span>No tienes una cuenta bancaria registrada para recibir el pago. Pide a Control de Gestión que la agregue antes de enviar.</span></p>` : ''}
      <form id="form-enviar" novalidate>
        <div class="campo">
          <span id="lbl-firma">Firma del trabajador</span>
          <div class="firma-caja">
            <canvas aria-labelledby="lbl-firma" role="img"></canvas>
            <span class="firma-guia" aria-hidden="true">Firma aquí con el dedo</span>
          </div>
          <button type="button" class="btn-enlace" data-limpiar>Borrar firma</button>
        </div>
        <label class="check">
          <input type="checkbox" name="declaro">
          <span>Declaro que estos gastos corresponden a actividades de la empresa y que los respaldos son verídicos.</span>
        </label>
        <p class="error-form" role="alert" hidden></p>
      </form>`,
    pie: `
      <span class="espaciador"></span>
      <button type="button" class="btn btn-secundario" data-cerrar>Cancelar</button>
      <button type="submit" form="form-enviar" class="btn btn-primario" ${sinCuenta ? 'disabled' : ''}>${icono('enviar')} Enviar</button>`,
    cerrarConFondo: false
  });
  const form = m.el.querySelector('form');
  const guia = m.el.querySelector('.firma-guia');
  let pad = null;
  requestAnimationFrame(() => {
    pad = crearPadFirma(m.el.querySelector('canvas'), () => { guia.hidden = true; });
  });
  m.el.querySelector('[data-limpiar]').addEventListener('click', () => {
    pad?.limpiar();
    guia.hidden = false;
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    limpiarErrores(form);
    if (!pad || pad.estaVacio()) return mostrarError(form, 'Falta tu firma.');
    if (!form.declaro.checked) return mostrarError(form, 'Debes aceptar la declaración para enviar.', 'declaro');
    const btn = m.el.querySelector('[type=submit]');
    cargando(btn, true);
    try {
      const nuevo = await api('rend.enviar', { id: r.id, firma: pad.aPng() });
      m.cerrar();
      alGuardar(nuevo);
      toast('Rendición enviada a revisión.');
    } catch (err) {
      cargando(btn, false);
      mostrarError(form, err.message, err.extra?.campo);
    }
  });
}

/* ============================================================
 * Revisión (admin): aprobar, rechazar y marcar pagada
 * ============================================================ */

/** Modal con formulario de revisión: arma el cuerpo, valida y llama a la acción del servidor. */
function modalRevision(det, alGuardar, { titulo, cuerpo, boton, peligro = false, accion, datos, validar, exito }) {
  const r = det.rendicion;
  const m = abrirModal({
    titulo,
    cuerpo: `
      <form id="form-revision" novalidate>
        <dl class="resumen-envio">
          <div><dt>Trabajador</dt><dd>${esc(r.nombre_trabajador)}</dd></div>
          <div><dt>Documentos</dt><dd>${det.lineas.length}</dd></div>
          <div><dt>Total gastos</dt><dd>${clp(r.total_gastos)}</dd></div>
          <div><dt>Abonos</dt><dd>${clp(r.total_abonos)}</dd></div>
          <div class="fuerte"><dt>${etiquetaSaldo(r.saldo)}</dt><dd>${clp(Math.abs(r.saldo))}</dd></div>
        </dl>
        ${cuerpo}
        <p class="error-form" role="alert" hidden></p>
      </form>`,
    pie: `
      <span class="espaciador"></span>
      <button type="button" class="btn btn-secundario" data-cerrar>Cancelar</button>
      <button type="submit" form="form-revision" class="btn ${peligro ? 'btn-peligro' : 'btn-primario'}">${boton}</button>`,
    cerrarConFondo: false
  });
  const form = m.el.querySelector('form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    limpiarErrores(form);
    const d = datos(form);
    const error = validar ? validar(d) : null;
    if (error) return mostrarError(form, error[1], error[0]);
    const btn = m.el.querySelector('[type=submit]');
    cargando(btn, true);
    try {
      const nuevo = await api(accion, { id: r.id, ...d });
      m.cerrar();
      alGuardar(nuevo);
      toast(exito);
    } catch (err) {
      cargando(btn, false);
      mostrarError(form, err.message, err.extra?.campo);
    }
  });
  return m;
}

function formAprobar(det, alGuardar) {
  modalRevision(det, alGuardar, {
    titulo: `Aprobar rendición N° ${det.rendicion.n_rendicion}`,
    cuerpo: `
      <label class="campo"><span>Comentario <small class="sutil">(opcional)</small></span>
        <textarea name="comentario" rows="2" maxlength="500"></textarea>
      </label>`,
    boton: `${icono('check')} Aprobar`,
    accion: 'rend.aprobar',
    datos: (form) => ({ comentario: form.comentario.value.trim() }),
    exito: 'Rendición aprobada.'
  });
}

function formRechazar(det, alGuardar) {
  const m = modalRevision(det, alGuardar, {
    titulo: `Rechazar rendición N° ${det.rendicion.n_rendicion}`,
    cuerpo: `
      <label class="campo"><span>Observación <small class="sutil">(obligatoria)</small></span>
        <textarea name="observacion" rows="3" maxlength="500" required placeholder="Qué debe corregir el trabajador. Ej.: falta la foto de la boleta N° 123."></textarea>
        <small class="ayuda">La rendición vuelve al trabajador con esta observación; la corrige y la reenvía.</small>
      </label>`,
    boton: `${icono('cerrar')} Rechazar`,
    peligro: true,
    accion: 'rend.rechazar',
    datos: (form) => ({ observacion: form.observacion.value.trim() }),
    validar: (d) => (d.observacion.length < 5 ? ['observacion', 'Escribe la observación: qué debe corregir el trabajador.'] : null),
    exito: 'Rendición rechazada. Volvió al trabajador con tu observación.'
  });
  requestAnimationFrame(() => m.el.querySelector('[name=observacion]')?.focus());
}

function formPagar(det, alGuardar) {
  modalRevision(det, alGuardar, {
    titulo: `Pagar rendición N° ${det.rendicion.n_rendicion}`,
    cuerpo: `
      <dl class="resumen-envio"><div class="datos-ancho"><dt>Cuenta</dt><dd>${esc(det.rendicion.cuenta_bancaria || 'Sin cuenta registrada')}</dd></div></dl>
      <label class="campo"><span>Fecha de pago</span>
        <input type="date" name="fecha_pago" value="${hoyIso()}" max="${hoyIso()}" required>
      </label>`,
    boton: `${icono('dinero')} Marcar como pagada`,
    accion: 'rend.pagar',
    datos: (form) => ({ fecha_pago: form.fecha_pago.value }),
    validar: (d) => (!d.fecha_pago ? ['fecha_pago', 'Ingresa la fecha de pago.'] : d.fecha_pago > hoyIso() ? ['fecha_pago', 'La fecha de pago no puede ser futura.'] : null),
    exito: 'Rendición marcada como pagada.'
  });
}
