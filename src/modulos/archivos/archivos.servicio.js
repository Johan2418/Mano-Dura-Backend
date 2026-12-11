/**
 * archivos.servicio.js — Almacenamiento propio de archivos (imágenes y comprobantes).
 *
 * Públicos (fotos de productos): cualquiera puede descargarlos.
 * Privados (comprobantes): solo el propietario o un administrador.
 */
import { errorNoEncontrado } from '../../compartido/errores.js';
import { verificarArchivo } from '../../compartido/middlewares/subida.js';
import * as repo from './archivos.repositorio.js';

export const urlArchivo = (id) => `/api/v1/archivos/${id}`;

export const archivoPublico = (a) => ({
  id: a.id,
  mime: a.mime,
  tamano: a.tamano,
  nombreOriginal: a.nombre_original,
  publico: a.publico,
  url: urlArchivo(a.id),
  creadoEn: a.creado_en,
});

const puedeVer = (archivo, usuario) =>
  archivo.publico || (usuario && (usuario.rol === 'admin' || usuario.id === archivo.propietario_id));

export const crearArchivosServicio = ({ bd }) => {
  /** Guarda un archivo recibido por multer. `ej` permite usarlo dentro de una transacción. */
  const guardar = async (archivo, usuario, { publico = false, ej = bd } = {}) => {
    verificarArchivo(archivo);
    const fila = await repo.insertar(ej, {
      mime: archivo.mimetype,
      tamano: archivo.size,
      nombreOriginal: archivo.originalname?.slice(0, 200),
      datos: archivo.buffer,
      propietarioId: usuario.id,
      publico,
    });
    return archivoPublico(fila);
  };

  /** Devuelve los metadatos si el usuario puede usar el archivo; si no, 404 (no se revela que existe). */
  const verificarAcceso = async (ej, id, usuario) => {
    const archivo = await repo.buscarMetadatos(ej, id);
    if (!archivo || !puedeVer(archivo, usuario)) throw errorNoEncontrado('El archivo no existe.');
    return archivo;
  };

  const descargar = async (id, usuario) => {
    const archivo = await repo.buscarConDatos(bd, id);
    if (!archivo || !puedeVer(archivo, usuario)) throw errorNoEncontrado('El archivo no existe.');
    return { ...archivo, datos: Buffer.from(archivo.datos) };
  };

  return { guardar, verificarAcceso, descargar };
};
