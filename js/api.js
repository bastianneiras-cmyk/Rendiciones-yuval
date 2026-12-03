/**
 * Comunicación con el backend (Apps Script).
 * POST con Content-Type text/plain para evitar el preflight CORS.
 * En localhost usa el simulador local (dev/gas-local.js), que ejecuta el mismo código .gs.
 */
import { estado, borrarSesion } from './estado.js';

const TIEMPO_MAXIMO_MS = 60000;

export class ErrorApi extends Error {
  constructor(codigo, mensaje, extra) {
    super(mensaje);
    this.codigo = codigo;
    this.extra = extra || null;
  }
}

let simulador = null;

async function enviar(cuerpo, tiempoMaximo) {
  if (window.CONFIG.MODO_LOCAL) {
    if (!simulador) simulador = await import('../../dev/gas-local.js');
    return simulador.llamarLocal(cuerpo);
  }
  const ctrl = new AbortController();
  const temporizador = setTimeout(() => ctrl.abort(), tiempoMaximo || TIEMPO_MAXIMO_MS);
  try {
    const r = await fetch(window.CONFIG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: cuerpo,
      redirect: 'follow',
      // Sin cookies de Google: así el Web App se llama como anónimo y no choca con
      // navegadores que tienen varias cuentas abiertas (redirección a /macros/u/N/).
      credentials: 'omit',
      signal: ctrl.signal
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally {
    clearTimeout(temporizador);
  }
}

/**
 * Llama una acción del backend. Devuelve data o lanza ErrorApi con mensaje para el usuario.
 * opciones.tiempoMaximo (ms) acorta la espera; si se agota, el código es TIEMPO_AGOTADO.
 */
export async function api(action, data = {}, opciones = {}) {
  const cuerpo = JSON.stringify({ action, token: estado.sesion?.token || null, data });
  let resp;
  try {
    resp = await enviar(cuerpo, opciones.tiempoMaximo);
  } catch (e) {
    console.error('Error de comunicación', e);
    if (e?.name === 'AbortError') {
      throw new ErrorApi('TIEMPO_AGOTADO', 'El servidor tardó demasiado en responder. Intenta nuevamente.');
    }
    throw new ErrorApi(
      'SIN_CONEXION',
      navigator.onLine
        ? 'No se pudo conectar con el servidor. Intenta nuevamente.'
        : 'Sin conexión a internet. Revisa tu señal e intenta nuevamente.'
    );
  }
  if (!resp || !resp.ok) {
    const { codigo = 'ERROR', mensaje = 'Error desconocido.', extra = null } = resp?.error || {};
    if (codigo === 'SESION_EXPIRADA') {
      borrarSesion();
      window.dispatchEvent(new CustomEvent('sesion-expirada'));
    }
    throw new ErrorApi(codigo, mensaje, extra);
  }
  return resp.data;
}
