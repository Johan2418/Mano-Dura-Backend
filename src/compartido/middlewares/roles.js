/** roles.js — Restringe una ruta a uno o más roles ('admin', 'cliente'). */
import { errorNoAutenticado, errorProhibido } from '../errores.js';

export const requiereRol =
  (...roles) =>
  (req, _res, next) => {
    if (!req.usuario) throw errorNoAutenticado();
    if (!roles.includes(req.usuario.rol)) throw errorProhibido();
    next();
  };

export const soloAdmin = requiereRol('admin');
export const soloCliente = requiereRol('cliente');
