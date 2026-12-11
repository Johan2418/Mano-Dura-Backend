/** archivos.repositorio.js — SQL de archivos guardados en Postgres (BYTEA). */

const METADATOS = 'id, mime, tamano, nombre_original, propietario_id, publico, creado_en';

export const insertar = async (ej, a) => {
  const { filas } = await ej.consulta(
    `INSERT INTO archivos (mime, tamano, nombre_original, datos, propietario_id, publico)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${METADATOS}`,
    [a.mime, a.tamano, a.nombreOriginal ?? null, a.datos, a.propietarioId, a.publico],
  );
  return filas[0];
};

export const buscarMetadatos = async (ej, id) => {
  const { filas } = await ej.consulta(`SELECT ${METADATOS} FROM archivos WHERE id = $1`, [id]);
  return filas[0] ?? null;
};

export const buscarConDatos = async (ej, id) => {
  const { filas } = await ej.consulta(`SELECT ${METADATOS}, datos FROM archivos WHERE id = $1`, [id]);
  return filas[0] ?? null;
};
