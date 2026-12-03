/**
 * rendicion.js — Vistas del trabajador: lista de rendiciones, detalle,
 * documentos (líneas), abonos y envío con firma.
 */
import { api } from './api.js';
import { estado } from './estado.js';
import {
  esc, clp, fecha, fechaHora, hoyIso, chipEstado, toast, abrirModal, confirmar, cargando,
  mostrarError, limpiarErrores, conectarMonto, conectarRut, validarRut, formatoRut, normalizarRut,
  soloDigitos, formatoMiles, icono, TIPOS_DOC
} from './utils.js';
import { crearPadFirma } from './firma.js';
import { elegirArchivo, prepararArchivo, leerTimbre, interpretarTed } from './captura.js';

const EDITABLES = ['Borrador', 'Observada'];
const MONTO_MAXIMO = 5000000; // referencial; el servidor aplica el valor de CONFIG
const RUT_EMPRESA = '77282915-9';
/** Campos del formulario que pueden venir del timbre o de la IA. */
const CAMPOS_LECTURA = ['tipo', 'fecha_doc', 'monto', 'folio', 'rut_emisor', 'proveedor', 'descripcion', 'n_operacion'];

/* ============================================================
 * Lista de rendiciones
 * ============================================================ */

export async function vistaListaRendiciones(raiz, ctx) {
  raiz.innerHTML = `
    <div class="encabezado-vista">
      <h1>Mis rendiciones</h1>
      <button type="button" class="btn btn-primario" data-nueva>${icono('mas')} Nueva</button>
    </div>
    <div id="lista">${esqueleto(3)}</div>`;
  raiz.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-nueva]');
    if (btn) nuevaRendicion(btn);
  });

  const lista = await api('rend.listarMias');
  if (!ctx.esVigente()) return;
  const cont = raiz.querySelector('#lista');
  if (!lista.length) {
    cont.innerHTML = `
      <div class="vacio">
        ${icono('documento', 'icono-grande')}
        <p><strong>Aún no tienes rendiciones.</strong><br>Crea una y agrega tus boletas, facturas, peajes y vouchers.</p>
        <button type="button" class="btn btn-primario" data-nueva>${icono('mas')} Crear mi primera rendición</button>
      </div>`;
    return;
  }
  cont.innerHTML = `<ul class="lista-rend">${lista.map(tarjetaRendicion).join('')}</ul>`;
}

async function nuevaRendicion(btn) {
  cargando(btn, true);
  try {
    const d = await api('rend.crear');
    if (d.reutilizada) toast(`Abrimos tu rendición N° ${d.rendicion.n_rendicion}, que estaba vacía.`);
    location.hash = '#/rendicion/' + d.rendicion.id;
  } catch (err) {
    cargando(btn, false);
    toast(err.message, 'error');
  }
}

function tarjetaRendicion(r) {
  const n = r.n_lineas || 0;
  return `
    <li>
      <a class="tarjeta tarjeta-rend" href="#/rendicion/${esc(r.id)}">
        <div class="tr-fila">
          <span class="tr-numero">N° ${esc(r.n_rendicion)}</span>
          ${chipEstado(r.estado)}
        </div>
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

function htmlDetalle({ rendicion: r, lineas, abonos }) {
  const editable = esEditable(r);
  const nSR = lineas.filter((l) => l.tipo === 'S/R').length;
  return `
    <a class="volver" href="#/rendiciones">${icono('atras')} Mis rendiciones</a>

    <section class="tarjeta cab-rend">
      <div class="cab-rend-top">
        <div>
          <p class="sobretitulo">Rendición de gastos</p>
          <h1 class="cab-numero">N° ${esc(r.n_rendicion)}</h1>
        </div>
        ${chipEstado(r.estado)}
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
      </dl>
      ${r.comentario_revisor ? `<div class="aviso aviso-info"><strong>Comentario de revisión:</strong> ${esc(r.comentario_revisor)}</div>` : ''}
    </section>

    ${htmlResumen(r)}

    <section class="seccion">
      <div class="seccion-cab">
        <h2>Documentos <span class="contador">${lineas.length}</span></h2>
        ${editable && lineas.length ? `<button type="button" class="btn btn-secundario btn-chico" data-accion="nueva-linea">${icono('mas')} Agregar</button>` : ''}
      </div>
      ${lineas.length
        ? `<ul class="items">${lineas.map((l) => itemLinea(l, editable)).join('')}</ul>`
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

    ${editable
      ? `<div class="barra-accion">
           <button type="button" class="btn btn-primario btn-bloque btn-grande" data-accion="enviar" ${lineas.length ? '' : 'disabled'}>
             ${icono('enviar')} Enviar rendición
           </button>
           ${lineas.length ? '' : '<p class="ayuda centrado">Agrega al menos un documento para enviar.</p>'}
         </div>`
      : `<p class="aviso aviso-info">${esc(textoEstado(r))}</p>`}`;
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
    case 'Enviada': return 'Rendición enviada. Control de Gestión la revisará; te avisaremos si hay observaciones.';
    case 'Aprobada': return 'Rendición aprobada. Queda pendiente el pago.';
    case 'Pagada': return 'Rendición pagada' + (r.fecha_pago ? ` el ${fecha(r.fecha_pago)}.` : '.');
    case 'Rechazada': return 'Rendición rechazada. Revisa el comentario de revisión.';
    default: return 'Esta rendición no se puede modificar.';
  }
}

function claseTipo(tipo) {
  return tipo === 'S/R' ? 'sr' : String(tipo).toLowerCase();
}

function itemLinea(l, editable) {
  const etiqueta = editable ? 'button' : 'div';
  const sub = [l.descripcion, l.movil_patente].filter(Boolean).join(' · ');
  const meta = [fecha(l.fecha_doc), l.folio ? `N° ${l.folio}` : '', l.tipo === 'S/R' ? 'Sin respaldo SII' : '']
    .filter(Boolean).join(' · ');
  return `
    <li>
      <${etiqueta} class="item" ${editable ? `type="button" data-accion="editar-linea" data-id="${esc(l.id)}"` : ''}>
        <span class="badge badge-${claseTipo(l.tipo)}">${esc(l.tipo)}</span>
        <span class="item-cuerpo">
          <span class="item-titulo">${esc(l.proveedor)}</span>
          <span class="item-sub">${esc(sub)}</span>
          <span class="item-meta">${l.foto_file_id ? `<span class="item-adjunto" title="Con respaldo">${icono('clip')}</span>` : ''}${esc(meta)}</span>
        </span>
        <span class="item-monto">${clp(l.monto)}</span>
        ${!editable && l.foto_file_id
          ? `<button type="button" class="btn-icono item-ver" data-accion="ver-respaldo" data-id="${esc(l.id)}" aria-label="Ver respaldo">${icono('ojo')}</button>`
          : ''}
      </${etiqueta}>
    </li>`;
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
        <span>Móvil o patente <small class="sutil">(opcional)</small></span>
        <input name="movil_patente" class="mayus" autocapitalize="characters" maxlength="30" placeholder="Ej.: MOVIL 131 o ABCD12">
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
    movil_patente: txt('movil_patente').toUpperCase(),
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
    const subida = api('foto.subir', { rendicion_id: r.id, archivo: p.dataUrl, leer_ia: false });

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
    form.movil_patente.value = d.movil_patente || '';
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
      toast(esNueva ? 'Documento agregado.' : 'Documento actualizado.');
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
