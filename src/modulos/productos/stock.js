/**
 * stock.js — Cambios de stock con registro en movimientos_stock.
 *
 * Se usa dentro de transacciones (reservas, inventario). El UPDATE es condicional,
 * así el stock nunca queda negativo aunque haya operaciones concurrentes.
 */
import { errorConflicto, errorNoEncontrado } from '../../compartido/errores.js';
import * as repo from './productos.repositorio.js';

export const aplicarDeltaStock = async (tx, { productoId, delta, motivo, referencia, usuarioId, exigirActivo = false }) => {
  const producto = await repo.sumarStock(tx, productoId, delta, { exigirActivo });
  if (!producto) {
    const actual = await repo.buscarPorId(tx, productoId);
    if (!actual) throw errorNoEncontrado(`El producto ${productoId} no existe.`);
    if (exigirActivo && !actual.activo) {
      throw errorConflicto('PRODUCTO_NO_DISPONIBLE', `El producto "${actual.nombre}" no está disponible.`, { productoId });
    }
    throw errorConflicto('STOCK_INSUFICIENTE', `No hay stock suficiente de "${actual.nombre}".`, {
      productoId,
      disponible: actual.stock,
      solicitado: -delta,
    });
  }
  await repo.registrarMovimientoStock(tx, {
    productoId,
    delta,
    stockResultante: producto.stock,
    motivo,
    referencia,
    usuarioId,
  });
  return producto;
};
