/**
 * errores.js — Error de aplicación con estado HTTP y código estable.
 *
 * Formato de respuesta: { error: { codigo, mensaje, detalles? } }.
 */
export class ErrorApp extends Error {
  constructor(estado, codigo, mensaje, detalles) {
    super(mensaje);
    this.estado = estado;
    this.codigo = codigo;
    this.detalles = detalles;
  }
}

export const errorValidacion = (mensaje, detalles, codigo = 'VALIDACION') =>
  new ErrorApp(400, codigo, mensaje, detalles);

export const errorNoAutenticado = (mensaje = 'Debes iniciar sesión.') =>
  new ErrorApp(401, 'NO_AUTENTICADO', mensaje);

export const errorProhibido = (mensaje = 'No tienes permiso para esta acción.') =>
  new ErrorApp(403, 'PROHIBIDO', mensaje);

export const errorNoEncontrado = (mensaje = 'Recurso no encontrado.') =>
  new ErrorApp(404, 'NO_ENCONTRADO', mensaje);

export const errorConflicto = (codigo, mensaje, detalles) => new ErrorApp(409, codigo, mensaje, detalles);
