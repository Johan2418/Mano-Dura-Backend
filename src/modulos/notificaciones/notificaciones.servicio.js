/**
 * notificaciones.servicio.js — Registro de tokens y avisos push del negocio.
 *
 * Los avisos son "fail-soft": cualquier error se registra en el log y nunca
 * interrumpe la operación que los disparó.
 */
import { errorNoEncontrado } from '../../compartido/errores.js';
import * as repo from './notificaciones.repositorio.js';

export const crearNotificacionesServicio = ({ bd, notificador }) => {
  const enviarSeguro = async (obtenerTokens, mensaje) => {
    try {
      const tokens = await obtenerTokens();
      if (tokens.length > 0) await notificador.enviar(tokens, mensaje);
    } catch (error) {
      console.error('[push] No se pudo enviar el aviso:', error.message);
    }
  };

  const registrarToken = async (usuario, { token, plataforma }) => {
    const fila = await repo.guardarToken(bd, { usuarioId: usuario.id, token, plataforma });
    return { id: fila.id, token: fila.token, plataforma: fila.plataforma, actualizadoEn: fila.actualizado_en };
  };

  const eliminarToken = async (usuario, token) => {
    const borrados = await repo.eliminarTokenDeUsuario(bd, usuario.id, token);
    if (borrados === 0) throw errorNoEncontrado('El token no está registrado para tu usuario.');
  };

  const avisarAdmins = (mensaje) => enviarSeguro(() => repo.tokensDeAdmins(bd), mensaje);
  const avisarCliente = (clienteId, mensaje) => enviarSeguro(() => repo.tokensDeCliente(bd, clienteId), mensaje);

  return { registrarToken, eliminarToken, avisarAdmins, avisarCliente };
};
