/**
 * Estado global mínimo: la sesión del usuario (token + datos), guardada en el dispositivo.
 */
const CLAVE = 'rendYuval.sesion';

function leer() {
  try {
    return JSON.parse(localStorage.getItem(CLAVE)) || null;
  } catch {
    return null;
  }
}

export const estado = { sesion: leer() };

export function guardarSesion(sesion) {
  estado.sesion = sesion;
  try { localStorage.setItem(CLAVE, JSON.stringify(sesion)); } catch { /* modo privado */ }
}

export function actualizarUsuario(usuario) {
  if (!estado.sesion) return;
  guardarSesion({ ...estado.sesion, usuario });
}

export function borrarSesion() {
  estado.sesion = null;
  try { localStorage.removeItem(CLAVE); } catch { /* modo privado */ }
}

/** admin tiene todos los permisos. */
export function tieneRol(rol) {
  const roles = estado.sesion?.usuario?.roles || [];
  return roles.includes('admin') || roles.includes(rol);
}
