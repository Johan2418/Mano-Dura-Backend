/**
 * manejoErrores.js — Convierte cualquier error en { error: { codigo, mensaje, detalles? } }.
 *
 * En producción nunca se exponen trazas ni mensajes internos.
 */
import multer from 'multer';
import { ErrorApp } from '../errores.js';

const traducir = (error) => {
  if (error instanceof ErrorApp) return error;
  if (error?.type === 'entity.parse.failed') return new ErrorApp(400, 'JSON_INVALIDO', 'El cuerpo no es JSON válido.');
  if (error?.type === 'entity.too.large') return new ErrorApp(413, 'CUERPO_DEMASIADO_GRANDE', 'El cuerpo es demasiado grande.');
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return new ErrorApp(413, 'ARCHIVO_DEMASIADO_GRANDE', 'El archivo supera el máximo de 5 MB.');
    }
    return new ErrorApp(400, 'ARCHIVO_INVALIDO', 'El archivo enviado no es válido.', { motivo: error.code });
  }
  if (error?.code === '23505') return new ErrorApp(409, 'CONFLICTO', 'El registro ya existe.');
  if (error?.code === '23514') return new ErrorApp(409, 'RESTRICCION_VIOLADA', 'La operación viola una regla de datos.');
  if (error?.code === '23503') return new ErrorApp(409, 'REFERENCIA_INVALIDA', 'Un registro relacionado no existe.');
  return null;
};

export const crearManejoErrores =
  ({ produccion }) =>
  (error, _req, res, _next) => {
    const conocido = traducir(error);
    if (conocido) {
      const cuerpo = { codigo: conocido.codigo, mensaje: conocido.message };
      if (conocido.detalles !== undefined) cuerpo.detalles = conocido.detalles;
      return res.status(conocido.estado).json({ error: cuerpo });
    }
    console.error('[error]', error);
    const cuerpo = { codigo: 'ERROR_INTERNO', mensaje: 'Ocurrió un error inesperado.' };
    if (!produccion) cuerpo.detalles = { mensaje: error?.message };
    return res.status(500).json({ error: cuerpo });
  };

export const rutaNoEncontrada = (req, res) =>
  res.status(404).json({ error: { codigo: 'RUTA_NO_ENCONTRADA', mensaje: `No existe ${req.method} ${req.path}.` } });
