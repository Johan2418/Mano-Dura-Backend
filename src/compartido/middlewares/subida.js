/**
 * subida.js — Recepción de archivos (multipart/form-data, campo "archivo") en memoria.
 *
 * Máximo 5 MB. Tipos permitidos: JPEG, PNG, WebP y PDF. Además del tipo declarado,
 * se verifica la firma (primeros bytes) para no confiar solo en el cliente.
 */
import multer from 'multer';
import { errorValidacion } from '../errores.js';

export const TAMANO_MAXIMO = 5 * 1024 * 1024;
export const TIPOS_PERMITIDOS = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
export const TIPOS_IMAGEN = ['image/jpeg', 'image/png', 'image/webp'];

const FIRMAS = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
  'application/pdf': (b) => b.subarray(0, 5).toString('latin1') === '%PDF-',
};

const cargador = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: TAMANO_MAXIMO, files: 1 },
});

/** Middleware: recibe un archivo opcional en el campo "archivo". */
export const recibirArchivo = cargador.single('archivo');

/** Verifica tipo y firma del archivo recibido; lanza error 400 si no corresponde. */
export const verificarArchivo = (archivo, tiposPermitidos = TIPOS_PERMITIDOS) => {
  if (!archivo) throw errorValidacion('Falta el archivo (campo "archivo").', undefined, 'ARCHIVO_REQUERIDO');
  const firmaValida = FIRMAS[archivo.mimetype]?.(archivo.buffer);
  if (!tiposPermitidos.includes(archivo.mimetype) || !firmaValida) {
    throw errorValidacion(
      `Tipo de archivo no permitido. Se aceptan: ${tiposPermitidos.join(', ')}.`,
      undefined,
      'TIPO_ARCHIVO_NO_PERMITIDO',
    );
  }
  return archivo;
};
