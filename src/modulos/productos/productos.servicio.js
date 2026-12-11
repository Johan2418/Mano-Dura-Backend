/**
 * productos.servicio.js — Catálogo e inventario.
 *
 * Los clientes solo ven productos activos. Eliminar es una baja lógica (activo = false).
 * Toda variación de stock queda registrada en movimientos_stock.
 */
import { errorNoEncontrado } from '../../compartido/errores.js';
import { TIPOS_IMAGEN, verificarArchivo } from '../../compartido/middlewares/subida.js';
import * as repo from './productos.repositorio.js';
import { aplicarDeltaStock } from './stock.js';

export const productoPublico = (p) => ({
  id: p.id,
  nombre: p.nombre,
  precio: p.precio,
  stock: p.stock,
  imagenUrl: p.imagen_url,
  latitud: p.latitud,
  longitud: p.longitud,
  precision: p.precision,
  activo: p.activo,
  creadoEn: p.creado_en,
  actualizadoEn: p.actualizado_en,
});

const movimientoStockPublico = (m) => ({
  id: m.id,
  productoId: m.producto_id,
  delta: m.delta,
  stockResultante: m.stock_resultante,
  motivo: m.motivo,
  referencia: m.referencia,
  usuarioId: m.usuario_id,
  creadoEn: m.creado_en,
});

export const crearProductosServicio = ({ bd, archivos }) => {
  const esAdmin = (usuario) => usuario?.rol === 'admin';

  const obtenerFila = async (ej, id, usuario) => {
    const producto = await repo.buscarPorId(ej, id);
    if (!producto || (!producto.activo && !esAdmin(usuario))) throw errorNoEncontrado('El producto no existe.');
    return producto;
  };

  const listar = async (usuario, { incluirInactivos = false } = {}) =>
    (await repo.listar(bd, { soloActivos: !(esAdmin(usuario) && incluirInactivos) })).map(productoPublico);

  const obtener = async (id, usuario) => productoPublico(await obtenerFila(bd, id, usuario));

  const crear = (datos, usuario) =>
    bd.transaccion(async (tx) => {
      const producto = await repo.crear(tx, datos);
      await repo.registrarMovimientoStock(tx, {
        productoId: producto.id,
        delta: producto.stock,
        stockResultante: producto.stock,
        motivo: 'alta',
        usuarioId: usuario.id,
      });
      return productoPublico(producto);
    });

  const actualizar = async (id, campos) => {
    const producto = await repo.actualizar(bd, id, campos);
    if (!producto) throw errorNoEncontrado('El producto no existe.');
    return productoPublico(producto);
  };

  const eliminar = (id) => actualizar(id, { activo: false });

  const reponer = (id, { cantidad, nota }, usuario) =>
    bd.transaccion(async (tx) =>
      productoPublico(
        await aplicarDeltaStock(tx, { productoId: id, delta: cantidad, motivo: 'reposicion', referencia: nota, usuarioId: usuario.id }),
      ),
    );

  const contar = (id, { stock }, usuario) =>
    bd.transaccion(async (tx) => {
      const producto = await repo.fijarStock(tx, id, stock);
      if (!producto) throw errorNoEncontrado('El producto no existe.');
      await repo.registrarMovimientoStock(tx, {
        productoId: id,
        delta: stock - producto.stock_anterior,
        stockResultante: stock,
        motivo: 'conteo',
        usuarioId: usuario.id,
      });
      return productoPublico(producto);
    });

  const subirImagen = async (id, archivo, usuario) => {
    verificarArchivo(archivo, TIPOS_IMAGEN);
    await obtenerFila(bd, id, usuario);
    const guardado = await archivos.guardar(archivo, usuario, { publico: true });
    return actualizar(id, { imagenUrl: guardado.url });
  };

  const historialStock = async (id, usuario) => {
    await obtenerFila(bd, id, usuario);
    return (await repo.listarMovimientosStock(bd, id)).map(movimientoStockPublico);
  };

  return { listar, obtener, crear, actualizar, eliminar, reponer, contar, subirImagen, historialStock };
};
