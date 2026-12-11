/**
 * auth.servicio.js — Inicio de sesión y registro de clientes.
 *
 * Registro (flujo 7): si existe un cliente de mostrador sin cuenta con el mismo
 * teléfono, se vincula a la cuenta nueva; si no, se crea un cliente nuevo.
 */
import bcrypt from 'bcryptjs';
import { errorConflicto, errorNoAutenticado, errorNoEncontrado } from '../../compartido/errores.js';
import { firmarToken } from '../../compartido/middlewares/autenticacion.js';
import { normalizarTelefono } from '../../compartido/telefono.js';
import * as repo from './auth.repositorio.js';
import * as clientesRepo from '../clientes/clientes.repositorio.js';

const COSTO_HASH = 10;
// Hash de relleno para que un correo inexistente tarde lo mismo que uno existente.
const HASH_RELLENO = bcrypt.hashSync('relleno-no-usar', COSTO_HASH);

export const usuarioPublico = (u) => ({
  id: u.id,
  correo: u.correo,
  nombre: u.nombre,
  rol: u.rol,
  clienteId: u.clienteId ?? u.cliente_id ?? null,
});

export const generarHash = (clave) => bcrypt.hash(clave, COSTO_HASH);

export const crearAuthServicio = ({ bd, config }) => {
  const iniciarSesion = async ({ correo, clave }) => {
    const usuario = await repo.buscarPorCorreo(bd, correo.toLowerCase());
    const valida = await bcrypt.compare(clave, usuario?.clave_hash ?? HASH_RELLENO);
    if (!usuario || !valida) throw errorNoAutenticado('Correo o clave incorrectos.');
    return { token: firmarToken(usuario, config), usuario: usuarioPublico(usuario) };
  };

  const registrar = async ({ nombre, correo, clave, telefono }) => {
    const correoNormal = correo.toLowerCase();
    const telefonoNormal = normalizarTelefono(telefono);
    const claveHash = await generarHash(clave);

    const usuario = await bd.transaccion(async (tx) => {
      if (await repo.buscarPorCorreo(tx, correoNormal)) {
        throw errorConflicto('CORREO_EN_USO', 'Ya existe una cuenta con ese correo.');
      }
      const existente = await clientesRepo.buscarPorTelefono(tx, telefonoNormal, { bloquear: true });
      if (existente?.usuario_id) {
        throw errorConflicto('TELEFONO_EN_USO', 'Ese teléfono ya está vinculado a otra cuenta.');
      }
      const nuevo = await repo.crearUsuario(tx, { correo: correoNormal, claveHash, nombre, rol: 'cliente' });
      const cliente = existente
        ? await clientesRepo.vincularUsuario(tx, existente.id, nuevo.id)
        : await clientesRepo.crear(tx, { nombre, telefono: telefonoNormal, usuarioId: nuevo.id });
      return { ...nuevo, clienteId: cliente.id, vinculado: Boolean(existente) };
    });

    return {
      token: firmarToken(usuario, config),
      usuario: usuarioPublico(usuario),
      clienteVinculado: usuario.vinculado,
    };
  };

  const perfil = async (usuario) => {
    if (!usuario) throw errorNoEncontrado();
    return usuarioPublico(usuario);
  };

  return { iniciarSesion, registrar, perfil };
};
