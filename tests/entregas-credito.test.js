import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { crearEntorno, dejarLista } from './ayudante.js';

let e;
beforeAll(async () => {
  e = await crearEntorno({ LIMITE_CREDITO_DEFECTO: '10' });
  await e.api(e.tokenAdmin).post('/productos/1/reposicion').send({ cantidad: 100 });
});
afterAll(() => e.cerrar());

const admin = () => e.api(e.tokenAdmin);

/** Crea un cliente nuevo con una reserva Lista de `cantidad` aguas (1.20 c/u). */
const reservaLista = async (cantidad = 5) => {
  const c = await e.registrarCliente();
  const { body } = await e.api(c.token).post('/reservas').send({ items: [{ productoId: 1, cantidad }] });
  await dejarLista(e.api, e.tokenAdmin, body.reserva.id);
  return { c, reserva: body.reserva };
};

const deudaDe = async (token) => (await e.api(token).get('/cuenta')).body.deuda;

describe('entregar', () => {
  test('código incorrecto: no se entrega', async () => {
    const { reserva } = await reservaLista();
    const otro = reserva.codigo === '0000' ? '0001' : '0000';
    const res = await admin().post(`/reservas/${reserva.id}/entregar`).send({ codigo: otro, formaPago: 'efectivo' });
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('CODIGO_INCORRECTO');
    expect((await admin().get(`/reservas/${reserva.id}`)).body.reserva.estado).toBe('Lista para retirar');
  });

  test('solo desde "Lista para retirar"', async () => {
    const c = await e.registrarCliente();
    const { body } = await e.api(c.token).post('/reservas').send({ items: [{ productoId: 1, cantidad: 1 }] });
    const res = await admin().post(`/reservas/${body.reserva.id}/entregar`).send({ codigo: body.reserva.codigo, formaPago: 'efectivo' });
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('TRANSICION_INVALIDA');
  });

  test('efectivo: cargo y pago iguales, la deuda no cambia, el stock no vuelve', async () => {
    const { c, reserva } = await reservaLista(5);
    const stock = await e.stockDe(1);
    const res = await admin().post(`/reservas/${reserva.id}/entregar`).send({ codigo: reserva.codigo, formaPago: 'efectivo' });
    expect(res.status).toBe(200);
    expect(res.body.reserva).toMatchObject({ estado: 'Entregada', formaPago: 'efectivo', montoPagado: 6 });
    const cuenta = (await e.api(c.token).get('/cuenta')).body;
    expect(cuenta.deuda).toBe(0);
    expect(cuenta.movimientos.map((m) => [m.tipo, m.origen, m.monto])).toEqual(
      expect.arrayContaining([
        ['cargo', 'reserva', 6],
        ['pago', 'entrega', 6],
      ]),
    );
    expect(await e.stockDe(1)).toBe(stock);
    // Entregada es final
    expect((await admin().post(`/reservas/${reserva.id}/cancelar`)).status).toBe(409);
  });

  test('transferencia con comprobante adjunto', async () => {
    const { c, reserva } = await reservaLista(2);
    const archivo = await admin()
      .post('/archivos')
      .attach('archivo', Buffer.from('%PDF-1.4 captura'), { filename: 'c.pdf', contentType: 'application/pdf' });
    expect(archivo.status).toBe(201);
    const res = await admin()
      .post(`/reservas/${reserva.id}/entregar`)
      .send({ codigo: reserva.codigo, formaPago: 'transferencia', comprobanteArchivoId: archivo.body.archivo.id });
    expect(res.body.reserva.comprobanteArchivoId).toBe(archivo.body.archivo.id);
    expect(await deudaDe(c.token)).toBe(0);
  });

  test('crédito: solo cargo, la deuda aumenta', async () => {
    const { c, reserva } = await reservaLista(5);
    await admin().post(`/reservas/${reserva.id}/entregar`).send({ codigo: reserva.codigo, formaPago: 'credito' });
    expect(await deudaDe(c.token)).toBe(6);
  });

  test('parcial: la diferencia queda como deuda; monto inválido devuelve 400', async () => {
    const { c, reserva } = await reservaLista(5);
    for (const montoPagado of [undefined, 6, 7]) {
      const malo = await admin().post(`/reservas/${reserva.id}/entregar`).send({ codigo: reserva.codigo, formaPago: 'parcial', montoPagado });
      expect(malo.status).toBe(400);
    }
    const res = await admin()
      .post(`/reservas/${reserva.id}/entregar`)
      .send({ codigo: reserva.codigo, formaPago: 'parcial', montoPagado: 2.5 });
    expect(res.body.reserva.montoPagado).toBe(2.5);
    expect(await deudaDe(c.token)).toBe(3.5);
  });
});

describe('límite de crédito', () => {
  test('bloquea nuevas reservas si la deuda supera el límite', async () => {
    const { c, reserva } = await reservaLista(10); // 12.00 > límite 10
    await admin().post(`/reservas/${reserva.id}/entregar`).send({ codigo: reserva.codigo, formaPago: 'credito' });
    const res = await e.api(c.token).post('/reservas').send({ items: [{ productoId: 1, cantidad: 1 }] });
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('LIMITE_CREDITO_SUPERADO');
    expect(res.body.error.detalles).toEqual({ deuda: 12, limiteCredito: 10 });

    // El admin sube el límite personalizado y el cliente vuelve a poder reservar
    const subir = await admin().patch(`/clientes/${c.usuario.clienteId}/limite-credito`).send({ limiteCredito: 20 });
    expect(subir.body.cliente).toMatchObject({ limiteCredito: 20, limitePersonalizado: 20, deuda: 12 });
    expect((await e.api(c.token).post('/reservas').send({ items: [{ productoId: 1, cantidad: 1 }] })).status).toBe(201);

    // Volver al valor por defecto
    const quitar = await admin().patch(`/clientes/${c.usuario.clienteId}/limite-credito`).send({ limiteCredito: null });
    expect(quitar.body.cliente).toMatchObject({ limiteCredito: 10, limitePersonalizado: null });
  });

  test('deuda igual al límite todavía permite reservar', async () => {
    const c = await e.registrarCliente();
    await admin().post(`/clientes/${c.usuario.clienteId}/cargos`).send({ monto: 10 });
    expect((await e.api(c.token).post('/reservas').send({ items: [{ productoId: 1, cantidad: 1 }] })).status).toBe(201);
  });
});

describe('cuentas de clientes (administrador)', () => {
  test('cargo directo, ajuste con signo y detalle con historial', async () => {
    const m = await admin().post('/clientes').send({ nombre: 'Doña Rosa', telefono: '0987777777', limiteCredito: 30 });
    const id = m.body.cliente.id;
    expect((await admin().post(`/clientes/${id}/cargos`).send({ monto: 4, descripcion: 'Pan y leche' })).status).toBe(201);
    expect((await admin().post(`/clientes/${id}/ajustes`).send({ monto: -1.5 })).status).toBe(400); // falta descripción
    expect((await admin().post(`/clientes/${id}/ajustes`).send({ monto: -1.5, descripcion: 'Error de cobro' })).status).toBe(201);
    const det = await admin().get(`/clientes/${id}`);
    expect(det.body.cliente).toMatchObject({ nombre: 'Doña Rosa', deuda: 2.5, limiteCredito: 30, tieneCuenta: false });
    expect(det.body.cliente.movimientos.map((x) => [x.tipo, x.efecto])).toEqual([
      ['ajuste', -1.5],
      ['cargo', 4],
    ]);
    const lista = await admin().get('/clientes?busqueda=rosa');
    expect(lista.body.clientes).toHaveLength(1);
    expect(lista.body.clientes[0].deuda).toBe(2.5);
  });

  test('teléfono repetido de mostrador devuelve 409', async () => {
    const res = await admin().post('/clientes').send({ nombre: 'Otra Rosa', telefono: '098-777-7777' });
    expect(res.status).toBe(409);
  });

  test('el libro de movimientos no admite UPDATE ni DELETE', async () => {
    await expect(e.bd.consulta('UPDATE movimientos SET monto = 1')).rejects.toThrow(/no admite/);
    await expect(e.bd.consulta('DELETE FROM movimientos')).rejects.toThrow(/no admite/);
  });
});

describe('vencimiento', () => {
  test('una reserva vencida devuelve stock, no genera cargo y se marca al listar', async () => {
    const c = await e.registrarCliente();
    const stock = await e.stockDe(1);
    const { body } = await e.api(c.token).post('/reservas').send({ items: [{ productoId: 1, cantidad: 3 }] });
    await admin().post(`/reservas/${body.reserva.id}/avanzar`).send({});
    expect(await e.stockDe(1)).toBe(stock - 3);
    await e.bd.consulta(`UPDATE reservas SET vence_en = now() - interval '1 minute' WHERE id = $1`, [body.reserva.id]);

    const lista = await e.api(c.token).get('/reservas');
    expect(lista.body.reservas[0]).toMatchObject({ id: body.reserva.id, estado: 'Vencida' });
    expect(await e.stockDe(1)).toBe(stock);
    expect(await deudaDe(c.token)).toBe(0);
    const hist = await admin().get('/productos/1/movimientos-stock');
    expect(hist.body.movimientos[0]).toMatchObject({ motivo: 'vencimiento', delta: 3 });
    // Vencida es final
    expect((await admin().post(`/reservas/${body.reserva.id}/cancelar`)).status).toBe(409);
  });

  test('vencerReservasExpiradas() puede llamarse directamente (job)', async () => {
    const c = await e.registrarCliente();
    const { body } = await e.api(c.token).post('/reservas').send({ items: [{ productoId: 1, cantidad: 1 }] });
    await e.bd.consulta(`UPDATE reservas SET vence_en = now() - interval '1 second' WHERE id = $1`, [body.reserva.id]);
    const cantidad = await e.app.locals.servicios.reservas.vencerReservasExpiradas();
    expect(cantidad).toBe(1);
    expect(await e.app.locals.servicios.reservas.vencerReservasExpiradas()).toBe(0);
  });
});
