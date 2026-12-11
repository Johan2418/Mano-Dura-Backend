# Mano Dura — Backend (API v1)

API REST propia para la app móvil **Mano Dura** (tienda de barrio con reservas para retirar en el local y crédito "fiado"). Implementa la **visión v2** de `Mano-Dura/docs/LOGICA_DE_NEGOCIO.md`: roles administrador/cliente, reservas con stock apartado, clientes de mostrador, libro de movimientos (deuda calculada), comprobantes de pago y notificaciones push.

- **Stack:** Node.js 22 + Express 5, PostgreSQL (Neon) con `pg`, JWT propio (`jsonwebtoken` + `bcryptjs`), validación con `zod`, archivos guardados en Postgres (`BYTEA`), push con `expo-server-sdk`.
- **Sin servicios armados** (Supabase/Firebase) para base de datos, autenticación ni almacenamiento (decisión B).
- Referencia completa de endpoints: [`docs/API.md`](docs/API.md).

## Estructura

```
src/
  app.js                 Construye la app Express (dependencias inyectadas, sin listen)
  servidor.js            Conecta a Postgres, abre el puerto y programa el vencimiento
  compartido/            bd (adaptador pg/PGlite), config, errores, migrador, sembrado,
                         notificador push, middlewares (auth, roles, validación, subida, errores)
  modulos/
    auth/                registro, login, usuario actual
    productos/           catálogo, inventario, movimientos de stock, imagen
    reservas/            ciclo de vida, edición, cancelación, entrega, vencimiento
    clientes/            clientes de mostrador, límite de crédito (admin)
    cuentas/             libro de movimientos y deuda (cargo, pago, ajuste)
    pagos/               comprobantes por aprobar / aprobados / rechazados
    archivos/            almacenamiento propio (imágenes públicas, comprobantes privados)
    notificaciones/      tokens push y avisos
migraciones/             SQL numerado (001, 002, …)
scripts/                 migrar.js y sembrar.js
tests/                   Jest + Supertest sobre PGlite (Postgres embebido)
```

Cada módulo tiene `<modulo>.rutas.js` (HTTP y validación), `<modulo>.servicio.js` (reglas de negocio) y `<modulo>.repositorio.js` (solo SQL).

## Puesta en marcha local

Requisitos: Node 22 y una base PostgreSQL (Neon gratis sirve; ver abajo).

```bash
npm install
cp .env.example .env        # completa DATABASE_URL, JWT_SECRETO, ADMIN_CORREO y ADMIN_CLAVE
npm run migrar              # crea las tablas (idempotente)
npm run sembrar             # admin + 5 productos iniciales (+ clientes demo si SEMBRAR_DEMO=true)
npm run dev                 # http://localhost:3000  (node --watch)
```

Comprobar: `curl http://localhost:3000/salud` → `{"estado":"ok","baseDatos":"ok",…}`.

### Pruebas

```bash
npm test
```

Las pruebas usan **PGlite** (Postgres real embebido en memoria): no necesitan una base externa. Cada archivo de prueba crea su propia base, aplica las migraciones y siembra los datos.

## Base de datos en Neon

1. Crea una cuenta en <https://neon.tech> y un proyecto (región cercana a tu servidor de Render, por ejemplo `us-east`/`us-west`).
2. En **Connection Details** elige la base, el rol y la opción **Pooled connection**.
3. Copia la cadena; debe terminar en `?sslmode=require` (Neon puede añadir `&channel_binding=require`, también sirve):
   `postgresql://usuario:clave@ep-xxxx-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require`
4. Úsala como `DATABASE_URL`. Con `sslmode=require` el servidor activa SSL con verificación de certificado.
5. Ejecuta `npm run migrar` y `npm run sembrar` apuntando a esa URL (o deja que Render lo haga al iniciar).

## Despliegue en Render

**Opción A — Blueprint (`render.yaml`):**

1. Sube este proyecto a un repositorio de GitHub/GitLab.
2. En Render: **New → Blueprint**, elige el repositorio. Render lee `render.yaml`.
3. Completa las variables marcadas para pedir valor: `DATABASE_URL` (Neon), `ADMIN_CORREO`, `ADMIN_CLAVE` y, si lo usas, `EXPO_ACCESS_TOKEN`. `JWT_SECRETO` se genera solo.
4. Al desplegar: `npm ci --omit=dev` → `npm run migrar && npm run sembrar && npm start`. Las dos primeras son idempotentes (en el plan free no hay `preDeployCommand`).
5. Render revisa `GET /salud`. La URL pública queda como `https://mano-dura-api.onrender.com`; la app usará `https://…/api/v1`.

**Opción B — Docker:** `docker build -t mano-dura-api .` y `docker run -p 3000:3000 --env-file .env mano-dura-api`. El contenedor migra, siembra e inicia.

> En el plan free de Render el servicio "se duerme" sin tráfico. Por eso el vencimiento de reservas corre cada `INTERVALO_VENCIMIENTO_MINUTOS` **y además** antes de listar u obtener reservas.

## Variables de entorno

| Variable | Obligatoria | Por defecto | Uso |
|---|---|---|---|
| `DATABASE_URL` | Sí | — | Cadena de PostgreSQL (Neon con `sslmode=require`). |
| `JWT_SECRETO` | En producción | secreto de desarrollo | Firma de tokens. Sin ella, `NODE_ENV=production` no arranca. |
| `JWT_EXPIRACION` | No | `7d` | Vigencia del token. |
| `PORT` | No | `3000` | Puerto HTTP. |
| `NODE_ENV` | No | — | `production` oculta detalles internos de errores. |
| `CORS_ORIGENES` | No | `*` | Orígenes permitidos (lista separada por comas). |
| `ADMIN_CORREO`, `ADMIN_CLAVE`, `ADMIN_NOMBRE` | Para sembrar | `ADMIN_NOMBRE=Administrador` | Administrador inicial (se crea solo si no existe). |
| `SEMBRAR_DEMO` | No | `false` | `true` crea `ana@mitienda.com` y `luis@mitienda.com` (clave `123456`). |
| `RESERVA_HORAS_VENCIMIENTO` | No | `24` | Plazo para retirar. |
| `LIMITE_CREDITO_DEFECTO` | No | `50` | Límite para clientes sin límite propio. |
| `INTERVALO_VENCIMIENTO_MINUTOS` | No | `5` | Frecuencia del job de vencimiento. |
| `EXPO_ACCESS_TOKEN` | No | — | Solo si la cuenta de Expo exige token para enviar push. |
| `LIMITE_INTENTOS_AUTH` | No | `20` | Intentos de login/registro por IP cada 15 minutos. |

## Decisiones configurables (sección 3.6 del documento de negocio)

| Id | Decisión | Lo que hace este backend |
|---|---|---|
| A | ¿Deuda al reservar o al entregar? | **Al entregar** (resuelta). Cancelar o vencer no genera cargo. |
| A2 | Plazo para retirar / extensión | `RESERVA_HORAS_VENCIMIENTO` (24 h). Si el cliente elige `horaRetiro`, vence `horaRetiro + plazo`; editar la hora recalcula el vencimiento. No hay endpoint de extensión manual. |
| A3 | ¿Cliente cancela en "En preparación"? | **Sí**; desde "Lista para retirar" solo el administrador. Cambiar requiere editar `ESTADOS_CANCELABLES_POR_CLIENTE` en `reservas.reglas.js`. |
| C | Límite de crédito | Por cliente (`PATCH /clientes/:id/limite-credito`) con valor por defecto `LIMITE_CREDITO_DEFECTO` (50). Se bloquea reservar cuando la deuda es **mayor** que el límite. |
| D | Vencimiento de reservas | Igual que A2. Job periódico + vencimiento perezoso al consultar reservas. |
| E | Métodos de pago | Al entregar: `efectivo`, `transferencia`, `credito`, `parcial`. Pagos posteriores: comprobante subido por el cliente y aprobado por el administrador. |
| F | ¿Más de un administrador? | **Sí**: cualquier usuario con rol `admin`; todos reciben el aviso "Nuevo pedido". Hoy los administradores se crean por sembrado/SQL (no hay endpoint de alta de administradores). |

## Reglas clave implementadas

- **Stock:** nunca negativo (UPDATE condicional `stock + delta >= 0` + `CHECK`). Crear, editar, cancelar y vencer reservas corren en una transacción; si un producto falla, no se guarda nada. Todo cambio queda en `movimientos_stock`.
- **Código de retiro:** 4 dígitos, único entre reservas activas (índice único parcial + reintento con `SAVEPOINT`). **Solo el cliente dueño lo ve**: el administrador debe pedírselo para entregar.
- **Deuda:** `Σ cargos − Σ pagos + Σ ajustes` calculada siempre; la tabla `movimientos` rechaza `UPDATE`/`DELETE` por trigger.
- **Privacidad:** cada cliente solo ve sus reservas, pagos, cuenta y archivos; los de otro cliente responden **404** (no se revela que existen).
- **Push "fail-soft":** si Expo falla, la operación principal igual se completa; los tokens inválidos (`DeviceNotRegistered`) se borran.
