import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { PDF, PNG, crearEntorno } from './ayudante.js';

let e;
let ana;
let beto;
beforeAll(async () => {
  e = await crearEntorno();
  ana = await e.registrarCliente({ nombre: 'Ana' });
  beto = await e.registrarCliente({ nombre: 'Beto' });
  await e.api(e.tokenAdmin).post(`/clientes/${ana.usuario.clienteId}/cargos`).send({ monto: 20 });
  await e.api(ana.token).post('/push-tokens').send({ token: 'ExponentPushToken[ana]' });
});
afterAll(() => e.cerrar());

const admin = () => e.api(e.tokenAdmin);
const subir = (token, monto, archivo = PNG, tipo = 'image/png') =>
  e.api(token).post('/pagos').field('monto', String(monto)).attach('archivo', archivo, { filename: 'comp', contentType: tipo });
const deudaDe = async (token) => (await e.api(token).get('/cuenta')).body.deuda;

describe('comprobantes de pago', () => {
  let pagoId;

  test('subir comprobante crea un pago por aprobar y no cambia la deuda', async () => {
    const res = await subir(ana.token, 8);
    expect(res.status).toBe(201);
    expect(res.body.pago).toMatchObject({ estado: 'por_aprobar', monto: 8 });
    pagoId = res.body.pago.id;
    expect(await deudaDe(ana.token)).toBe(20);
  });

  test('sin archivo o con monto inválido devuelve 400', async () => {
    expect((await e.api(ana.token).post('/pagos').field('monto', '5')).status).toBe(400);
    expect((await subir(ana.token, -1)).status).toBe(400);
  });

  test('el administrador no sube comprobantes como cliente', async () => {
    expect((await subir(e.tokenAdmin, 5)).status).toBe(403);
  });

  test('aprobar registra el pago, baja la deuda y avisa al cliente', async () => {
    const res = await admin().post(`/pagos/${pagoId}/aprobar`);
    expect(res.status).toBe(200);
    expect(res.body.pago.estado).toBe('aprobado');
    expect(await deudaDe(ana.token)).toBe(12);
    expect(e.notificador.enviados.at(-1)).toMatchObject({ titulo: 'Tu pago fue aprobado', tokens: ['ExponentPushToken[ana]'] });
    const repetido = await admin().post(`/pagos/${pagoId}/aprobar`);
    expect(repetido.status).toBe(409);
    expect(repetido.body.error.codigo).toBe('PAGO_YA_REVISADO');
    expect(await deudaDe(ana.token)).toBe(12);
  });

  test('rechazar exige motivo y avisa al cliente con el motivo', async () => {
    const { body } = await subir(ana.token, 5, PDF, 'application/pdf');
    expect((await admin().post(`/pagos/${body.pago.id}/rechazar`).send({})).status).toBe(400);
    const res = await admin().post(`/pagos/${body.pago.id}/rechazar`).send({ motivo: 'Captura ilegible' });
    expect(res.body.pago).toMatchObject({ estado: 'rechazado', motivoRechazo: 'Captura ilegible' });
    expect(e.notificador.enviados.at(-1)).toMatchObject({ titulo: 'Tu pago fue rechazado', cuerpo: 'Motivo: Captura ilegible' });
    expect(await deudaDe(ana.token)).toBe(12);
    expect((await admin().post(`/pagos/${body.pago.id}/aprobar`)).status).toBe(409);
  });

  test('el administrador filtra por estado; el cliente no puede aprobar', async () => {
    const { body } = await subir(ana.token, 1);
    const pendientes = await admin().get('/pagos?estado=por_aprobar');
    expect(pendientes.body.pagos.map((p) => p.id)).toEqual([body.pago.id]);
    expect((await e.api(ana.token).post(`/pagos/${body.pago.id}/aprobar`)).status).toBe(403);
  });

  test('el administrador descarga el comprobante privado', async () => {
    const { body } = await e.api(ana.token).get('/pagos');
    const res = await admin().get(`/archivos/${body.pagos[0].archivoId}`);
    expect(res.status).toBe(200);
  });
});

describe('aislamiento entre clientes', () => {
  let reservaAna;
  let pagoAna;

  beforeAll(async () => {
    reservaAna = (await e.api(ana.token).post('/reservas').send({ items: [{ productoId: 1, cantidad: 1 }] })).body.reserva;
    pagoAna = (await e.api(ana.token).get('/pagos')).body.pagos[0];
  });

  test('Beto no ve ni modifica reservas de Ana', async () => {
    const b = e.api(beto.token);
    expect((await b.get(`/reservas/${reservaAna.id}`)).status).toBe(404);
    expect((await b.put(`/reservas/${reservaAna.id}`).send({ items: [{ productoId: 1, cantidad: 2 }] })).status).toBe(404);
    expect((await b.post(`/reservas/${reservaAna.id}/cancelar`)).status).toBe(404);
    expect((await b.get('/reservas')).body.reservas).toEqual([]);
    expect((await b.get(`/reservas?clienteId=${ana.usuario.clienteId}`)).body.reservas).toEqual([]);
    expect((await e.api(ana.token).get(`/reservas/${reservaAna.id}`)).body.reserva.estado).toBe('Pendiente');
  });

  test('Beto no ve pagos ni archivos de Ana', async () => {
    const b = e.api(beto.token);
    expect((await b.get(`/pagos/${pagoAna.id}`)).status).toBe(404);
    expect((await b.get('/pagos')).body.pagos).toEqual([]);
    expect((await b.get(`/archivos/${pagoAna.archivoId}`)).status).toBe(404);
    expect((await e.api().get(`/archivos/${pagoAna.archivoId}`)).status).toBe(404);
    expect((await e.api(ana.token).get(`/archivos/${pagoAna.archivoId}`)).status).toBe(200);
  });

  test('la cuenta de Beto solo muestra lo suyo', async () => {
    const res = await e.api(beto.token).get('/cuenta');
    expect(res.body).toMatchObject({ deuda: 0, movimientos: [] });
    expect(res.body.cliente.id).toBe(beto.usuario.clienteId);
  });
});

describe('push tokens', () => {
  test('registrar es idempotente y se reasigna al último usuario', async () => {
    const token = 'ExponentPushToken[compartido]';
    expect((await e.api(ana.token).post('/push-tokens').send({ token, plataforma: 'ios' })).status).toBe(201);
    expect((await e.api(beto.token).post('/push-tokens').send({ token, plataforma: 'ios' })).status).toBe(201);
    const { filas } = await e.bd.consulta('SELECT usuario_id FROM push_tokens WHERE token = $1', [token]);
    expect(filas).toEqual([{ usuario_id: beto.usuario.id }]);
  });

  test('solo el dueño puede quitar su token', async () => {
    const token = 'ExponentPushToken[compartido]';
    expect((await e.api(ana.token).delete('/push-tokens').send({ token })).status).toBe(404);
    expect((await e.api(beto.token).delete('/push-tokens').send({ token })).status).toBe(204);
  });

  test('un notificador que falla no rompe la operación', async () => {
    e.notificador.enviar = async () => {
      throw new Error('Expo caído');
    };
    const { body } = await subir(ana.token, 2);
    const res = await admin().post(`/pagos/${body.pago.id}/aprobar`);
    expect(res.status).toBe(200);
  });
});
