/**
 * autenticacion.js — Verifica el JWT (Authorization: Bearer <token>) y carga el usuario.
 *
 * Deja en req.usuario: { id, correo, nombre, rol, clienteId }.
 * El usuario se relee de la base en cada petición para reflejar cambios de rol o vínculo.
 */
import jwt from 'jsonwebtoken';
import { errorNoAutenticado } from '../errores.js';

const extraerToken = (req) => {
  const cabecera = req.headers.authorization || '';
  const [tipo, token] = cabecera.split(' ');
  return tipo === 'Bearer' && token ? token : null;
};

const cargarUsuario = async (bd, id) => {
  const { filas } = await bd.consulta(
    `SELECT u.id, u.correo, u.nombre, u.rol, c.id AS cliente_id
       FROM usuarios u LEFT JOIN clientes c ON c.usuario_id = u.id
      WHERE u.id = $1`,
    [id],
  );
  const f = filas[0];
  return f ? { id: f.id, correo: f.correo, nombre: f.nombre, rol: f.rol, clienteId: f.cliente_id } : null;
};

const resolverUsuario = async (req, { bd, config }) => {
  const token = extraerToken(req);
  if (!token) return null;
  let carga;
  try {
    carga = jwt.verify(token, config.jwtSecreto);
  } catch {
    throw errorNoAutenticado('El token no es válido o expiró.');
  }
  const usuario = await cargarUsuario(bd, Number(carga.sub));
  if (!usuario) throw errorNoAutenticado('El usuario del token ya no existe.');
  return usuario;
};

/** Exige un token válido. */
export const crearRequiereAuth = (dependencias) => async (req, _res, next) => {
  const usuario = await resolverUsuario(req, dependencias);
  if (!usuario) throw errorNoAutenticado();
  req.usuario = usuario;
  next();
};

/** Carga el usuario si hay token; si no hay, continúa sin usuario. */
export const crearAuthOpcional = (dependencias) => async (req, _res, next) => {
  req.usuario = await resolverUsuario(req, dependencias);
  next();
};

export const firmarToken = (usuario, config) =>
  jwt.sign({ sub: String(usuario.id), rol: usuario.rol }, config.jwtSecreto, { expiresIn: config.jwtExpiracion });
