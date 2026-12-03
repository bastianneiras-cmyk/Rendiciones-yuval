/**
 * auth.js — Ingreso con RUT + PIN, cambio de PIN y cierre de sesión.
 */
import { api } from './api.js';
import { estado, guardarSesion, borrarSesion, actualizarUsuario } from './estado.js';
import { esc, cargando, mostrarError, limpiarErrores, conectarRut, validarRut, normalizarRut, toast } from './utils.js';

export async function vistaLogin(raiz) {
  raiz.innerHTML = `
    <div class="login">
      <div class="login-marca">
        <img src="img/logo-yuval.png" alt="Yuval SpA" width="220" height="90">
        <h1>Rendición de gastos</h1>
        <p class="sutil">Inversiones Yuval SpA</p>
      </div>
      <form class="tarjeta login-form" novalidate>
        <label class="campo">
          <span>RUT</span>
          <input name="rut" inputmode="text" autocomplete="username" class="mayus" autocapitalize="characters"
                 placeholder="12.345.678-9" required>
        </label>
        <label class="campo">
          <span>PIN</span>
          <input name="pin" type="password" inputmode="numeric" autocomplete="current-password"
                 maxlength="6" pattern="[0-9]*" placeholder="••••" required>
        </label>
        <p class="error-form" role="alert" hidden></p>
        <button type="submit" class="btn btn-primario btn-bloque">Ingresar</button>
        <p class="ayuda centrado">¿Olvidaste tu PIN? Pide a Control de Gestión que lo restablezca.</p>
      </form>
    </div>`;

  const form = raiz.querySelector('form');
  conectarRut(form.rut);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    limpiarErrores(form);
    const rut = form.rut.value.trim();
    const pin = form.pin.value.trim();
    if (!validarRut(rut)) return mostrarError(form, 'Revisa tu RUT: el dígito verificador no coincide.', 'rut');
    if (!/^\d{4,6}$/.test(pin)) return mostrarError(form, 'El PIN tiene entre 4 y 6 dígitos.', 'pin');
    const btn = form.querySelector('[type=submit]');
    cargando(btn, true);
    try {
      const r = await api('auth.login', { rut: normalizarRut(rut), pin });
      guardarSesion({ token: r.token, usuario: r.usuario });
      location.hash = r.usuario.debe_cambiar_pin ? '#/cambiar-pin' : '#/rendiciones';
    } catch (err) {
      cargando(btn, false);
      form.pin.value = '';
      mostrarError(form, err.message, err.extra?.campo || 'pin');
    }
  });
}

export async function vistaCambiarPin(raiz) {
  const forzado = !!estado.sesion?.usuario?.debe_cambiar_pin;
  raiz.innerHTML = `
    <div class="angosta">
      ${forzado ? '' : '<a class="volver" href="#/rendiciones">‹ Mis rendiciones</a>'}
      <h1>${forzado ? 'Crea tu PIN personal' : 'Cambiar PIN'}</h1>
      <p class="sutil">${forzado
        ? `Hola ${esc(nombrePropio(estado.sesion.usuario.nombre.split(' ')[0]))}. Por seguridad, reemplaza el PIN temporal por uno que solo tú conozcas.`
        : 'Usa entre 4 y 6 dígitos. No uses secuencias (1234), dígitos repetidos ni parte de tu RUT.'}</p>
      <form class="tarjeta" novalidate>
        <label class="campo">
          <span>${forzado ? 'PIN temporal' : 'PIN actual'}</span>
          <input name="pin_actual" type="password" inputmode="numeric" autocomplete="current-password" maxlength="6" required>
        </label>
        <label class="campo">
          <span>PIN nuevo</span>
          <input name="pin_nuevo" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6" required>
          <small class="ayuda">Entre 4 y 6 dígitos.</small>
        </label>
        <label class="campo">
          <span>Repite el PIN nuevo</span>
          <input name="pin_repetido" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6" required>
        </label>
        <p class="error-form" role="alert" hidden></p>
        <button type="submit" class="btn btn-primario btn-bloque">Guardar PIN</button>
        ${forzado ? '<button type="button" class="btn btn-texto btn-bloque" id="btn-salir-pin">Cerrar sesión</button>' : ''}
      </form>
    </div>`;

  const form = raiz.querySelector('form');
  raiz.querySelector('#btn-salir-pin')?.addEventListener('click', cerrarSesion);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    limpiarErrores(form);
    const datos = Object.fromEntries(new FormData(form));
    if (!/^\d{4,6}$/.test(datos.pin_nuevo)) return mostrarError(form, 'El PIN nuevo debe tener entre 4 y 6 dígitos.', 'pin_nuevo');
    if (datos.pin_nuevo !== datos.pin_repetido) return mostrarError(form, 'Los PIN nuevos no coinciden.', 'pin_repetido');
    const btn = form.querySelector('[type=submit]');
    cargando(btn, true);
    try {
      const r = await api('auth.cambiarPin', { pin_actual: datos.pin_actual, pin_nuevo: datos.pin_nuevo });
      actualizarUsuario(r.usuario);
      toast('PIN actualizado.');
      location.hash = '#/rendiciones';
    } catch (err) {
      cargando(btn, false);
      mostrarError(form, err.message, err.extra?.campo);
    }
  });
}

/** "BASTIÁN" → "Bastián" */
function nombrePropio(s) {
  const t = String(s || '').toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export async function cerrarSesion() {
  try {
    await api('auth.logout');
  } catch { /* si falla, igual se cierra en el dispositivo */ }
  borrarSesion();
  location.hash = '#/login';
}
