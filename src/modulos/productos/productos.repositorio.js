/** productos.repositorio.js — SQL de productos y de movimientos de stock. */

const COLUMNAS_EDITABLES = {
  nombre: 'nombre',
  precio: 'precio',
  imagenUrl: 'imagen_url',
  latitud: 'latitud',
  longitud: 'longitud',
  precision: '"precision"',
  activo: 'activo',
};

export const listar = async (ej, { soloActivos }) => {
  const { filas } = await ej.consulta(
    `SELECT * FROM productos ${soloActivos ? 'WHERE activo' : ''} ORDER BY nombre, id`,
  );
  return filas;
};

export const buscarPorId = async (ej, id) => {
  const { filas } = await ej.consulta('SELECT * FROM productos WHERE id = $1', [id]);
  return filas[0] ?? null;
};

export const crear = async (ej, p) => {
  const { filas } = await ej.consulta(
    `INSERT INTO productos (nombre, precio, stock, imagen_url, latitud, longitud, "precision")
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [p.nombre, p.precio, p.stock, p.imagenUrl ?? null, p.latitud ?? null, p.longitud ?? null, p.precision ?? null],
  );
  return filas[0];
};

export const actualizar = async (ej, id, campos) => {
  const claves = Object.keys(campos).filter((c) => COLUMNAS_EDITABLES[c]);
  if (claves.length === 0) return buscarPorId(ej, id);
  const sets = claves.map((c, i) => `${COLUMNAS_EDITABLES[c]} = $${i + 2}`);
  const { filas } = await ej.consulta(
    `UPDATE productos SET ${sets.join(', ')}, actualizado_en = now() WHERE id = $1 RETURNING *`,
    [id, ...claves.map((c) => campos[c])],
  );
  return filas[0] ?? null;
};

/**
 * Suma `delta` al stock solo si el resultado no queda negativo (y, si se pide,
 * solo si el producto está activo). Devuelve la fila o null si no se pudo.
 */
export const sumarStock = async (ej, id, delta, { exigirActivo = false } = {}) => {
  const { filas } = await ej.consulta(
    `UPDATE productos SET stock = stock + $2, actualizado_en = now()
      WHERE id = $1 AND stock + $2 >= 0 ${exigirActivo ? 'AND activo' : ''}
      RETURNING *`,
    [id, delta],
  );
  return filas[0] ?? null;
};

/** Reemplaza el stock y devuelve la fila junto con el stock anterior. */
export const fijarStock = async (ej, id, stock) => {
  const { filas } = await ej.consulta(
    `UPDATE productos p SET stock = $2, actualizado_en = now()
       FROM (SELECT id, stock AS stock_anterior FROM productos WHERE id = $1 FOR UPDATE) a
      WHERE p.id = a.id
      RETURNING p.*, a.stock_anterior`,
    [id, stock],
  );
  return filas[0] ?? null;
};

export const registrarMovimientoStock = async (ej, m) => {
  await ej.consulta(
    `INSERT INTO movimientos_stock (producto_id, delta, stock_resultante, motivo, referencia, usuario_id)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [m.productoId, m.delta, m.stockResultante, m.motivo, m.referencia ?? null, m.usuarioId ?? null],
  );
};

export const listarMovimientosStock = async (ej, productoId) => {
  const { filas } = await ej.consulta(
    `SELECT * FROM movimientos_stock WHERE producto_id = $1 ORDER BY creado_en DESC, id DESC`,
    [productoId],
  );
  return filas;
};
