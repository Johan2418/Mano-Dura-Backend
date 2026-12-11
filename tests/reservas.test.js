import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { crearEntorno } from './ayudante.js';
import { calcularDiferencias, efectosDeEntrega, generarCodigo } from '../src/modulos/reservas/reservas.reglas.js';

let e;
let cliente;
beforeAll(async () => {
  e = await crearEntorno();
  cliente = await e.registrarCliente();
  await e.api(e.tokenAdmin).post('/push-tokens').send({ token: 'ExponentPushToken[admin-1]', plataforma: 'android' });
  await e.api(cliente.token).post('/push-tokens').send({ token: 'ExponentPushToken[cliente-1]', plataforma: 'android' });
});
afterAll(() => e.cerrar());

const admin = () => e.api(e.tokenAdmin);
const yo = () => e.api(cliente.token);
const reservar = (items, extra = {}) => yo().post('/reservas').send({ items, ...extra });

describe('reglas puras', () => {
  test('calcularDiferencias', () => {
    expect(calcularDiferencias([{ productoId: 1, cantidad: 2 }], [{ productoId: 1, cantidad: 5 }, { productoId: 2, cantidad: 1 }])).toEqual({
      1: 3,
      2: 1,
    });
  });
  test('generarCodigo produce 4 dígitos', () => {
    expect(generarCodigo(() => 0.0042)).toBe('0042');
  });
  test('efectosDeEntrega por forma de pago', () => {
    expect(efectosDeEntrega(10, 'efectivo')).toEqual({ cargo: 10, pago: 10 });
    expect(efectosDeEntrega(10, 'credito')).toEqual({ cargo: 10, pago: 0 });
    expect(efectosDeEntrega(10, 'parcial', 4)).toEqual({ cargo: 10, pago: 4 });
  });
});

describe('crear reserva', () => {
  test('descuenta stock, genera código y avisa a los administradores', async () => {
    const antes1 = await e.stockDe(1);
    const antes2 = await e.stockDe(2);
    const res = await reservar([{ productoId: 1, cantidad: 2 }, { productoId: 2, cantidad: 1 }, { productoId: 1, cantidad: 1 }], {
      nota: 'Sin bolsa',
    });
    expect(res.status).toBe(201);
    const r = res.body.reserva;
    expect(r).toMatchObject({ estado: 'Pendiente', nota: 'Sin bolsa', total: 6.1 });
    expect(r.codigo).toMatch(/^\d{4}$/);
    expect(r.items).toEqual([
      expect.objectContaining({ productoId: 1, cantidad: 3, precio: 1.2 }),
      expect.objectContaining({ productoId: 2, cantidad: 1, precio: 2.5 }),
    ]);
    expect(new Date(r.venceEn).getTime() - Date.now()).toBeGreaterThan(23 * 3600 * 1000);
    expect(await e.stockDe(1)).toBe(antes1 - 3);
    expect(await e.stockDe(2)).toBe(antes2 - 1);
    expect(e.notificador.enviados.at(-1)).toMatchObject({ titulo: 'Nuevo pedido', tokens: ['ExponentPushToken[admin-1]'] });
  });

  test('stock insuficiente: no se guarda nada (rollback completo)', async () => {
    const antes1 = await e.stockDe(1);
    const antesReservas = (await e.bd.consulta('SELECT COUNT(*) AS n FROM reservas')).filas[0].n;
    const res = await reservar([{ productoId: 1, cantidad: 1 }, { productoId: 3, cantidad: 999 }]);
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('STOCK_INSUFICIENTE');
    expect(await e.stockDe(1)).toBe(antes1);
    expect((await e.bd.consulta('SELECT COUNT(*) AS n FROM reservas')).filas[0].n).toBe(antesReservas);
  });

  test('producto inactivo devuelve 409 PRODUCTO_NO_DISPONIBLE', async () => {
    const creado = await admin().post('/productos').send({ nombre: 'Temporal', precio: 1, stock: 5 });
    await admin().delete(`/productos/${creado.body.producto.id}`);
    const res = await reservar([{ productoId: creado.body.producto.id, cantidad: 1 }]);
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('PRODUCTO_NO_DISPONIBLE');
  });

  test('carrito vacío y hora de retiro pasada devuelven 400', async () => {
    expect((await reservar([])).status).toBe(400);
    const res = await reservar([{ productoId: 1, cantidad: 1 }], { horaRetiro: '2020-01-01T10:00:00Z' });
    expect(res.status).toBe(400);
    expect(res.body.error.codigo).toBe('HORA_RETIRO_INVALIDA');
  });

  test('la hora de retiro extiende el vencimiento', async () => {
    const hora = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
    const res = await reservar([{ productoId: 4, cantidad: 1 }], { horaRetiro: hora });
    expect(res.status).toBe(201);
    expect(new Date(res.body.reserva.venceEn).getTime()).toBe(new Date(hora).getTime() + 24 * 3600 * 1000);
    await yo().post(`/reservas/${res.body.reserva.id}/cancelar`);
  });

  test('el administrador ve la reserva sin el código de retiro', async () => {
    const { body } = await reservar([{ productoId: 4, cantidad: 1 }]);
    const res = await admin().get(`/reservas/${body.reserva.id}`);
    expect(res.status).toBe(200);
    expect(res.body.reserva.codigo).toBeUndefined();
    expect(res.body.reserva.cliente.nombre).toBe(cliente.usuario.nombre);
    await admin().post(`/reservas/${body.reserva.id}/cancelar`);
  });
});

describe('transiciones', () => {
  test('el administrador avanza un paso por vez y el cliente recibe "Tu pedido está listo"', async () => {
    const { body } = await reservar([{ productoId: 5, cantidad: 1 }]);
    const id = body.reserva.id;
    const paso1 = await admin().post(`/reservas/${id}/avanzar`).send({});
    expect(paso1.body.reserva.estado).toBe('En preparación');
    const paso2 = await admin().post(`/reservas/${id}/avanzar`).send({ estado: 'Lista para retirar' });
    expect(paso2.body.reserva.estado).toBe('Lista para retirar');
    expect(e.notificador.enviados.at(-1)).toMatchObject({
      titulo: 'Tu pedido está listo',
      tokens: ['ExponentPushToken[cliente-1]'],
    });
    // Desde Lista no se avanza: hay que entregar con código
    const paso3 = await admin().post(`/reservas/${id}/avanzar`).send({});
    expect(paso3.status).toBe(409);
    expect(paso3.body.error.codigo).toBe('TRANSICION_INVALIDA');
  });

  test('no se puede saltar ni retroceder', async () => {
    const { body } = await reservar([{ productoId: 5, cantidad: 1 }]);
    const id = body.reserva.id;
    const salto = await admin().post(`/reservas/${id}/avanzar`).send({ estado: 'Lista para retirar' });
    expect(salto.status).toBe(409);
    await admin().post(`/reservas/${id}/avanzar`).send({});
    const atras = await admin().post(`/reservas/${id}/avanzar`).send({ estado: 'Pendiente' });
    expect(atras.status).toBe(409);
    await admin().post(`/reservas/${id}/cancelar`);
  });

  test('un cliente no puede avanzar su reserva', async () => {
    const { body } = await reservar([{ productoId: 5, cantidad: 1 }]);
    expect((await yo().post(`/reservas/${body.reserva.id}/avanzar`).send({})).status).toBe(403);
    await yo().post(`/reservas/${body.reserva.id}/cancelar`);
  });
});

describe('editar', () => {
  test('ajusta el stock por diferencia (subir, bajar, agregar y quitar productos)', async () => {
    const s1 = await e.stockDe(1);
    const s2 = await e.stockDe(2);
    const s4 = await e.stockDe(4);
    const { body } = await reservar([{ productoId: 1, cantidad: 2 }, { productoId: 2, cantidad: 2 }]);
    const id = body.reserva.id;
    const res = await yo()
      .put(`/reservas/${id}`)
      .send({ items: [{ productoId: 1, cantidad: 3 }, { productoId: 4, cantidad: 1 }], nota: 'Cambio' });
    expect(res.status).toBe(200);
    expect(res.body.reserva.nota).toBe('Cambio');
    expect(res.body.reserva.items.map((i) => [i.productoId, i.cantidad])).toEqual([
      [1, 3],
      [4, 1],
    ]);
    expect(await e.stockDe(1)).toBe(s1 - 3);
    expect(await e.stockDe(2)).toBe(s2);
    expect(await e.stockDe(4)).toBe(s4 - 1);
    const hist = await admin().get('/productos/2/movimientos-stock');
    expect(hist.body.movimientos[0]).toMatchObject({ motivo: 'edicion_reserva', delta: 2 });
    await yo().post(`/reservas/${id}/cancelar`);
  });

  test('si la edición pide más stock del disponible, no cambia nada', async () => {
    const { body } = await reservar([{ productoId: 3, cantidad: 1 }]);
    const s3 = await e.stockDe(3);
    const res = await yo().put(`/reservas/${body.reserva.id}`).send({ items: [{ productoId: 3, cantidad: 500 }] });
    expect(res.status).toBe(409);
    expect(await e.stockDe(3)).toBe(s3);
    const actual = await yo().get(`/reservas/${body.reserva.id}`);
    expect(actual.body.reserva.items[0].cantidad).toBe(1);
    await yo().post(`/reservas/${body.reserva.id}/cancelar`);
  });

  test('solo mientras está Pendiente', async () => {
    const { body } = await reservar([{ productoId: 3, cantidad: 1 }]);
    await admin().post(`/reservas/${body.reserva.id}/avanzar`).send({});
    const res = await yo().put(`/reservas/${body.reserva.id}`).send({ items: [{ productoId: 3, cantidad: 2 }] });
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('RESERVA_NO_EDITABLE');
    await admin().post(`/reservas/${body.reserva.id}/cancelar`);
  });
});

describe('cancelar', () => {
  test('el cliente cancela en Pendiente o En preparación y el stock vuelve', async () => {
    const s5 = await e.stockDe(5);
    const a = (await reservar([{ productoId: 5, cantidad: 1 }])).body.reserva;
    const b = (await reservar([{ productoId: 5, cantidad: 1 }])).body.reserva;
    await admin().post(`/reservas/${b.id}/avanzar`).send({});
    expect((await yo().post(`/reservas/${a.id}/cancelar`)).body.reserva.estado).toBe('Cancelada');
    expect((await yo().post(`/reservas/${b.id}/cancelar`)).body.reserva.estado).toBe('Cancelada');
    expect(await e.stockDe(5)).toBe(s5);
  });

  test('el cliente no cancela una reserva Lista; el administrador sí', async () => {
    const s5 = await e.stockDe(5);
    const r = (await reservar([{ productoId: 5, cantidad: 2 }])).body.reserva;
    await admin().post(`/reservas/${r.id}/avanzar`).send({});
    await admin().post(`/reservas/${r.id}/avanzar`).send({});
    expect((await yo().post(`/reservas/${r.id}/cancelar`)).status).toBe(409);
    const res = await admin().post(`/reservas/${r.id}/cancelar`);
    expect(res.body.reserva.estado).toBe('Cancelada');
    expect(await e.stockDe(5)).toBe(s5);
  });

  test('un estado final no admite más cambios', async () => {
    const r = (await reservar([{ productoId: 5, cantidad: 1 }])).body.reserva;
    await yo().post(`/reservas/${r.id}/cancelar`);
    const s5 = await e.stockDe(5);
    const otra = await admin().post(`/reservas/${r.id}/cancelar`);
    expect(otra.status).toBe(409);
    expect(otra.body.error.codigo).toBe('TRANSICION_INVALIDA');
    expect((await admin().post(`/reservas/${r.id}/avanzar`).send({})).status).toBe(409);
    expect(await e.stockDe(5)).toBe(s5);
  });
});

describe('códigos únicos', () => {
  test('las reservas activas no repiten código', async () => {
    await admin().post('/productos/1/reposicion').send({ cantidad: 50 });
    const codigos = [];
    for (let i = 0; i < 15; i++) {
      const res = await reservar([{ productoId: 1, cantidad: 1 }]);
      expect(res.status).toBe(201);
      codigos.push(res.body.reserva.codigo);
    }
    expect(new Set(codigos).size).toBe(codigos.length);
  });
});
