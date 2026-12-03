/**
 * app.js — Arranque, enrutador por hash, barra superior y barra de navegación inferior.
 *
 * Inicio (#/rendiciones): panel central "Mis rendiciones" con sus estados.
 * Barra inferior: [admin: "Revisar" (submenú por estado)] · botón circular "+" (nueva rendición) ·
 * [admin: "Usuarios"] · "Cuenta" (cambiar PIN, cerrar sesión).
 */
import { estado, tieneRol, actualizarUsuario } from './estado.js';
import { api } from './api.js';
import { vistaLogin, vistaCambiarPin, cerrarSesion } from './auth.js';
import { vistaListaRendiciones, vistaRevisar, vistaRendicion, nuevaRendicion, conteosPorEstado, cargarConteos, ESTADOS_REND } from './rendicion.js';
import { vistaUsuarios } from './admin.js';
import { vistaExportar } from './exportar.js';
import { esc, iniciales, icono, toast } from './utils.js';

const RUTAS = [
  { patron: /^#\/login$/, vista: vistaLogin, publica: true },
  { patron: /^#\/cambiar-pin$/, vista: vistaCambiarPin },
  { patron: /^#\/rendiciones(?:\/(\w+))?$/, vista: vistaListaRendiciones },
  { patron: /^#\/revisar(?:\/(\w+))?$/, vista: vistaRevisar, rol: 'admin', seccion: 'revisar' },
  { patron: /^#\/exportar$/, vista: vistaExportar, rol: 'admin', seccion: 'revisar' },
  { patron: /^#\/rendicion\/([\w-]+)$/, vista: vistaRendicion },
  { patron: /^#\/admin\/usuarios$/, vista: vistaUsuarios, rol: 'admin', seccion: 'usuarios' }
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
  pintarNav(ruta.publica || hash === '#/cambiar-pin' && s?.usuario.debe_cambiar_pin, ruta.seccion);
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
      <a class="barra-inicio" href="#/rendiciones">${icono('casa')}<span>Inicio</span></a>
      <span class="avatar avatar-chico" title="${esc(u.nombre)}" aria-hidden="true">${esc(iniciales(u.nombre))}</span>
    </div>`;
}

/* ============================================================
 * Barra de navegación inferior
 * ============================================================ */

let seccionActual = '';

function pintarNav(oculta, seccion) {
  const nav = document.getElementById('nav');
  seccionActual = seccion || '';
  const mostrar = !oculta && !!estado.sesion;
  nav.hidden = !mostrar;
  document.body.classList.toggle('con-nav', mostrar);
  if (!mostrar) return;
  const admin = tieneRol('admin');
  const item = (id, ico, texto, extra = '') => `
    <button type="button" class="nav-item ${seccionActual === id ? 'activo' : ''}" data-nav="${id}" ${extra}>
      ${icono(ico)}<span>${texto}</span>
    </button>`;
  // "Mis rendiciones" vive en el panel central (inicio); la barra deja el "+" siempre al centro.
  nav.innerHTML = `
    <div class="nav-interior">
      <div class="nav-lado">
        ${admin ? item('revisar', 'check', 'Revisar', 'aria-haspopup="menu" aria-expanded="false"') : ''}
      </div>
      <div class="nav-centro">
        <button type="button" class="nav-mas" data-nav="nueva" aria-label="Nueva rendición">${icono('mas')}</button>
      </div>
      <div class="nav-lado">
        ${admin ? item('usuarios', 'usuarios', 'Usuarios') : ''}
        ${item('cuenta', 'usuario', 'Cuenta', 'aria-haspopup="menu" aria-expanded="false"')}
      </div>
    </div>
    <div class="submenu" id="submenu" role="menu" hidden></div>`;
}

/** Abre el submenú de una sección de la barra inferior (estados o cuenta). */
function abrirSubmenu(id, boton) {
  const sub = document.getElementById('submenu');
  if (!sub.hidden && sub.dataset.de === id) return cerrarSubmenu();
  cerrarSubmenu();
  const u = estado.sesion.usuario;
  const enlace = (href, texto, n, activo) => `
    <a role="menuitem" href="${href}" class="${activo ? 'activo' : ''}">
      <span>${texto}</span>${n !== undefined && n !== null ? `<span class="submenu-n">${n}</span>` : ''}
    </a>`;
  const actual = location.hash;
  if (id === 'revisar') {
    const base = '#/revisar';
    const clave = 'todas';
    const cuenta = conteosPorEstado(clave);
    // Sin conteo aún: se pide y, si el submenú sigue abierto, se vuelve a pintar con los números
    if (!cuenta) {
      cargarConteos(clave)
        .then(() => {
          const s = document.getElementById('submenu');
          if (s && !s.hidden && s.dataset.de === id) {
            s.hidden = true;
            abrirSubmenu(id, boton);
          }
        })
        .catch(() => { /* sin números: el submenú igual funciona */ });
    }
    const estados = ESTADOS_REND.filter((e) => e !== 'Borrador');
    const todas = `${base}/Todas`;
    sub.innerHTML = `
      <div class="submenu-cab">Revisar rendiciones</div>
      ${estados.map((e) => {
        const href = `${base}/${e}`;
        const texto = e === 'Enviada' ? 'Por revisar (Enviadas)' : e + 's';
        return enlace(href, texto, cuenta ? cuenta[e] || 0 : null, actual === href || (e === 'Enviada' && actual === base));
      }).join('')}
      ${enlace(todas, 'Todas', cuenta ? cuenta.Todas : null, actual === todas)}
      <a role="menuitem" href="#/exportar" class="submenu-extra ${actual === '#/exportar' ? 'activo' : ''}">
        <span>${icono('descarga')} Exportar a Excel</span>
      </a>`;
  } else if (id === 'cuenta') {
    sub.innerHTML = `
      <div class="submenu-cab"><strong>${esc(u.nombre)}</strong><span>${esc(u.roles.join(' · '))}</span></div>
      ${u.debe_cambiar_pin ? '' : '<a role="menuitem" href="#/cambiar-pin"><span>Cambiar PIN</span></a>'}
      <button type="button" role="menuitem" data-salir><span>Cerrar sesión</span></button>`;
    sub.querySelector('[data-salir]').addEventListener('click', cerrarSesion);
  }
  sub.dataset.de = id;
  sub.classList.toggle('submenu-derecha', id === 'cuenta');
  // Se ubica sobre el botón que lo abrió
  const r = boton.getBoundingClientRect();
  const navR = document.getElementById('nav').getBoundingClientRect();
  sub.style.setProperty('--x', `${Math.round(r.left + r.width / 2 - navR.left)}px`);
  sub.hidden = false;
  boton.setAttribute('aria-expanded', 'true');
  sub.querySelector('a, button')?.focus({ preventScroll: true });
}

function cerrarSubmenu() {
  const sub = document.getElementById('submenu');
  if (!sub || sub.hidden) return;
  sub.hidden = true;
  document.querySelectorAll('.nav-item[aria-expanded="true"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
}

document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-nav]');
  if (btn) {
    const id = btn.dataset.nav;
    if (id === 'nueva') {
      cerrarSubmenu();
      nuevaRendicion(btn);
    } else if (id === 'usuarios') {
      cerrarSubmenu();
      location.hash = '#/admin/usuarios';
    } else {
      abrirSubmenu(id, btn);
    }
    return;
  }
  // Tocar una opción o fuera del submenú lo cierra
  if (!e.target.closest('.submenu') || e.target.closest('a, button')) cerrarSubmenu();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') cerrarSubmenu();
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
