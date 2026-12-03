/**
 * app.js — Arranque, enrutador por hash y barra superior.
 */
import { estado, tieneRol, actualizarUsuario } from './estado.js';
import { api } from './api.js';
import { vistaLogin, vistaCambiarPin, cerrarSesion } from './auth.js';
import { vistaListaRendiciones, vistaRendicion } from './rendicion.js';
import { vistaUsuarios } from './admin.js';
import { esc, iniciales, icono, toast } from './utils.js';

const RUTAS = [
  { patron: /^#\/login$/, vista: vistaLogin, publica: true },
  { patron: /^#\/cambiar-pin$/, vista: vistaCambiarPin },
  { patron: /^#\/rendiciones$/, vista: vistaListaRendiciones },
  { patron: /^#\/rendicion\/([\w-]+)$/, vista: vistaRendicion },
  { patron: /^#\/admin\/usuarios$/, vista: vistaUsuarios, rol: 'admin' }
];

let navegacion = 0;

async function navegar() {
  const id = ++navegacion;
  const hash = location.hash;
  const s = estado.sesion;

  if (!s) {
    if (hash !== '#/login') return location.replace('#/login');
  } else if (s.usuario.debe_cambiar_pin) {
    if (hash !== '#/cambiar-pin') return location.replace('#/cambiar-pin');
  } else if (!hash || hash === '#/' || hash === '#/login') {
    return location.replace('#/rendiciones');
  }

  let ruta = null;
  let params = [];
  for (const r of RUTAS) {
    const m = r.patron.exec(hash);
    if (m) {
      ruta = r;
      params = m.slice(1);
      break;
    }
  }
  if (!ruta || (ruta.rol && !tieneRol(ruta.rol))) return location.replace('#/rendiciones');

  pintarBarra(ruta.publica);
  const app = document.getElementById('app');
  const raiz = document.createElement('div');
  raiz.className = 'vista';
  app.replaceChildren(raiz);
  window.scrollTo(0, 0);
  const ctx = { esVigente: () => id === navegacion };
  try {
    await ruta.vista(raiz, ctx, ...params);
  } catch (e) {
    if (!ctx.esVigente() || e.codigo === 'SESION_EXPIRADA') return;
    raiz.innerHTML = `
      <div class="vacio">
        ${icono('alerta', 'icono-grande')}
        <p>${esc(e.message || 'Ocurrió un error.')}</p>
        <button type="button" class="btn btn-secundario" id="reintentar">Reintentar</button>
      </div>`;
    raiz.querySelector('#reintentar').addEventListener('click', navegar);
  }
}

function pintarBarra(oculta) {
  const barra = document.getElementById('barra');
  barra.hidden = oculta || !estado.sesion;
  if (barra.hidden) return;
  const u = estado.sesion.usuario;
  barra.innerHTML = `
    <div class="barra-interior">
      <a class="barra-logo" href="#/rendiciones" aria-label="Inicio">
        <img src="img/logo-yuval.png" alt="Yuval SpA" width="83" height="34">
        <span class="barra-titulo">Rendiciones</span>
      </a>
      <div class="menu-usuario">
        <button type="button" class="avatar" id="btn-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Menú de ${esc(u.nombre)}">
          ${esc(iniciales(u.nombre))}
        </button>
        <div class="menu" id="menu" role="menu" hidden>
          <div class="menu-cab"><strong>${esc(u.nombre)}</strong><span>${esc(u.roles.join(' · '))}</span></div>
          <a role="menuitem" href="#/rendiciones">Mis rendiciones</a>
          ${tieneRol('admin') ? '<a role="menuitem" href="#/admin/usuarios">Usuarios</a>' : ''}
          ${u.debe_cambiar_pin ? '' : '<a role="menuitem" href="#/cambiar-pin">Cambiar PIN</a>'}
          <button type="button" role="menuitem" id="btn-salir">Cerrar sesión</button>
        </div>
      </div>
    </div>`;
  barra.querySelector('#btn-menu').addEventListener('click', () => alternarMenu());
  barra.querySelector('#menu').addEventListener('click', () => alternarMenu(false));
  barra.querySelector('#btn-salir').addEventListener('click', cerrarSesion);
}

function alternarMenu(abrir) {
  const menu = document.getElementById('menu');
  if (!menu) return;
  const abierto = abrir ?? menu.hidden;
  menu.hidden = !abierto;
  document.getElementById('btn-menu')?.setAttribute('aria-expanded', String(abierto));
}

// Cierra el menú de usuario al tocar fuera de él o con Escape.
document.addEventListener('click', (e) => {
  if (!e.target.closest('.menu-usuario')) alternarMenu(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') alternarMenu(false);
});

window.addEventListener('hashchange', navegar);
window.addEventListener('sesion-expirada', () => {
  toast('Tu sesión expiró. Ingresa nuevamente.', 'error');
  location.hash = '#/login';
});

// Al abrir la app con sesión guardada, refresca roles y estado del PIN en segundo plano.
if (estado.sesion) {
  api('auth.yo')
    .then((r) => {
      const antes = JSON.stringify(estado.sesion.usuario);
      actualizarUsuario(r.usuario);
      if (antes !== JSON.stringify(r.usuario)) navegar();
    })
    .catch(() => { /* sin conexión o sesión expirada: se maneja en api() */ });
}

if ('serviceWorker' in navigator && !window.CONFIG.MODO_LOCAL) {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Service worker no registrado', e));
}

navegar();
