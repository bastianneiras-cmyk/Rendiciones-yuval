/**
 * captura.js — Foto del documento: cámara o archivo, compresión en el celular
 * y lectura del timbre electrónico (PDF417 del SII) directamente en el navegador.
 *
 * Lector de PDF417:
 *  1. BarcodeDetector nativo, si el navegador soporta pdf417 (Chrome en Android y macOS).
 *  2. Si no, zxing-wasm (port WebAssembly de ZXing-C++), cargado bajo demanda desde jsDelivr.
 * Mientras se busca el timbre, la foto ya se está subiendo y la IA (Gemini) la lee en el servidor;
 * si el timbre aparece, sus datos mandan sobre los de la IA.
 */

const LADO_MAX_ENVIO = 1600;     // px del lado mayor de la foto que se sube
const CALIDAD_JPEG = 0.7;
const LADO_MAX_TIMBRE = 4096;    // resolución completa de la cámara: las barras del PDF417 son finas
const MAX_PDF_BYTES = 6 * 1024 * 1024;
const TIEMPO_MAX_TIMBRE_MS = 12000;
const URL_ZXING = 'https://cdn.jsdelivr.net/npm/zxing-wasm@2/dist/es/reader/index.js';

/* ============================================================
 * Elegir archivo (cámara o galería/archivos)
 * ============================================================ */

/**
 * Abre la cámara (camara = true) o el selector de archivos. Devuelve Promise<File|null>.
 * Debe llamarse directo desde un clic (los navegadores lo exigen).
 */
export function elegirArchivo(camara) {
  return new Promise((resolver) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = camara ? 'image/*' : 'image/*,application/pdf';
    if (camara) input.setAttribute('capture', 'environment');
    input.style.display = 'none';
    document.body.appendChild(input);
    const terminar = (archivo) => {
      input.remove();
      resolver(archivo || null);
    };
    input.addEventListener('change', () => terminar(input.files && input.files[0]), { once: true });
    input.addEventListener('cancel', () => terminar(null), { once: true });
    input.click();
  });
}

/* ============================================================
 * Preparar: comprimir imagen o validar PDF
 * ============================================================ */

/**
 * Devuelve { esPdf, mime, dataUrl (lo que se sube), vista (miniatura o null), lienzoTimbre (canvas o null), bytes }.
 */
export async function prepararArchivo(archivo) {
  if (archivo.type === 'application/pdf' || /\.pdf$/i.test(archivo.name)) {
    if (archivo.size > MAX_PDF_BYTES) throw new Error('El PDF es demasiado grande (máximo 6 MB).');
    const dataUrl = await leerComoDataUrl(archivo);
    return { esPdf: true, mime: 'application/pdf', dataUrl: dataUrl.replace(/^data:[^;]*;/, 'data:application/pdf;'), vista: null, lienzoTimbre: null, bytes: archivo.size };
  }
  if (archivo.type && !archivo.type.startsWith('image/')) throw new Error('El archivo debe ser una foto o un PDF.');

  let imagen;
  try {
    imagen = await cargarImagen(archivo);
  } catch {
    throw new Error('No se pudo abrir la imagen. Si es una foto HEIC, compártela como JPG o sácala con el botón "Sacar foto".');
  }
  const lienzoTimbre = dibujar(imagen, LADO_MAX_TIMBRE);
  const lienzoEnvio = dibujar(imagen, LADO_MAX_ENVIO);
  imagen.close?.();
  const dataUrl = lienzoEnvio.toDataURL('image/jpeg', CALIDAD_JPEG);
  let dhash = '';
  try { dhash = calcularDhash(lienzoEnvio); } catch { /* sin huella: el servidor igual compara el SHA-256 */ }
  return {
    esPdf: false,
    mime: 'image/jpeg',
    dataUrl,
    vista: dataUrl,
    lienzoTimbre,
    dhash,
    bytes: Math.round((dataUrl.length - dataUrl.indexOf(',') - 1) * 0.75)
  };
}

/**
 * Huella perceptual (dHash de 64 bits, 16 caracteres hex): la imagen se reduce a 9×8 en grises y cada bit
 * dice si un píxel es más claro que su vecino de la derecha. La misma foto recomprimida, escalada o con
 * otro brillo da casi la misma huella; el servidor compara la distancia (bits distintos) con otras fotos.
 */
export function calcularDhash(lienzo) {
  // Primero a 144×128 con suavizado del navegador; luego promedio de bloques de 16×16 → 9×8
  const c = document.createElement('canvas');
  c.width = 144;
  c.height = 128;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(lienzo, 0, 0, 144, 128);
  const px = ctx.getImageData(0, 0, 144, 128).data;
  const gris = [];
  for (let by = 0; by < 8; by++) {
    for (let bx = 0; bx < 9; bx++) {
      let suma = 0;
      for (let y = by * 16; y < by * 16 + 16; y++) {
        for (let x = bx * 16; x < bx * 16 + 16; x++) {
          const i = (y * 144 + x) * 4;
          suma += px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114;
        }
      }
      gris.push(suma / 256);
    }
  }
  let hex = '';
  for (let y = 0; y < 8; y++) {
    let byte = 0;
    for (let x = 0; x < 8; x++) {
      byte = (byte << 1) | (gris[y * 9 + x] > gris[y * 9 + x + 1] ? 1 : 0);
    }
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

function leerComoDataUrl(archivo) {
  return new Promise((resolver, rechazar) => {
    const lector = new FileReader();
    lector.onload = () => resolver(String(lector.result));
    lector.onerror = () => rechazar(new Error('No se pudo leer el archivo.'));
    lector.readAsDataURL(archivo);
  });
}

/** ImageBitmap respetando la orientación EXIF; con respaldo en <img> para navegadores antiguos. */
async function cargarImagen(archivo) {
  if (window.createImageBitmap) {
    try {
      return await createImageBitmap(archivo, { imageOrientation: 'from-image' });
    } catch { /* se intenta con <img> */ }
  }
  const url = URL.createObjectURL(archivo);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function dibujar(imagen, ladoMax) {
  const ancho = imagen.width || imagen.naturalWidth;
  const alto = imagen.height || imagen.naturalHeight;
  const escala = Math.min(1, ladoMax / Math.max(ancho, alto));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(ancho * escala));
  c.height = Math.max(1, Math.round(alto * escala));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';                       // PNG con transparencia → fondo blanco en el JPEG
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(imagen, 0, 0, c.width, c.height);
  return c;
}

/* ============================================================
 * Timbre electrónico (PDF417)
 * ============================================================ */

/** Intenta leer el PDF417 del lienzo. Devuelve el texto del timbre o null. Nunca lanza. */
export async function leerTimbre(lienzo) {
  if (!lienzo) return null;
  try {
    return await conTiempoMaximo(leerTimbreInterno(lienzo), TIEMPO_MAX_TIMBRE_MS);
  } catch (e) {
    console.warn('No se pudo leer el timbre', e);
    return null;
  }
}

async function leerTimbreInterno(lienzo) {
  if ('BarcodeDetector' in window) {
    try {
      const formatos = await window.BarcodeDetector.getSupportedFormats();
      if (formatos.includes('pdf417')) {
        const detector = new window.BarcodeDetector({ formats: ['pdf417'] });
        const res = await detector.detect(lienzo);
        const conTed = res.find((r) => /<TED/i.test(r.rawValue || ''));
        if (conTed) return conTed.rawValue;
      }
    } catch (e) {
      console.warn('BarcodeDetector falló, se usa zxing-wasm', e);
    }
  }
  const zxing = await import(/* @vite-ignore */ URL_ZXING);
  const leer = zxing.readBarcodes || zxing.readBarcodesFromImageData;
  const ctx = lienzo.getContext('2d', { willReadFrequently: true });
  const buscar = async (x, y, ancho, alto, aFondo) => {
    const opciones = { formats: ['PDF417'], tryHarder: aFondo, tryRotate: aFondo, maxNumberOfSymbols: 1 };
    const res = await leer(ctx.getImageData(x, y, ancho, alto), opciones);
    const conTed = (res || []).find((r) => /<TED/i.test(r.text || ''));
    return conTed ? conTed.text : null;
  };
  const W = lienzo.width;
  const H = lienzo.height;
  // 1) Pasada rápida sobre la imagen completa (basta cuando la foto es nítida).
  // 2) Pasada a fondo solo sobre la parte de abajo (en boletas y facturas el timbre va abajo).
  // 3) Si la foto es apaisada o el timbre no estaba abajo, pasada a fondo sobre toda la imagen.
  return (await buscar(0, 0, W, H, false))
    || (H > W ? await buscar(0, Math.round(H * 0.45), W, H - Math.round(H * 0.45), true) : null)
    || (H > W ? null : await buscar(0, 0, W, H, true));
}

function conTiempoMaximo(promesa, ms) {
  return Promise.race([
    promesa,
    new Promise((_, rechazar) => setTimeout(() => rechazar(new Error('Tiempo de lectura agotado')), ms))
  ]);
}

const TIPOS_DTE = {
  33: 'FAC', 34: 'FAC',   // factura electrónica, factura exenta
  39: 'BOL', 41: 'BOL'    // boleta electrónica, boleta exenta
};
const NOMBRES_DTE = {
  33: 'factura electrónica', 34: 'factura exenta', 39: 'boleta electrónica', 41: 'boleta exenta',
  46: 'factura de compra', 52: 'guía de despacho', 56: 'nota de débito', 61: 'nota de crédito',
  110: 'factura de exportación'
};

/**
 * Interpreta el XML del timbre (TED) del SII:
 *   <TED><DD><RE/><TD/><F/><FE/><RR/><RSR/><MNT/><IT1/><CAF><DA><RE/><RS/>…</DA></CAF>…</DD>…</TED>
 * RE = RUT emisor, TD = tipo DTE, F = folio, FE = fecha, RR = RUT receptor, RSR = razón social receptor,
 * MNT = monto total, IT1 = primer ítem, CAF/DA/RS = razón social del emisor.
 * Devuelve null si el texto no es un timbre.
 */
export function interpretarTed(texto) {
  const t = String(texto || '');
  const iDD = t.search(/<DD>/i);
  if (!/<TED[\s>]/i.test(t) || iDD < 0) return null;
  const iCAF = t.search(/<CAF[\s>]/i);
  const dd = t.slice(iDD, iCAF > iDD ? iCAF : undefined);
  const caf = iCAF >= 0 ? t.slice(iCAF) : '';
  const tag = (src, n) => {
    const m = new RegExp(`<${n}>([^<]*)</${n}>`, 'i').exec(src);
    return m ? decodificarXml(m[1]).replace(/\s+/g, ' ').trim() : '';
  };
  const td = tag(dd, 'TD').replace(/\D/g, '');
  const monto = Number(tag(dd, 'MNT').replace(/\D/g, ''));
  const fecha = tag(dd, 'FE');
  return {
    tipo_dte: td,
    nombre_dte: NOMBRES_DTE[td] || (td ? `documento tipo ${td}` : 'documento'),
    tipo: TIPOS_DTE[td] || null,
    rut_emisor: tag(dd, 'RE'),
    folio: tag(dd, 'F').replace(/\D/g, ''),
    fecha_doc: /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha : '',
    monto: monto > 0 ? monto : null,
    rut_receptor: tag(dd, 'RR'),
    razon_receptor: tag(dd, 'RSR'),
    proveedor: tag(caf, 'RS').toUpperCase(),
    descripcion: tag(dd, 'IT1').toUpperCase().slice(0, 200)
  };
}

function decodificarXml(s) {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}
