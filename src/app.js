/**
 * app.js — Construye la aplicación Express con sus dependencias inyectadas.
 *
 * No abre el puerto (eso lo hace servidor.js), así las pruebas usan la misma app
 * con PGlite y un notificador falso.
 */
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';

import { crearAuthOpcional, crearRequiereAuth } from './compartido/middlewares/autenticacion.js';
import { crearManejoErrores, rutaNoEncontrada } from './compartido/middlewares/manejoErrores.js';
import { crearNotificadorNulo } from './compartido/notificador.js';

import { crearAuthServicio } from './modulos/auth/auth.servicio.js';
import { crearAuthRutas } from './modulos/auth/auth.rutas.js';
import { crearCuentasServicio } from './modulos/cuentas/cuentas.servicio.js';
import { crearCuentasRutas } from './modulos/cuentas/cuentas.rutas.js';
import { crearClientesServicio } from './modulos/clientes/clientes.servicio.js';
import { crearClientesRutas } from './modulos/clientes/clientes.rutas.js';
import { crearArchivosServicio } from './modulos/archivos/archivos.servicio.js';
import { crearArchivosRutas } from './modulos/archivos/archivos.rutas.js';
import { crearProductosServicio } from './modulos/productos/productos.servicio.js';
import { crearProductosRutas } from './modulos/productos/productos.rutas.js';
import { crearNotificacionesServicio } from './modulos/notificaciones/notificaciones.servicio.js';
import { crearNotificacionesRutas } from './modulos/notificaciones/notificaciones.rutas.js';
import { crearReservasServicio } from './modulos/reservas/reservas.servicio.js';
import { crearReservasRutas } from './modulos/reservas/reservas.rutas.js';
import { crearPagosServicio } from './modulos/pagos/pagos.servicio.js';
import { crearPagosRutas } from './modulos/pagos/pagos.rutas.js';

/** Crea los servicios de negocio (se exponen también para jobs y pruebas). */
export const crearServicios = ({ bd, config, notificador }) => {
  const avisos = crearNotificacionesServicio({ bd, notificador });
  const archivos = crearArchivosServicio({ bd });
  const cuentas = crearCuentasServicio({ bd, config });
  return {
    avisos,
    archivos,
    cuentas,
    auth: crearAuthServicio({ bd, config }),
    clientes: crearClientesServicio({ bd, cuentas }),
    productos: crearProductosServicio({ bd, archivos }),
    reservas: crearReservasServicio({ bd, config, cuentas, archivos, avisos }),
    pagos: crearPagosServicio({ bd, archivos, avisos }),
  };
};

export const crearApp = ({ bd, config, notificador = crearNotificadorNulo() }) => {
  const servicios = crearServicios({ bd, config, notificador });
  const requiereAuth = crearRequiereAuth({ bd, config });
  const authOpcional = crearAuthOpcional({ bd, config });
  const limitadorAuth = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: config.limiteIntentosAuth,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) =>
      res.status(429).json({ error: { codigo: 'DEMASIADOS_INTENTOS', mensaje: 'Demasiados intentos. Espera unos minutos.' } }),
  });

  const app = express();
  app.set('trust proxy', 1); // Render y otros hostings ponen un proxy delante
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigenes.includes('*') ? '*' : config.corsOrigenes }));
  app.use(express.json({ limit: '100kb' }));

  app.get('/salud', async (_req, res) => {
    try {
      await bd.consulta('SELECT 1');
      res.json({ estado: 'ok', baseDatos: 'ok', hora: new Date().toISOString() });
    } catch {
      res.status(503).json({ estado: 'error', baseDatos: 'sin conexión' });
    }
  });

  const api = express.Router();
  api.use('/auth', crearAuthRutas({ servicio: servicios.auth, requiereAuth, limitadorAuth }));
  api.use('/productos', crearProductosRutas({ servicio: servicios.productos, requiereAuth }));
  api.use('/reservas', crearReservasRutas({ servicio: servicios.reservas, requiereAuth }));
  api.use('/clientes', crearClientesRutas({ servicio: servicios.clientes, cuentas: servicios.cuentas, requiereAuth }));
  api.use('/cuenta', crearCuentasRutas({ servicio: servicios.cuentas, requiereAuth }));
  api.use('/pagos', crearPagosRutas({ servicio: servicios.pagos, requiereAuth }));
  api.use('/archivos', crearArchivosRutas({ servicio: servicios.archivos, requiereAuth, authOpcional }));
  api.use('/push-tokens', crearNotificacionesRutas({ servicio: servicios.avisos, requiereAuth }));
  app.use('/api/v1', api);

  app.use(rutaNoEncontrada);
  app.use(crearManejoErrores(config));

  app.locals.servicios = servicios;
  return app;
};
