/**
 * pagos.servicio.js — Comprobantes de pago subidos por el cliente.
 *
 * Un comprobante no es un pago hasta que el administrador lo aprueba: recién
 * entonces se inserta el movimiento "pago" y baja la deuda.
 */
import { errorConflicto, errorNoEncontrado, errorProhibido } from '../../compartido/errores.js';
import { urlArchivo } from '../archivos/archivos.servicio.js';
import * as cuentasRepo from '../cuentas/cuentas.repositorio.js';
import * as repo from './pagos.repositorio.js';

export const pagoPublico = (p) => ({
  id: p.id,
  clienteId: p.cliente_id,
  cliente: { id: p.cliente_id, nombre: p.cliente_nombre, telefono: p.cliente_telefono },
  monto: p.monto,
  estado: p.estado,
  nota: p.nota,
  motivoRechazo: p.motivo_rechazo,
  archivoId: p.archivo_id,
  archivoUrl: urlArchivo(p.archivo_id),
  revisadoPor: p.revisado_por,
  revisadoEn: p.revisado_en,
  creadoEn: p.creado_en,
});

export const crearPagosServicio = ({ bd, archivos, avisos }) => {
  const obtenerAutorizado = async (ej, id, usuario) => {
    const pago = await repo.buscarPorId(ej, id);
    if (!pago || (usuario.rol === 'cliente' && pago.cliente_id !== usuario.clienteId)) {
      throw errorNoEncontrado('El pago no existe.');
    }
    return pago;
  };

  const subirComprobante = async (usuario, archivo, { monto, nota }) => {
    if (!usuario.clienteId) throw errorProhibido('Tu usuario no tiene un cliente asociado.');
    const id = await bd.transaccion(async (tx) => {
      const guardado = await archivos.guardar(archivo, usuario, { publico: false, ej: tx });
      return repo.insertar(tx, { clienteId: usuario.clienteId, monto, archivoId: guardado.id, nota });
    });
    const pago = pagoPublico(await repo.buscarPorId(bd, id));
    await avisos.avisarAdmins({
      titulo: 'Nuevo comprobante',
      cuerpo: `${pago.cliente.nombre} subió un comprobante por $${pago.monto.toFixed(2)}.`,
      datos: { tipo: 'pago_nuevo', pagoId: pago.id },
    });
    return pago;
  };

  const listar = async (usuario, { estado, clienteId } = {}) => {
    const filtro = usuario.rol === 'cliente' ? { clienteId: usuario.clienteId ?? -1, estado } : { clienteId, estado };
    return (await repo.listar(bd, filtro)).map(pagoPublico);
  };

  const obtener = async (id, usuario) => pagoPublico(await obtenerAutorizado(bd, id, usuario));

  const yaRevisado = async (ej, id) => {
    const actual = await repo.buscarPorId(ej, id);
    if (!actual) return errorNoEncontrado('El pago no existe.');
    return errorConflicto('PAGO_YA_REVISADO', `El pago ya fue ${actual.estado}.`, { estado: actual.estado });
  };

  const aprobar = async (id, usuario) => {
    const pago = await bd.transaccion(async (tx) => {
      const revisado = await repo.revisar(tx, id, { estado: 'aprobado', revisadoPor: usuario.id });
      if (!revisado) throw await yaRevisado(tx, id);
      await cuentasRepo.insertarMovimiento(tx, {
        clienteId: revisado.cliente_id,
        tipo: 'pago',
        monto: revisado.monto,
        origen: 'comprobante',
        referencia: String(id),
        descripcion: `Comprobante #${id} aprobado`,
        creadoPor: usuario.id,
      });
      return pagoPublico(await repo.buscarPorId(tx, id));
    });
    await avisos.avisarCliente(pago.clienteId, {
      titulo: 'Tu pago fue aprobado',
      cuerpo: `Registramos tu pago de $${pago.monto.toFixed(2)}. ¡Gracias!`,
      datos: { tipo: 'pago_aprobado', pagoId: pago.id },
    });
    return pago;
  };

  const rechazar = async (id, usuario, { motivo }) => {
    const revisado = await repo.revisar(bd, id, { estado: 'rechazado', motivoRechazo: motivo, revisadoPor: usuario.id });
    if (!revisado) throw await yaRevisado(bd, id);
    const pago = pagoPublico(await repo.buscarPorId(bd, id));
    await avisos.avisarCliente(pago.clienteId, {
      titulo: 'Tu pago fue rechazado',
      cuerpo: `Motivo: ${motivo}`,
      datos: { tipo: 'pago_rechazado', pagoId: pago.id },
    });
    return pago;
  };

  return { subirComprobante, listar, obtener, aprobar, rechazar };
};
