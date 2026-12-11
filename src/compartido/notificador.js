/**
 * notificador.js — Envío de notificaciones push.
 *
 * Interfaz: { enviar(tokens, { titulo, cuerpo, datos }) } → Promise.
 * La implementación Expo responde de inmediato y envía en segundo plano; los errores
 * solo se registran en el log (nunca rompen la operación principal).
 */

/** Notificador que no envía nada (útil si no hay red o en desarrollo). */
export const crearNotificadorNulo = () => ({ enviar: async () => {} });

/**
 * Notificador real con expo-server-sdk.
 * alTokenInvalido(token) se llama cuando Expo informa DeviceNotRegistered.
 */
export const crearNotificadorExpo = ({ accessToken, alTokenInvalido = async () => {} } = {}) => {
  let clientePromesa;
  const obtenerCliente = () => {
    clientePromesa ??= import('expo-server-sdk').then(({ Expo }) => ({
      Expo,
      expo: new Expo(accessToken ? { accessToken } : {}),
    }));
    return clientePromesa;
  };

  const enviarAhora = async (tokens, { titulo, cuerpo, datos }) => {
    const { Expo, expo } = await obtenerCliente();
    const validos = tokens.filter((t) => Expo.isExpoPushToken(t));
    if (validos.length === 0) return;
    const mensajes = validos.map((to) => ({ to, sound: 'default', title: titulo, body: cuerpo, data: datos ?? {} }));
    let indice = 0;
    for (const lote of expo.chunkPushNotifications(mensajes)) {
      const tickets = await expo.sendPushNotificationsAsync(lote);
      for (const ticket of tickets) {
        const token = mensajes[indice++].to;
        if (ticket.status === 'error') {
          console.error(`[push] Error para ${token.slice(0, 22)}…: ${ticket.message}`);
          if (ticket.details?.error === 'DeviceNotRegistered') await alTokenInvalido(token);
        }
      }
    }
  };

  return {
    enviar: async (tokens, mensaje) => {
      if (!tokens?.length) return;
      enviarAhora(tokens, mensaje).catch((error) => console.error('[push] Falló el envío:', error.message));
    },
  };
};
