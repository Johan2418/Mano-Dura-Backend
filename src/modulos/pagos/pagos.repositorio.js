/** pagos.repositorio.js — SQL de comprobantes de pago. */

const SELECT_PAGO = `
  SELECT p.*, c.nombre AS cliente_nombre, c.telefono AS cliente_telefono
    FROM pagos p JOIN clientes c ON c.id = p.cliente_id`;

export const insertar = async (ej, { clienteId, monto, archivoId, nota }) => {
  const { filas } = await ej.consulta(
    `INSERT INTO pagos (cliente_id, monto, archivo_id, nota) VALUES ($1, $2, $3, $4) RETURNING id`,
    [clienteId, monto, archivoId, nota ?? null],
  );
  return filas[0].id;
};

export const buscarPorId = async (ej, id) => {
  const { filas } = await ej.consulta(`${SELECT_PAGO} WHERE p.id = $1`, [id]);
  return filas[0] ?? null;
};

export const listar = async (ej, { clienteId, estado } = {}) => {
  const condiciones = [];
  const params = [];
  if (clienteId) {
    params.push(clienteId);
    condiciones.push(`p.cliente_id = $${params.length}`);
  }
  if (estado) {
    params.push(estado);
    condiciones.push(`p.estado = $${params.length}`);
  }
  const donde = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
  const { filas } = await ej.consulta(`${SELECT_PAGO} ${donde} ORDER BY p.creado_en DESC, p.id DESC`, params);
  return filas;
};

/** Revisa el pago solo si sigue por aprobar; devuelve null si ya fue revisado. */
export const revisar = async (ej, id, { estado, motivoRechazo = null, revisadoPor }) => {
  const { filas } = await ej.consulta(
    `UPDATE pagos SET estado = $2, motivo_rechazo = $3, revisado_por = $4, revisado_en = now(), actualizado_en = now()
      WHERE id = $1 AND estado = 'por_aprobar' RETURNING *`,
    [id, estado, motivoRechazo, revisadoPor],
  );
  return filas[0] ?? null;
};
