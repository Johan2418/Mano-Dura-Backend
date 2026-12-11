/**
 * config.js — Lee y valida la configuración desde variables de entorno.
 *
 * Recibe el objeto de entorno (por defecto process.env) para poder probarse
 * con valores controlados.
 */

const SECRETO_DESARROLLO = 'secreto-solo-para-desarrollo';

const numero = (valor, porDefecto) => {
  if (valor === undefined || valor === '') return porDefecto;
  const n = Number(valor);
  return Number.isFinite(n) ? n : porDefecto;
};

export const cargarConfig = (entorno = process.env) => {
  const produccion = entorno.NODE_ENV === 'production';

  if (produccion && !entorno.JWT_SECRETO) {
    throw new Error('Falta la variable JWT_SECRETO (obligatoria en producción).');
  }

  return {
    produccion,
    puerto: numero(entorno.PORT, 3000),
    urlBaseDatos: entorno.DATABASE_URL || '',
    jwtSecreto: entorno.JWT_SECRETO || SECRETO_DESARROLLO,
    jwtExpiracion: entorno.JWT_EXPIRACION || '7d',
    corsOrigenes: (entorno.CORS_ORIGENES || '*')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    reservaHorasVencimiento: numero(entorno.RESERVA_HORAS_VENCIMIENTO, 24),
    limiteCreditoDefecto: numero(entorno.LIMITE_CREDITO_DEFECTO, 50),
    intervaloVencimientoMinutos: numero(entorno.INTERVALO_VENCIMIENTO_MINUTOS, 5),
    expoAccessToken: entorno.EXPO_ACCESS_TOKEN || '',
    limiteIntentosAuth: numero(entorno.LIMITE_INTENTOS_AUTH, 20),
    admin: {
      correo: entorno.ADMIN_CORREO || '',
      clave: entorno.ADMIN_CLAVE || '',
      nombre: entorno.ADMIN_NOMBRE || 'Administrador',
    },
    sembrarDemo: entorno.SEMBRAR_DEMO === 'true',
  };
};
