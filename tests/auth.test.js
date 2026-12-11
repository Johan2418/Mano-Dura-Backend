import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { ADMIN, crearEntorno } from './ayudante.js';
import { aplicarMigraciones } from '../src/compartido/migrador.js';
import { sembrar } from '../src/compartido/sembrado.js';
import { cargarConfig } from '../src/compartido/config.js';

let e;
beforeAll(async () => {
  e = await crearEntorno({ SEMBRAR_DEMO: 'true' });
});
afterAll(() => e.cerrar());

describe('infraestructura', () => {
  test('GET /salud verifica la base', async () => {
    const res = await e.agente.get('/salud');
    expect(res.status).toBe(200);
    expect(res.body.baseDatos).toBe('ok');
  });

  test('migraciones y sembrado son idempotentes', async () => {
    expect(await aplicarMigraciones(e.bd)).toEqual([]);
    await sembrar(e.bd, e.config);
    const { filas } = await e.bd.consulta(`SELECT
      (SELECT COUNT(*) FROM productos) AS productos,
      (SELECT COUNT(*) FROM usuarios WHERE rol = 'admin') AS admins`);
    expect(filas[0]).toEqual({ productos: 5, admins: 1 });
  });

  test('ruta inexistente devuelve 404 con formato de error', async () => {
    const res = await e.api(e.tokenAdmin).get('/no-existe');
    expect(res.status).toBe(404);
    expect(res.body.error.codigo).toBe('RUTA_NO_ENCONTRADA');
  });

  test('JSON mal formado devuelve 400', async () => {
    const res = await e.agente.post('/api/v1/auth/login').set('Content-Type', 'application/json').send('{"correo":');
    expect(res.status).toBe(400);
    expect(res.body.error.codigo).toBe('JSON_INVALIDO');
  });

  test('JWT_SECRETO es obligatorio en producción', () => {
    expect(() => cargarConfig({ NODE_ENV: 'production' })).toThrow(/JWT_SECRETO/);
  });
});

describe('login', () => {
  test('credenciales correctas devuelven token y usuario', async () => {
    const res = await e.agente.post('/api/v1/auth/login').send({ correo: ADMIN.correo.toUpperCase(), clave: ADMIN.clave });
    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.usuario).toMatchObject({ correo: ADMIN.correo, rol: 'admin' });
  });

  test('clave incorrecta devuelve 401', async () => {
    const res = await e.agente.post('/api/v1/auth/login').send({ correo: ADMIN.correo, clave: 'mala' });
    expect(res.status).toBe(401);
    expect(res.body.error.codigo).toBe('NO_AUTENTICADO');
  });

  test('clientes demo existen con clave 123456', async () => {
    const token = await e.login('ana@mitienda.com', '123456');
    const res = await e.api(token).get('/auth/yo');
    expect(res.body.usuario).toMatchObject({ rol: 'cliente', clienteId: expect.any(Number) });
  });

  test('GET /auth/yo sin token o con token inválido devuelve 401', async () => {
    expect((await e.api().get('/auth/yo')).status).toBe(401);
    expect((await e.api('basura').get('/auth/yo')).status).toBe(401);
  });

  test('un cliente no accede a rutas de administrador (403)', async () => {
    const { token } = await e.registrarCliente();
    const res = await e.api(token).get('/clientes');
    expect(res.status).toBe(403);
    expect(res.body.error.codigo).toBe('PROHIBIDO');
  });

  test('un administrador no puede crear reservas (403)', async () => {
    const res = await e.api(e.tokenAdmin).post('/reservas').send({ items: [{ productoId: 1, cantidad: 1 }] });
    expect(res.status).toBe(403);
  });
});

describe('registro', () => {
  test('crea usuario cliente y su cliente, con teléfono normalizado', async () => {
    const res = await e.agente.post('/api/v1/auth/registro').send({
      nombre: 'Marta',
      correo: 'marta@prueba.com',
      clave: '123456',
      telefono: '+593 98-765-4321',
    });
    expect(res.status).toBe(201);
    expect(res.body.usuario).toMatchObject({ rol: 'cliente', clienteId: expect.any(Number) });
    expect(res.body.clienteVinculado).toBe(false);
    const { filas } = await e.bd.consulta('SELECT telefono FROM clientes WHERE id = $1', [res.body.usuario.clienteId]);
    expect(filas[0].telefono).toBe('593987654321');
  });

  test('correo repetido devuelve 409 CORREO_EN_USO', async () => {
    const res = await e.agente
      .post('/api/v1/auth/registro')
      .send({ nombre: 'Otra', correo: 'MARTA@prueba.com', clave: '123456', telefono: '0911111111' });
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('CORREO_EN_USO');
  });

  test('datos inválidos devuelven 400 con detalles', async () => {
    const res = await e.agente.post('/api/v1/auth/registro').send({ nombre: 'X', correo: 'no-es-correo', clave: '1', telefono: '12' });
    expect(res.status).toBe(400);
    expect(res.body.error.codigo).toBe('VALIDACION');
    expect(res.body.error.detalles.length).toBeGreaterThanOrEqual(3);
  });

  test('vincula un cliente de mostrador con el mismo teléfono (flujo 7)', async () => {
    const mostrador = await e.api(e.tokenAdmin).post('/clientes').send({ nombre: 'Don Pepe', telefono: '099 555 1234' });
    expect(mostrador.status).toBe(201);
    expect(mostrador.body.cliente.tieneCuenta).toBe(false);
    await e.api(e.tokenAdmin).post(`/clientes/${mostrador.body.cliente.id}/cargos`).send({ monto: 7.5 });

    const res = await e.agente
      .post('/api/v1/auth/registro')
      .send({ nombre: 'José', correo: 'pepe@prueba.com', clave: '123456', telefono: '0995551234' });
    expect(res.status).toBe(201);
    expect(res.body.clienteVinculado).toBe(true);
    expect(res.body.usuario.clienteId).toBe(mostrador.body.cliente.id);

    const cuenta = await e.api(res.body.token).get('/cuenta');
    expect(cuenta.body.deuda).toBe(7.5);
    expect(cuenta.body.movimientos).toHaveLength(1);
  });

  test('teléfono ya vinculado a otra cuenta devuelve 409 TELEFONO_EN_USO', async () => {
    const res = await e.agente
      .post('/api/v1/auth/registro')
      .send({ nombre: 'Copia', correo: 'copia@prueba.com', clave: '123456', telefono: '0995551234' });
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('TELEFONO_EN_USO');
  });
});
