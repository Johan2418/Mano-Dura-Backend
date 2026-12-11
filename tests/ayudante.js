/**
 * ayudante.js — Entorno de prueba: PGlite en memoria con migraciones, sembrado,
 * app Express y notificador falso que registra los envíos.
 */
import request from 'supertest';
import { crearBdPglite } from '../src/compartido/bd.js';
import { aplicarMigraciones } from '../src/compartido/migrador.js';
import { cargarConfig } from '../src/compartido/config.js';
import { sembrar } from '../src/compartido/sembrado.js';
import { crearApp } from '../src/app.js';

export const ADMIN = { correo: 'admin@mitienda.com', clave: 'clave-admin-123' };

export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
export const PDF = Buffer.from('%PDF-1.4\n%prueba\n');

export const crearNotificadorFalso = () => {
  const enviados = [];
  return { enviados, enviar: async (tokens, mensaje) => enviados.push({ tokens, ...mensaje }) };
};

export const crearEntorno = async (variables = {}) => {
  const bd = await crearBdPglite();
  await aplicarMigraciones(bd);
  const config = cargarConfig({
    NODE_ENV: 'test',
    JWT_SECRETO: 'secreto-de-prueba',
    ADMIN_CORREO: ADMIN.correo,
    ADMIN_CLAVE: ADMIN.clave,
    ADMIN_NOMBRE: 'Admin',
    LIMITE_INTENTOS_AUTH: '1000',
    ...variables,
  });
  await sembrar(bd, config);
  const notificador = crearNotificadorFalso();
  const app = crearApp({ bd, config, notificador });
  const agente = request(app);

  const login = async (correo, clave) => {
    const res = await agente.post('/api/v1/auth/login').send({ correo, clave });
    if (res.status !== 200) throw new Error(`Login falló: ${JSON.stringify(res.body)}`);
    return res.body.token;
  };

  let contador = 0;
  const registrarCliente = async (datos = {}) => {
    contador += 1;
    const cuerpo = {
      nombre: `Cliente ${contador}`,
      correo: `cliente${contador}@prueba.com`,
      clave: '123456',
      telefono: `0991${String(contador).padStart(6, '0')}`,
      ...datos,
    };
    const res = await agente.post('/api/v1/auth/registro').send(cuerpo);
    if (res.status !== 201) throw new Error(`Registro falló: ${JSON.stringify(res.body)}`);
    return { token: res.body.token, usuario: res.body.usuario };
  };

  /** Atajos con token: api(token).get('/productos') */
  const api = (token) => {
    const con = (metodo) => (ruta) => {
      const req = agente[metodo](`/api/v1${ruta}`);
      return token ? req.set('Authorization', `Bearer ${token}`) : req;
    };
    return { get: con('get'), post: con('post'), put: con('put'), patch: con('patch'), delete: con('delete') };
  };

  const tokenAdmin = await login(ADMIN.correo, ADMIN.clave);

  const stockDe = async (productoId) =>
    (await bd.consulta('SELECT stock FROM productos WHERE id = $1', [productoId])).filas[0].stock;

  return { bd, config, app, agente, notificador, login, registrarCliente, api, tokenAdmin, stockDe, cerrar: () => bd.cerrar() };
};

/** Lleva una reserva hasta "Lista para retirar". */
export const dejarLista = async (api, tokenAdmin, reservaId) => {
  await api(tokenAdmin).post(`/reservas/${reservaId}/avanzar`).send({});
  await api(tokenAdmin).post(`/reservas/${reservaId}/avanzar`).send({});
};
