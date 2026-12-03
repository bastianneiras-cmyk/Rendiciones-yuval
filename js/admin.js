/**
 * admin.js — Administración de usuarios (rol admin): crear, editar, activar/desactivar
 * y restablecer PIN. Los datos bancarios solo los edita el admin (control antifraude).
 */
import { api } from './api.js';
import { estado } from './estado.js';
import {
  esc, formatoRut, validarRut, normalizarRut, conectarRut, toast, abrirModal, confirmar,
  cargando, mostrarError, limpiarErrores, icono, TIPOS_CUENTA, BANCOS
} from './utils.js';

const ROLES = [
  { codigo: 'trabajador', nombre: 'Trabajador', ayuda: 'Crea y envía sus rendiciones' },
  { codigo: 'revisor', nombre: 'Revisor', ayuda: 'Revisa, aprueba u observa' },
  { codigo: 'finanzas', nombre: 'Finanzas', ayuda: 'Marca rendiciones como pagadas' },
  { codigo: 'admin', nombre: 'Administrador', ayuda: 'Todo, incluida la gestión de usuarios' }
];
const REGIONES = ["O'HIGGINS", 'MAULE', 'ÑUBLE', 'BIOBÍO'];

export async function vistaUsuarios(raiz, ctx) {
  raiz.innerHTML = `
    <div class="encabezado-vista">
      <h1>Usuarios</h1>
      <button type="button" class="btn btn-primario" data-nuevo>${icono('mas')} Nuevo</button>
    </div>
    <input type="search" class="buscador" placeholder="Buscar por nombre o RUT" aria-label="Buscar usuario">
    <div id="lista"><div class="esqueleto">${'<div class="esq-bloque"></div>'.repeat(4)}</div></div>`;

  let usuarios = await api('usuarios.listar');
  if (!ctx.esVigente()) return;
  const buscador = raiz.querySelector('.buscador');
  const lista = raiz.querySelector('#lista');

  function pintar() {
    const q = buscador.value.trim().toUpperCase();
    const qRut = normalizarRut(q).replace('-', '');
    const filtrados = usuarios.filter((u) => !q || u.nombre.includes(q) || (qRut && u.rut.replace('-', '').includes(qRut)));
    lista.innerHTML = `
      <p class="sutil texto-chico">${filtrados.length} de ${usuarios.length} usuarios</p>
      <ul class="items">
        ${filtrados.map((u) => `
          <li>
            <button type="button" class="item" data-rut="${esc(u.rut)}">
              <span class="avatar avatar-chico">${esc(u.nombre.split(' ').slice(0, 2).map((p) => p[0]).join(''))}</span>
              <span class="item-cuerpo">
                <span class="item-titulo">${esc(u.nombre)}</span>
                <span class="item-meta">${esc(formatoRut(u.rut))}${u.region ? ' · ' + esc(u.region) : ''}</span>
                <span class="item-chips">
                  ${u.roles.map((r) => `<span class="chip chip-rol">${esc(r)}</span>`).join('')}
                  ${u.activo ? '' : '<span class="chip chip-rechazada">Inactivo</span>'}
                  ${u.debe_cambiar_pin ? '<span class="chip chip-observada">PIN temporal</span>' : ''}
                  ${!u.n_cuenta ? '<span class="chip chip-borrador">Sin cuenta</span>' : ''}
                </span>
              </span>
              ${icono('derecha', 'item-flecha')}
            </button>
          </li>`).join('')}
      </ul>`;
  }
  pintar();

  const alGuardar = (u) => {
    const i = usuarios.findIndex((x) => x.rut === u.rut);
    if (i >= 0) usuarios[i] = u;
    else usuarios = [...usuarios, u].sort((a, b) => a.nombre.localeCompare(b.nombre));
    pintar();
  };
  buscador.addEventListener('input', pintar);
  raiz.addEventListener('click', (e) => {
    if (e.target.closest('[data-nuevo]')) formUsuario(null, alGuardar);
    const item = e.target.closest('[data-rut]');
    if (item) formUsuario(usuarios.find((u) => u.rut === item.dataset.rut), alGuardar);
  });
}

function formUsuario(u, alGuardar) {
  const esNuevo = !u;
  const esYo = u && u.rut === estado.sesion.usuario.rut;
  const m = abrirModal({
    titulo: esNuevo ? 'Nuevo usuario' : 'Editar usuario',
    cuerpo: `
      <form id="form-usuario" novalidate>
        <label class="campo"><span>RUT</span>
          <input name="rut" class="mayus" autocapitalize="characters" autocomplete="off" maxlength="12" ${esNuevo ? '' : 'disabled'}>
        </label>
        <label class="campo"><span>Nombre completo</span>
          <input name="nombre" class="mayus" autocapitalize="characters" maxlength="80">
        </label>
        <div class="grid-2">
          <label class="campo"><span>Correo <small class="sutil">(opcional)</small></span>
            <input name="email" type="email" inputmode="email" autocomplete="off" maxlength="120">
          </label>
          <label class="campo"><span>Región</span>
            <input name="region" list="lista-regiones" class="mayus" autocapitalize="characters" maxlength="40">
            <datalist id="lista-regiones">${REGIONES.map((r) => `<option value="${esc(r)}">`).join('')}</datalist>
          </label>
        </div>
        <fieldset class="campo">
          <legend>Cuenta bancaria para pagos</legend>
          <div class="grid-2">
            <label class="campo"><span>Banco</span>
              <input name="banco" list="lista-bancos" class="mayus" autocapitalize="characters" maxlength="60">
              <datalist id="lista-bancos">${BANCOS.map((b) => `<option value="${esc(b)}">`).join('')}</datalist>
            </label>
            <label class="campo"><span>Tipo de cuenta</span>
              <select name="tipo_cuenta">
                <option value="">—</option>
                ${TIPOS_CUENTA.map((t) => `<option value="${t.codigo}">${t.nombre}</option>`).join('')}
              </select>
            </label>
          </div>
          <label class="campo"><span>N° de cuenta</span>
            <input name="n_cuenta" inputmode="numeric" autocomplete="off" maxlength="30">
          </label>
        </fieldset>
        <fieldset class="campo">
          <legend>Roles</legend>
          <div class="lista-checks">
            ${ROLES.map((r) => `
              <label class="check">
                <input type="checkbox" name="roles" value="${r.codigo}">
                <span><strong>${r.nombre}</strong> <small class="sutil">${r.ayuda}</small></span>
              </label>`).join('')}
          </div>
        </fieldset>
        ${esNuevo ? '' : `
          <label class="check">
            <input type="checkbox" name="activo" ${esYo ? 'disabled' : ''}>
            <span><strong>Usuario activo</strong> <small class="sutil">Si lo desactivas, pierde el acceso de inmediato.</small></span>
          </label>`}
        <p class="error-form" role="alert" hidden></p>
      </form>`,
    pie: `
      ${esNuevo ? '' : `<button type="button" class="btn btn-texto" data-reset>${icono('candado')} Restablecer PIN</button>`}
      <span class="espaciador"></span>
      <button type="button" class="btn btn-secundario" data-cerrar>Cancelar</button>
      <button type="submit" form="form-usuario" class="btn btn-primario">${esNuevo ? 'Crear' : 'Guardar'}</button>`,
    cerrarConFondo: false
  });
  const form = m.el.querySelector('form');
  const datos = u || { roles: ['trabajador'], activo: true };
  form.rut.value = datos.rut ? formatoRut(datos.rut) : '';
  form.nombre.value = datos.nombre || '';
  form.email.value = datos.email || '';
  form.region.value = datos.region || '';
  form.banco.value = datos.banco || '';
  form.tipo_cuenta.value = datos.tipo_cuenta || '';
  form.n_cuenta.value = datos.n_cuenta || '';
  form.querySelectorAll('[name=roles]').forEach((c) => { c.checked = datos.roles.includes(c.value); });
  if (form.activo) form.activo.checked = datos.activo !== false;
  conectarRut(form.rut);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    limpiarErrores(form);
    const f = new FormData(form);
    const d = {
      rut: esNuevo ? normalizarRut(f.get('rut')) : u.rut,
      rut_original: esNuevo ? null : u.rut,
      nombre: String(f.get('nombre') || '').trim().toUpperCase(),
      email: String(f.get('email') || '').trim(),
      region: String(f.get('region') || '').trim().toUpperCase(),
      banco: String(f.get('banco') || '').trim().toUpperCase(),
      tipo_cuenta: f.get('tipo_cuenta') || '',
      n_cuenta: String(f.get('n_cuenta') || '').trim(),
      roles: f.getAll('roles'),
      activo: form.activo ? form.activo.checked : true
    };
    if (esNuevo && !validarRut(d.rut)) return mostrarError(form, 'El RUT no es válido.', 'rut');
    if (d.nombre.length < 3) return mostrarError(form, 'Ingresa el nombre completo.', 'nombre');
    if (!d.roles.length) return mostrarError(form, 'Selecciona al menos un rol.', 'roles');
    const btn = m.el.querySelector('[type=submit]');
    cargando(btn, true);
    try {
      const r = await api('usuarios.guardar', d);
      m.cerrar();
      alGuardar(r.usuario);
      if (r.pin_temporal) mostrarPin(r.usuario, r.pin_temporal);
      else toast('Usuario actualizado.');
    } catch (err) {
      cargando(btn, false);
      mostrarError(form, err.message, err.extra?.campo);
    }
  });

  m.el.querySelector('[data-reset]')?.addEventListener('click', async (e) => {
    const ok = await confirmar(`Se generará un PIN temporal nuevo para ${u.nombre}. El PIN actual dejará de funcionar.`, {
      titulo: 'Restablecer PIN', aceptar: 'Restablecer'
    });
    if (!ok) return;
    const btn = e.target.closest('button');
    cargando(btn, true);
    try {
      const r = await api('usuarios.resetPin', { rut: u.rut });
      m.cerrar();
      alGuardar(r.usuario);
      mostrarPin(r.usuario, r.pin_temporal);
    } catch (err) {
      cargando(btn, false);
      toast(err.message, 'error');
    }
  });
}

function mostrarPin(usuario, pin) {
  abrirModal({
    titulo: 'PIN temporal',
    cuerpo: `
      <p>Entrega este PIN a <strong>${esc(usuario.nombre)}</strong> (${esc(formatoRut(usuario.rut))}).
         Deberá cambiarlo la primera vez que ingrese.</p>
      <p class="pin-grande" aria-label="PIN temporal">${esc(pin)}</p>
      <p class="ayuda">Por seguridad, este PIN no se vuelve a mostrar.</p>`,
    pie: '<span class="espaciador"></span><button type="button" class="btn btn-primario" data-cerrar>Listo</button>',
    cerrarConFondo: false
  });
}
