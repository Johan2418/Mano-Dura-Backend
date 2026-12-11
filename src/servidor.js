/**
 * servidor.js — Punto de entrada: conecta a Postgres, abre el puerto y programa
 * el vencimiento periódico de reservas.
 */
import 'dotenv/config';
import { cargarConfig } from './compartido/config.js';
import { crearBdPg } from './compartido/bd.js';
import { crearNotificadorExpo } from './compartido/notificador.js';
import { eliminarToken } from './modulos/notificaciones/notificaciones.repositorio.js';
import { crearApp } from './app.js';

const iniciar = async () => {
  const config = cargarConfig();
  if (!config.urlBaseDatos) throw new Error('Falta la variable DATABASE_URL.');

  const bd = crearBdPg(config.urlBaseDatos);
  await bd.consulta('SELECT 1');

  const notificador = crearNotificadorExpo({
    accessToken: config.expoAccessToken,
    alTokenInvalido: (token) => eliminarToken(bd, token),
  });
  const app = crearApp({ bd, config, notificador });
  const { reservas } = app.locals.servicios;

  const vencer = async () => {
    try {
      const cantidad = await reservas.vencerReservasExpiradas();
      if (cantidad > 0) console.log(`[vencimiento] ${cantidad} reserva(s) vencida(s).`);
    } catch (error) {
      console.error('[vencimiento] Error:', error.message);
    }
  };
  await vencer();
  const temporizador = setInterval(vencer, config.intervaloVencimientoMinutos * 60 * 1000);

  const servidor = app.listen(config.puerto, () => console.log(`Mano Dura API escuchando en el puerto ${config.puerto}`));

  const apagar = (senal) => {
    console.log(`Recibido ${senal}: cerrando…`);
    clearInterval(temporizador);
    servidor.close(() => bd.cerrar().finally(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', apagar);
  process.on('SIGINT', apagar);
};

iniciar().catch((error) => {
  console.error(`No se pudo iniciar el servidor: ${error.message}`);
  process.exit(1);
});
