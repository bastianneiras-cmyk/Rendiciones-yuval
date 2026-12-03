/**
 * exportar.js — Exportación de documentos para contabilidad (admin, Fase 4).
 *
 * El servidor entrega las líneas filtradas ("export.lineas"); aquí se arma un CSV que Excel abre
 * directo: separador ";" y UTF-8 con BOM, como lo espera Excel en español de Chile.
 * Trae RUT emisor, tipo DTE, folio, fecha y monto para cruzar con el Registro de Compras (RCV) del SII.
 */
import { api } from './api.js';
import { esc, clp, formatoRut, hoyIso, icono, toast, cargando, mostrarError, limpiarErrores } from './utils.js';

const ESTADOS_EXPORTABLES = ['Enviada', 'Aprobada', 'Pagada', 'Rechazada'];
const PLURAL = { Enviada: 'Enviadas', Aprobada: 'Aprobadas', Pagada: 'Pagadas', Rechazada: 'Rechazadas' };

/** [campo, encabezado, formato]. formato: txt (texto), fecha (dd-mm-aaaa), num (entero), bool (SÍ/NO). */
const COLUMNAS = [
  ['n_rendicion', 'N° rendición', 'num'],
  ['estado', 'Estado', 'txt'],
  ['rut_trabajador', 'RUT trabajador', 'txt'],
  ['nombre_trabajador', 'Trabajador', 'txt'],
  ['fecha_rendicion', 'Fecha rendición', 'fecha'],
  ['fecha_aprobacion', 'Fecha aprobación', 'fecha'],
  ['fecha_pago', 'Fecha pago', 'fecha'],
  ['linea', 'N° documento en la rendición', 'num'],
  ['fecha_doc', 'Fecha documento', 'fecha'],
  ['tipo', 'Tipo', 'txt'],
  ['tipo_dte', 'Tipo DTE', 'txt'],
  ['folio', 'Folio', 'txt'],
  ['rut_emisor', 'RUT emisor', 'txt'],
  ['proveedor', 'Proveedor', 'txt'],
  ['rut_receptor', 'RUT receptor', 'txt'],
  ['descripcion', 'Descripción', 'txt'],
  ['observaciones', 'Observaciones', 'txt'],
  ['n_operacion', 'N° operación', 'txt'],
  ['monto', 'Monto', 'num'],
  ['suma_al_total', 'Suma al total', 'bool'],
  ['sin_respaldo_sii', 'Sin respaldo SII (S/R)', 'bool'],
  ['marcada_revision', 'Marcado para revisión', 'bool']
];

/** Valor de una celda del CSV, entre comillas si hace falta. Textos que parten con = + - @ no se interpretan como fórmula. */
function celdaCsv(valor, formato) {
  let s;
  if (formato === 'bool') s = valor ? 'SÍ' : 'NO';
  else if (formato === 'fecha') {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(valor || ''));
    s = m ? `${m[3]}-${m[2]}-${m[1]}` : '';
  } else if (formato === 'num') s = valor === null || valor === undefined || valor === '' ? '' : String(Math.round(Number(valor)));
  else {
    s = String(valor ?? '');
    if (/^[=+\-@]/.test(s)) s = "'" + s;
  }
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function armarCsv(filas) {
  const lineas = [COLUMNAS.map((c) => celdaCsv(c[1], 'txt')).join(';')];
  filas.forEach((f) => lineas.push(COLUMNAS.map(([campo, , formato]) => celdaCsv(f[campo], formato)).join(';')));
  return '﻿' + lineas.join('\r\n') + '\r\n';
}

function descargar(texto, nombre) {
  const url = URL.createObjectURL(new Blob([texto], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Primer y último día de un mes ('yyyy-mm-dd'), desplazado n meses desde el actual. */
function rangoMes(desplazamiento) {
  const [a, m] = hoyIso().split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1 + desplazamiento, 1));
  const fin = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
  const iso = (x) => x.toISOString().slice(0, 10);
  return [iso(d), iso(fin) > hoyIso() ? hoyIso() : iso(fin)];
}

export async function vistaExportar(raiz, ctx) {
  const hoy = hoyIso();
  raiz.innerHTML = `
    <a class="volver" href="#/revisar">${icono('atras')} Revisar rendiciones</a>
    <div class="encabezado-vista"><h1>Exportar documentos</h1></div>
    <p class="sutil texto-chico">Descarga un archivo CSV que se abre en Excel, con un documento (boleta, factura, peaje, voucher) por fila. Sirve para contabilidad y para cruzar con el Registro de Compras del SII.</p>
    <form id="form-exportar" class="tarjeta form-exportar" novalidate>
      <fieldset class="campo">
        <legend>Estado de la rendición</legend>
        <div class="checks-fila">
          ${ESTADOS_EXPORTABLES.map((e) => `
            <label class="check"><input type="checkbox" name="estado" value="${e}" ${e === 'Aprobada' || e === 'Pagada' ? 'checked' : ''}><span>${PLURAL[e]}</span></label>`).join('')}
        </div>
      </fieldset>
      <label class="campo"><span>Trabajador</span>
        <select name="rut"><option value="">Todos</option></select>
      </label>
      <fieldset class="campo">
        <legend>Fecha del documento</legend>
        <div class="rango-rapido">
          <button type="button" class="filtro" data-rango="0">Este mes</button>
          <button type="button" class="filtro" data-rango="-1">Mes anterior</button>
          <button type="button" class="filtro activo" data-rango="todo">Todo</button>
        </div>
        <div class="grid-2">
          <label class="campo"><span>Desde</span><input type="date" name="desde" max="${hoy}"></label>
          <label class="campo"><span>Hasta</span><input type="date" name="hasta" max="${hoy}"></label>
        </div>
      </fieldset>
      <p class="error-form" role="alert" hidden></p>
      <button type="submit" class="btn btn-primario btn-bloque btn-grande">${icono('descarga')} Descargar CSV</button>
    </form>
    <div id="resultado-export" aria-live="polite"></div>`;

  const form = raiz.querySelector('form');
  const resultado = raiz.querySelector('#resultado-export');
  const marcarRango = (activo) => {
    form.querySelectorAll('[data-rango]').forEach((b) => b.classList.toggle('activo', b === activo));
  };
  form.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rango]');
    if (!b) return;
    const [desde, hasta] = b.dataset.rango === 'todo' ? ['', ''] : rangoMes(Number(b.dataset.rango));
    form.desde.value = desde;
    form.hasta.value = hasta;
    marcarRango(b);
  });
  form.addEventListener('input', (e) => {
    if (e.target.name === 'desde' || e.target.name === 'hasta') marcarRango(null);
  });

  // Trabajadores con rendiciones (para el filtro)
  api('rend.listarTodas')
    .then((lista) => {
      if (!ctx.esVigente()) return;
      const porRut = new Map();
      lista.forEach((r) => { if (!porRut.has(r.rut_trabajador)) porRut.set(r.rut_trabajador, r.nombre_trabajador); });
      const opciones = [...porRut.entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1]), 'es'));
      form.rut.insertAdjacentHTML('beforeend', opciones
        .map(([rut, nombre]) => `<option value="${esc(rut)}">${esc(nombre)} · ${esc(formatoRut(rut))}</option>`).join(''));
    })
    .catch(() => { /* sin lista: se exporta con "Todos" */ });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    limpiarErrores(form);
    const estados = [...form.querySelectorAll('[name=estado]:checked')].map((c) => c.value);
    const d = { estados, rut: form.rut.value, desde: form.desde.value, hasta: form.hasta.value };
    if (!estados.length) return mostrarError(form, 'Elige al menos un estado.');
    if (d.desde && d.hasta && d.desde > d.hasta) return mostrarError(form, 'La fecha "desde" no puede ser posterior a "hasta".', 'desde');
    const btn = form.querySelector('[type=submit]');
    cargando(btn, true);
    try {
      const res = await api('export.lineas', d, { tiempoMaximo: 120000 });
      if (!ctx.esVigente()) return;
      if (!res.filas.length) {
        resultado.innerHTML = `<p class="aviso aviso-info">${icono('info')}<span>No hay documentos con esos filtros.</span></p>`;
        return;
      }
      const nombre = `documentos_rendiciones_${hoyIso()}.csv`;
      descargar(armarCsv(res.filas), nombre);
      const nRend = new Set(res.filas.map((f) => f.n_rendicion)).size;
      resultado.innerHTML = `
        <p class="aviso aviso-ok">${icono('check')}<span><strong>${esc(nombre)}</strong><br>
          ${res.filas.length} ${res.filas.length === 1 ? 'documento' : 'documentos'} de ${nRend} ${nRend === 1 ? 'rendición' : 'rendiciones'} · total ${clp(res.total)}
          <span class="sutil">(sin los vouchers que son el mismo gasto de una factura o boleta)</span></span></p>`;
      toast('Archivo descargado.');
    } catch (err) {
      mostrarError(form, err.message, err.extra?.campo);
    } finally {
      cargando(btn, false);
    }
  });
}
