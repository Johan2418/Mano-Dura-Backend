/**
 * clientes.servicio.js — Gestión de clientes por el administrador.
 *
 * Un "cliente de mostrador" es un cliente sin usuario (usuario_id nulo); se vincula
 * automáticamente cuando se registra en la app con el mismo teléfono.
 */
import { errorConflicto, errorNoEncontrado } from '../../compartido/errores.js';
import { normalizarTelefono } from '../../compartido/telefono.js';
import * as repo from './clientes.repositorio.js';

export const clientePublico = (c, extra = {}) => ({
  id: c.id,
  nombre: c.nombre,
  telefono: c.telefono,
  correo: c.correo ?? null,
  tieneCuenta: c.usuario_id !== null && c.usuario_id !== undefined,
  usuarioId: c.usuario_id ?? null,
  limitePersonalizado: c.limite_credito ?? null,
  limiteCredito: extra.limiteCredito,
  deuda: extra.deuda ?? c.deuda ?? 0,
  creadoEn: c.creado_en,
});

export const crearClientesServicio = ({ bd, cuentas }) => {
  const conLimite = (c) => clientePublico(c, { limiteCredito: cuentas.limiteDe(c), deuda: c.deuda });

  const registrarMostrador = async ({ nombre, telefono, limiteCredito }) => {
    const telefonoNormal = normalizarTelefono(telefono);
    if (await repo.buscarPorTelefono(bd, telefonoNormal)) {
      throw errorConflicto('TELEFONO_EN_USO', 'Ya existe un cliente con ese teléfono.');
    }
    const creado = await repo.crear(bd, { nombre, telefono: telefonoNormal, limiteCredito: limiteCredito ?? null });
    return conLimite({ ...creado, deuda: 0 });
  };

  const listar = async (filtros) => (await repo.listarConDeuda(bd, filtros)).map(conLimite);

  const detalle = async (id) => {
    const cliente = await repo.obtenerConDeuda(bd, id);
    if (!cliente) throw errorNoEncontrado('El cliente no existe.');
    const { deuda, limiteCredito, movimientos } = await cuentas.resumen(id);
    return { ...clientePublico(cliente, { deuda, limiteCredito }), movimientos };
  };

  const actualizarLimite = async (id, limite) => {
    const actualizado = await repo.actualizarLimite(bd, id, limite);
    if (!actualizado) throw errorNoEncontrado('El cliente no existe.');
    return conLimite(await repo.obtenerConDeuda(bd, id));
  };

  return { registrarMostrador, listar, detalle, actualizarLimite };
};
