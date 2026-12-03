/**
 * app.js — Arranque, enrutador por hash y navegación.
 *
 * Celular: barra superior ("Inicio") y barra inferior.
 *   Inicio (#/rendiciones): panel central "Mis rendiciones" con sus estados.
 *   Barra inferior: [admin: "Revisar" (submenú por estado)] · botón circular "+" (nueva rendición) ·
 *   [admin: "Usuarios"] · "Cuenta" (cambiar PIN, cerrar sesión).
 * Escritorio (≥ 960 px): todo va en la barra lateral izquierda (se puede contraer a solo íconos).
 */
import { estado, tieneRol, actualizarUsuario } from './estado.js';
import { api } from './api.js';
import { vistaLogin, vistaCambiarPin, cerrarSesion } from './auth.js';
import { vistaListaRendiciones, vistaRevisar, vistaRendicion, nuevaRendicion, conteosPorEstado, cargarConteos, ESTADOS_REND } from './rendicion.js';
import { vistaUsuarios } from './admin.js';
import { vistaExportar } from './exportar.js';
import { esc, iniciales, icono, toast, esEscritorio, MEDIA_ESCRITORIO } from './utils.js';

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

  const sinNav = ruta.publica || (hash === '#/cambiar-pin' && s?.usuario.debe_cambiar_pin);
  pintarBarra(ruta.publica);
  pintarNav(sinNav, ruta.seccion);
  pintarLateral(sinNav);
  const app = document.getElementById('app');
  const raiz = document.createElement('div');
  raiz.className = 'vista';
  app.replaceChildren(raiz);
  window.scrollTo(0, 0);
  const ctx = { esVigente: () => id === navegacion };
  try {
    await ruta.vista(raiz, ctx, ...params);
    // Las listas actualizan los conteos por estado: se reflejan en la barra lateral
    if (ctx.esVigente()) llenarConteosLateral();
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

/* ============================================================
 * Barra lateral (escritorio). En el celular queda oculta por CSS.
 * ============================================================ */

const CLAVE_LATERAL = 'rend_lateral_contraida';
/** Plural de cada estado para los enlaces de la barra lateral. */
const PLURAL = { Borrador: 'Borradores', Enviada: 'Enviadas', Aprobada: 'Aprobadas', Pagada: 'Pagadas', Rechazada: 'Rechazadas' };
let ultimaCargaConteos = 0;
/** Contraída = solo íconos. Se recuerda entre visitas. */
let contraida = (() => {
  try {
    return localStorage.getItem(CLAVE_LATERAL) === '1';
  } catch {
    return false;
  }
})();
const lateralContraida = () => contraida;

function pintarLateral(oculta) {
  const lat = document.getElementById('lateral');
  const mostrar = !oculta && !!estado.sesion;
  lat.hidden = !mostrar;
  document.body.classList.toggle('con-lateral', mostrar);
  document.body.classList.toggle('lateral-contraida', mostrar && lateralContraida());
  if (!mostrar) return;
  const u = estado.sesion.usuario;
  const admin = tieneRol('admin');
  const actual = location.hash;

  const item = (href, ico, texto, activo, clase = '') => `
    <a class="lat-item ${clase} ${activo ? 'activo' : ''}" href="${href}" ${activo ? 'aria-current="page"' : ''} title="${esc(texto)}">
      ${icono(ico)}<span class="lat-texto">${esc(texto)}</span>
    </a>`;
  const estadoItem = (base, clave, est, texto) => {
    const href = `${base}/${est}`;
    const activo = actual === href || (base === '#/revisar' && est === 'Enviada' && actual === base);
    return `
      <a class="lat-sub ${activo ? 'activo' : ''}" href="${href}" ${activo ? 'aria-current="page"' : ''}>
        <span class="punto-estado punto-${est.toLowerCase()}" aria-hidden="true"></span>
        <span class="lat-texto">${esc(texto)}</span>
        <span class="lat-n" data-lat-n="${clave}:${est}"></span>
      </a>`;
  };
  const mias = ESTADOS_REND.map((e) => estadoItem('#/rendiciones', 'mias', e, PLURAL[e])).join('')
    + estadoItem('#/rendiciones', 'mias', 'Todas', 'Todas');
  const revisar = ESTADOS_REND.filter((e) => e !== 'Borrador')
    .map((e) => estadoItem('#/revisar', 'todas', e, e === 'Enviada' ? 'Por revisar' : PLURAL[e])).join('')
    + estadoItem('#/revisar', 'todas', 'Todas', 'Todas');

  lat.innerHTML = `
    <div class="lat-cab">
      <a class="lat-marca" href="#/rendiciones" title="Inicio">
        <img src="img/icono-192.png" alt="" width="32" height="32">
        <span class="lat-texto"><strong>Rendiciones</strong><small>Yuval SpA</small></span>
      </a>
      <button type="button" class="lat-icono-btn" data-lat-contraer
        aria-label="${lateralContraida() ? 'Expandir menú' : 'Contraer menú'}" title="${lateralContraida() ? 'Expandir menú' : 'Contraer menú'}">
        ${icono('panel')}
      </button>
    </div>
    <div class="lat-acciones">
      <button type="button" class="lat-nueva" data-nav="nueva" title="Nueva rendición">
        ${icono('mas')}<span class="lat-texto">Nueva rendición</span>
      </button>
    </div>
    <nav class="lat-cuerpo" aria-label="Navegación principal">
      ${item('#/rendiciones', 'casa', 'Inicio', actual === '#/rendiciones')}
      <div class="lat-grupo">
        <div class="lat-etiqueta">Mis rendiciones</div>
        ${item('#/rendiciones/Todas', 'documento', 'Mis rendiciones', actual.startsWith('#/rendiciones/'), 'lat-solo-contraida')}
        <div class="lat-subs">${mias}</div>
      </div>
      ${admin ? `
        <div class="lat-grupo">
          <div class="lat-etiqueta">Revisar</div>
          ${item('#/revisar', 'check', 'Revisar', actual.startsWith('#/revisar'), 'lat-solo-contraida')}
          <div class="lat-subs">${revisar}</div>
          ${item('#/exportar', 'descarga', 'Exportar a Excel', actual === '#/exportar')}
        </div>
        <div class="lat-grupo">
          <div class="lat-etiqueta">Administración</div>
          ${item('#/admin/usuarios', 'usuarios', 'Usuarios', actual === '#/admin/usuarios')}
        </div>` : ''}
    </nav>
    <div class="lat-pie">
      <div class="lat-menu" id="lat-menu" role="menu" hidden>
        ${u.debe_cambiar_pin ? '' : `<a role="menuitem" href="#/cambiar-pin">${icono('candado')}<span>Cambiar PIN</span></a>`}
        <button type="button" role="menuitem" data-salir>${icono('salir')}<span>Cerrar sesión</span></button>
      </div>
      <button type="button" class="lat-cuenta" data-lat-cuenta aria-haspopup="menu" aria-expanded="false" title="${esc(u.nombre)}">
        <span class="avatar avatar-chico" aria-hidden="true">${esc(iniciales(u.nombre))}</span>
        <span class="lat-texto lat-cuenta-texto">
          <strong>${esc(u.nombre)}</strong>
          <small>${esc(u.roles.join(' · '))}</small>
        </span>
        ${icono('arriba', 'lat-cuenta-flecha')}
      </button>
    </div>`;
  lat.querySelector('[data-salir]').addEventListener('click', cerrarSesion);
  llenarConteosLateral();
  refrescarConteosLateral();
}

/** Pone en la barra lateral los conteos por estado ya conocidos. */
function llenarConteosLateral() {
  const lat = document.getElementById('lateral');
  if (!lat || lat.hidden) return;
  lat.querySelectorAll('[data-lat-n]').forEach((el) => {
    const [clave, est] = el.dataset.latN.split(':');
    const cuenta = conteosPorEstado(clave);
    el.textContent = cuenta ? cuenta[est] || 0 : '';
  });
}

/** Pide los conteos al servidor (solo en escritorio y como máximo cada 30 s). */
function refrescarConteosLateral() {
  if (!esEscritorio() || !estado.sesion || Date.now() - ultimaCargaConteos < 30000) return;
  ultimaCargaConteos = Date.now();
  const pedidos = [cargarConteos('mias')];
  if (tieneRol('admin')) pedidos.push(cargarConteos('todas'));
  Promise.allSettled(pedidos).then(llenarConteosLateral);
}

function cerrarMenuLateral() {
  const menu = document.getElementById('lat-menu');
  if (!menu || menu.hidden) return;
  menu.hidden = true;
  document.querySelector('[data-lat-cuenta]')?.setAttribute('aria-expanded', 'false');
}

document.addEventListener('click', (e) => {
  // Barra lateral: contraer/expandir y menú de la cuenta
  if (e.target.closest('[data-lat-contraer]')) {
    contraida = !contraida;
    try {
      localStorage.setItem(CLAVE_LATERAL, contraida ? '1' : '0');
    } catch { /* sin almacenamiento: dura hasta recargar */ }
    pintarLateral(false);
    document.querySelector('[data-lat-contraer]')?.focus({ preventScroll: true });
    return;
  }
  const cuenta = e.target.closest('[data-lat-cuenta]');
  if (cuenta) {
    const menu = document.getElementById('lat-menu');
    const abrir = menu.hidden;
    menu.hidden = !abrir;
    cuenta.setAttribute('aria-expanded', String(abrir));
    if (abrir) menu.querySelector('a, button')?.focus({ preventScroll: true });
    return;
  }
  if (!e.target.closest('.lat-menu') || e.target.closest('a, button')) cerrarMenuLateral();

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
  if (e.key === 'Escape') {
    cerrarSubmenu();
    cerrarMenuLateral();
  }
});
// Al pasar de celular a escritorio (o al revés) cambia la navegación y la vista de inicio
MEDIA_ESCRITORIO.addEventListener('change', () => {
  cerrarSubmenu();
  cerrarMenuLateral();
  if (location.hash === '#/rendiciones') navegar();
  else refrescarConteosLateral();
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
  // Si ya había una versión instalada y llega una nueva, se recarga una vez para usarla de inmediato
  // (no se recarga con un formulario o una ventana abierta: se espera a la próxima navegación).
  const habiaVersion = !!navigator.serviceWorker.controller;
  let recargando = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!habiaVersion || recargando) return;
    recargando = true;
    const recargar = () => location.reload();
    if (document.body.classList.contains('con-modal')) window.addEventListener('hashchange', recargar, { once: true });
    else recargar();
  });
  navigator.serviceWorker.register('sw.js')
    .then((reg) => reg.update())
    .catch((e) => console.warn('Service worker no registrado', e));
}

navegar();
