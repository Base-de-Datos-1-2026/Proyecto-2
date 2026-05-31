import { Elysia, t } from 'elysia';
import { cors } from '@elysia/cors';
import { openapi } from '@elysia/openapi';
import { asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  authenticate,
  createSession,
  deleteSession,
  expiredSessionCookie,
  hashPassword,
  readSession,
  type SessionUser,
  sessionCookie,
} from './auth';
import { pool } from './db';
import { toCsv } from './csv';
import {
  categoria,
  cliente,
  compra,
  detalleCompra,
  orm,
  producto,
  proveedor,
  rol,
  usuario,
  vistaResumenVentas,
} from './orm';

// ─── Types ────────────────────────────────────────────────────────────────────

type RouteSet = {
  status?: number | string;
  headers: Record<string, string | number>;
};

type SaleItem = {
  id_producto: number;
  cantidad: number;
};

// ─── Config ───────────────────────────────────────────────────────────────────

const port = Number(process.env.BACKEND_PORT ?? 3000);
const frontendOrigin = process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173';

const RoleId = {
  admin: 1,
  manager: 2,
  supervisor: 3,
  cashier: 4,
  inventory: 5,
} as const;

const RoleName = {
  admin: 'Administrador',
  manager: 'Gerente',
  supervisor: 'Supervisor de tienda',
  cashier: 'Empleado de caja',
  inventory: 'Encargado de inventario',
} as const;

// ─── Shared schemas ───────────────────────────────────────────────────────────

const IdParam = t.Object({ id: t.Numeric() });

const CategoryBody = t.Object({
  nombre_categoria: t.String({ minLength: 2 }),
  descripcion: t.String({ minLength: 2 }),
});

const ProductBody = t.Object({
  nombre_producto: t.String({ minLength: 2 }),
  id_categoria: t.Numeric(),
  id_proveedor: t.Numeric(),
  grupo_kpop: t.String({ minLength: 2 }),
  precio: t.Number({ minimum: 0 }),
  stock: t.Integer({ minimum: 0 }),
  descripcion: t.String({ minLength: 2 }),
});

const StockBody = t.Object({
  cantidad: t.Integer({ minimum: 1 }),
});

const CustomerBody = t.Object({
  nombre: t.String({ minLength: 2 }),
  correo: t.String({ format: 'email' }),
  numero: t.String({ minLength: 2 }),
  nit: t.Optional(t.String()),
});

const EmployeeBody = t.Object({
  nombre: t.String({ minLength: 2 }),
  correo: t.String({ format: 'email' }),
  numero: t.String({ minLength: 2 }),
  password: t.String({ minLength: 6 }),
  id_rol: t.Numeric(),
});

const ProviderBody = t.Object({
  nombre_proveedor: t.String({ minLength: 2 }),
  correo: t.String({ format: 'email' }),
  numero: t.String({ minLength: 2 }),
});

const LoginBody = t.Object({
  correo: t.String({ format: 'email' }),
  password: t.String({ minLength: 1 }),
});

const SaleItemSchema = t.Object({
  id_producto: t.Numeric(),
  cantidad: t.Integer({ minimum: 1 }),
});

const SaleBody = t.Object({
  id_cliente: t.Numeric(),
  id_empleado: t.Numeric(),
  metodo_pago: t.String({ minLength: 2 }),
  items: t.Array(SaleItemSchema, { minItems: 1 }),
});

// ─── App ──────────────────────────────────────────────────────────────────────

export const app = new Elysia()
  .use(cors({
    origin: frontendOrigin,
    credentials: true,
    allowedHeaders: ['Content-Type'],
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  }))
  .use(openapi())

  // ─── Health ────────────────────────────────────────────────────────────────

  .get('/api/health', async () => {
    await orm.select({ ok: rol.idRol }).from(rol).limit(1);
    return { ok: true, service: 'KStore Galaxy API' };
  }, {
    detail: { summary: 'Health check', tags: ['System'] },
  })

  // ─── Auth ──────────────────────────────────────────────────────────────────

  .post('/api/auth/login', async ({ body, set }) => {
    const user = await authenticate(body.correo, body.password);
    if (!user) {
      return fail(set, 'Credenciales incorrectas', 401);
    }
    const token = createSession(user);
    set.headers['Set-Cookie'] = sessionCookie(token);
    return { user };
  }, {
    body: LoginBody,
    detail: { summary: 'Login', tags: ['Auth'] },
  })

  .get('/api/auth/me', ({ headers }) => {
    const { user } = readSession(headers.cookie);
    return { user };
  }, {
    detail: { summary: 'Get current session user', tags: ['Auth'] },
  })

  .post('/api/auth/logout', ({ headers, set }) => {
    const { token } = readSession(headers.cookie);
    deleteSession(token);
    set.headers['Set-Cookie'] = expiredSessionCookie();
    return { message: 'Sesion cerrada' };
  }, {
    detail: { summary: 'Logout', tags: ['Auth'] },
  })

  // ─── Categories ────────────────────────────────────────────────────────────

  .get('/api/categories', async ({ headers, set }) => {
    if (!ensureAuth(headers.cookie, set)) return authError();
    const data = await orm
      .select({
        id_categoria: categoria.idCategoria,
        nombre_categoria: categoria.nombreCategoria,
        descripcion: categoria.descripcion,
      })
      .from(categoria)
      .orderBy(asc(categoria.idCategoria));
    return { data };
  }, {
    detail: { summary: 'List categories', tags: ['Categories'] },
  })

  .post('/api/categories', async ({ body, headers, set }) => {
    if (!ensureCatalogEditor(headers.cookie, set)) return accessError(set);
    try {
      const [data] = await orm.insert(categoria).values({
        nombreCategoria: body.nombre_categoria.trim(),
        descripcion: body.descripcion.trim(),
      }).returning({
        id_categoria: categoria.idCategoria,
        nombre_categoria: categoria.nombreCategoria,
        descripcion: categoria.descripcion,
      });
      return { data, message: 'Categoria creada con ORM' };
    } catch (error) {
      return databaseError(set, error);
    }
  }, {
    body: CategoryBody,
    detail: { summary: 'Create category', tags: ['Categories'] },
  })

  .put('/api/categories/:id', async ({ params: { id }, body, headers, set }) => {
    if (!ensureCatalogEditor(headers.cookie, set)) return accessError(set);
    try {
      const [data] = await orm.update(categoria)
        .set({
          nombreCategoria: body.nombre_categoria.trim(),
          descripcion: body.descripcion.trim(),
        })
        .where(eq(categoria.idCategoria, id))
        .returning({
          id_categoria: categoria.idCategoria,
          nombre_categoria: categoria.nombreCategoria,
          descripcion: categoria.descripcion,
        });
      if (!data) return fail(set, 'Categoria no encontrada', 404);
      return { data, message: 'Categoria actualizada con ORM' };
    } catch (error) {
      return databaseError(set, error);
    }
  }, {
    params: IdParam,
    body: CategoryBody,
    detail: { summary: 'Update category', tags: ['Categories'] },
  })

  .delete('/api/categories/:id', async ({ params: { id }, headers, set }) => {
    if (!ensureAdmin(headers.cookie, set)) return accessError(set);
    try {
      const [deleted] = await orm.delete(categoria)
        .where(eq(categoria.idCategoria, id))
        .returning({ id_categoria: categoria.idCategoria });
      if (!deleted) return fail(set, 'Categoria no encontrada', 404);
      return { message: 'Categoria eliminada con ORM' };
    } catch (error) {
      return databaseError(set, error);
    }
  }, {
    params: IdParam,
    detail: { summary: 'Delete category', tags: ['Categories'] },
  })

  // ─── Products ──────────────────────────────────────────────────────────────

  .get('/api/products', async ({ headers, set }) => {
    if (!ensureAuth(headers.cookie, set)) return authError();
    const data = await orm
      .select({
        id_producto: producto.idProducto,
        nombre_producto: producto.nombreProducto,
        id_categoria: producto.idCategoria,
        nombre_categoria: categoria.nombreCategoria,
        id_proveedor: producto.idProveedor,
        nombre_proveedor: proveedor.nombreProveedor,
        grupo_kpop: producto.grupoKpop,
        precio: producto.precio,
        stock: producto.stock,
        descripcion: producto.descripcion,
      })
      .from(producto)
      .innerJoin(categoria, eq(categoria.idCategoria, producto.idCategoria))
      .innerJoin(proveedor, eq(proveedor.idProveedor, producto.idProveedor))
      .orderBy(asc(producto.idProducto));
    return { data };
  }, {
    detail: { summary: 'List products', tags: ['Products'] },
  })

  .post('/api/products', async ({ body, headers, set }) => {
    if (!ensureCatalogEditor(headers.cookie, set)) return accessError(set);
    try {
      const [data] = await orm.insert(producto).values({
        nombreProducto: body.nombre_producto.trim(),
        idCategoria: body.id_categoria,
        idProveedor: body.id_proveedor,
        grupoKpop: body.grupo_kpop.trim(),
        precio: String(body.precio),
        stock: body.stock,
        descripcion: body.descripcion.trim(),
      }).returning({ id_producto: producto.idProducto });
      return { data, message: 'Producto creado con ORM' };
    } catch (error) {
      return databaseError(set, error);
    }
  }, {
    body: ProductBody,
    detail: { summary: 'Create product', tags: ['Products'] },
  })

  .put('/api/products/:id', async ({ params: { id }, body, headers, set }) => {
    if (!ensureCatalogEditor(headers.cookie, set)) return accessError(set);
    try {
      const [data] = await orm.update(producto)
        .set({
          nombreProducto: body.nombre_producto.trim(),
          idCategoria: body.id_categoria,
          idProveedor: body.id_proveedor,
          grupoKpop: body.grupo_kpop.trim(),
          precio: String(body.precio),
          stock: body.stock,
          descripcion: body.descripcion.trim(),
        })
        .where(eq(producto.idProducto, id))
        .returning({ id_producto: producto.idProducto });
      if (!data) return fail(set, 'Producto no encontrado', 404);
      return { data, message: 'Producto actualizado con ORM' };
    } catch (error) {
      return databaseError(set, error);
    }
  }, {
    params: IdParam,
    body: ProductBody,
    detail: { summary: 'Update product', tags: ['Products'] },
  })

  .delete('/api/products/:id', async ({ params: { id }, headers, set }) => {
    if (!ensureAdmin(headers.cookie, set)) return accessError(set);
    try {
      const [deleted] = await orm.delete(producto)
        .where(eq(producto.idProducto, id))
        .returning({ id_producto: producto.idProducto });
      if (!deleted) return fail(set, 'Producto no encontrado', 404);
      return { message: 'Producto eliminado con ORM' };
    } catch (error) {
      return databaseError(set, error);
    }
  }, {
    params: IdParam,
    detail: { summary: 'Delete product', tags: ['Products'] },
  })

  .post('/api/products/:id/restock', async ({ params: { id }, body, headers, set }) => {
    const user = ensureStockRole(headers.cookie, set);
    if (!user) return accessError(set);
    try {
      const result = await orm.execute<{ o_stock: number | null; o_mensaje: string }>(
        sql`CALL sp_reponer_stock(${id}, ${body.cantidad}, NULL, NULL)`,
      );
      const row = result.rows[0];
      if (!row?.o_stock) return fail(set, row?.o_mensaje ?? 'Producto no encontrado', 404);
      return { data: { stock: row.o_stock }, message: row.o_mensaje };
    } catch (error) {
      return databaseError(set, error);
    }
  }, {
    params: IdParam,
    body: StockBody,
    detail: { summary: 'Restock product with stored procedure', tags: ['Products'] },
  })

  // ─── Providers ─────────────────────────────────────────────────────────────

  .get('/api/providers', async ({ headers, set }) => {
    if (!ensureAuth(headers.cookie, set)) return authError();
    const data = await orm
      .select({
        id_proveedor: proveedor.idProveedor,
        nombre_proveedor: proveedor.nombreProveedor,
        correo: proveedor.correo,
        numero: proveedor.numero,
      })
      .from(proveedor)
      .orderBy(asc(proveedor.idProveedor));
    return { data };
  }, {
    detail: { summary: 'List providers', tags: ['Providers'] },
  })

  .post('/api/providers', async ({ body, headers, set }) => {
    const user = ensureProviderRole(headers.cookie, set);
    if (!user) return accessError(set);
    try {
      const result = await orm.execute<{ o_id_proveedor: number | null; o_mensaje: string }>(
        sql`CALL sp_crear_proveedor(
          ${body.nombre_proveedor.trim()},
          ${body.correo.trim().toLowerCase()},
          ${body.numero.trim()},
          NULL,
          NULL
        )`,
      );
      const row = result.rows[0];
      if (!row?.o_id_proveedor) return fail(set, row?.o_mensaje ?? 'No se pudo crear el proveedor', 409);
      return { data: { id_proveedor: row.o_id_proveedor }, message: row.o_mensaje };
    } catch (error) {
      return databaseError(set, error);
    }
  }, {
    body: ProviderBody,
    detail: { summary: 'Create provider', tags: ['Providers'] },
  })

  // ─── Customers ─────────────────────────────────────────────────────────────

  .get('/api/customers', async ({ headers, set }) => {
    const user = ensureSeller(headers.cookie, set);
    if (!user) return accessError(set);
    const data = await orm
      .select({
        id_usuario: cliente.idCliente,
        nombre: cliente.nombre,
        correo: cliente.correo,
        numero: cliente.numero,
        nit: cliente.nit,
      })
      .from(cliente)
      .orderBy(asc(cliente.idCliente));
    return { data };
  }, {
    detail: { summary: 'List customers', tags: ['Customers'] },
  })

  .post('/api/customers', async ({ body, headers, set }) => {
    const user = ensureSeller(headers.cookie, set);
    if (!user) return accessError(set);
    try {
      const result = await orm.execute<{ o_id_cliente: number | null; o_mensaje: string }>(
        sql`CALL sp_crear_cliente(
          ${body.nombre.trim()},
          ${body.correo.trim().toLowerCase()},
          ${body.numero.trim()},
          ${body.nit?.trim() ?? null},
          NULL,
          NULL
        )`,
      );
      const row = result.rows[0];
      if (!row?.o_id_cliente) return fail(set, row?.o_mensaje ?? 'No se pudo crear el cliente', 409);
      return { data: { id_usuario: row.o_id_cliente }, message: row.o_mensaje };
    } catch (error) {
      return databaseError(set, error);
    }
  }, {
    body: CustomerBody,
    detail: { summary: 'Create customer', tags: ['Customers'] },
  })

  // ─── Employees ─────────────────────────────────────────────────────────────

  .get('/api/employees', async ({ headers, set }) => {
    const user = ensureTeamManager(headers.cookie, set);
    if (!user) return accessError(set);
    const visibleRoles = visibleEmployeeRoles(user);
    const data = await orm
      .select({
        id_usuario: usuario.idUsuario,
        nombre: usuario.nombre,
        correo: usuario.correo,
        nombre_rol: rol.nombreRol,
      })
      .from(usuario)
      .innerJoin(rol, eq(rol.idRol, usuario.idRol))
      .where(inArray(rol.nombreRol, visibleRoles))
      .orderBy(asc(usuario.idUsuario));
    return { data };
  }, {
    detail: { summary: 'List employees', tags: ['Employees'] },
  })

  .post('/api/employees', async ({ body, headers, set }) => {
    const user = ensureTeamManager(headers.cookie, set);
    if (!user) return accessError(set);

    if (!creatableRoleIds(user).includes(Number(body.id_rol))) {
      return fail(set, 'No puede crear puestos iguales o superiores a su rol', 403);
    }

    try {
      const result = await orm.execute<{ o_id_empleado: number | null; o_mensaje: string }>(
        sql`CALL sp_crear_empleado(
          ${body.nombre.trim()},
          ${body.correo.trim().toLowerCase()},
          ${body.numero.trim()},
          ${Number(body.id_rol)},
          ${hashPassword(body.password.trim())},
          NULL,
          NULL
        )`,
      );
      const row = result.rows[0];
      if (!row?.o_id_empleado) return fail(set, row?.o_mensaje ?? 'No se pudo crear el empleado', 409);
      return { data: { id_usuario: row.o_id_empleado }, message: row.o_mensaje };
    } catch (error) {
      return databaseError(set, error);
    }
  }, {
    body: EmployeeBody,
    detail: { summary: 'Create employee', tags: ['Employees'] },
  })

  // ─── Sales ─────────────────────────────────────────────────────────────────

  .post('/api/sales', async ({ body, headers, set }) => {
    const user = ensureSeller(headers.cookie, set);
    if (!user) return accessError(set);
    try {
      const result = await orm.execute<{ o_id_compra: number | null; o_mensaje: string }>(
        sql`CALL sp_registrar_venta(
          ${body.id_cliente},
          ${body.id_empleado},
          ${body.metodo_pago.trim()},
          ${JSON.stringify(body.items)}::jsonb,
          NULL,
          NULL
        )`,
      );
      const row = result.rows[0];
      if (!row?.o_id_compra) return fail(set, row?.o_mensaje ?? 'ROLLBACK: error en venta', 400);
      return { data: { id_compra: row.o_id_compra }, message: row.o_mensaje };
    } catch (error) {
      return fail(set, error instanceof Error ? `ROLLBACK: ${error.message}` : 'ROLLBACK: error en venta', 400);
    }
  }, {
    body: SaleBody,
    detail: { summary: 'Register sale with transaction', tags: ['Sales'] },
  })

  // ─── Reports ───────────────────────────────────────────────────────────────

  .get('/api/reports/join/sales-detail', async ({ headers, set }) => {
    const user = ensureReportRole(headers.cookie, set);
    if (!user) return accessError(set);
    const total = sql<string>`SUM(${detalleCompra.cantidad} * ${detalleCompra.precioUnitario})`;
    const data = await orm
      .select({
        nombre_producto: producto.nombreProducto,
        grupo_kpop: producto.grupoKpop,
        nombre_categoria: categoria.nombreCategoria,
        unidades_vendidas: sql<string>`SUM(${detalleCompra.cantidad})`,
        compras: sql<string>`COUNT(DISTINCT ${detalleCompra.idCompra})`,
        total,
      })
      .from(detalleCompra)
      .innerJoin(producto, eq(producto.idProducto, detalleCompra.idProducto))
      .innerJoin(categoria, eq(categoria.idCategoria, producto.idCategoria))
      .groupBy(producto.idProducto, producto.nombreProducto, producto.grupoKpop, categoria.nombreCategoria)
      .orderBy(desc(total))
      .limit(100);
    return { data };
  }, { detail: { summary: 'Sales by product (JOIN)', tags: ['Reports'] } })

  .get('/api/reports/join/inventory', async ({ headers, set }) => {
    const user = ensureReportRole(headers.cookie, set);
    if (!user) return accessError(set);
    const valorInventario = sql<string>`SUM(${producto.stock} * ${producto.precio})`;
    const data = await orm
      .select({
        nombre_proveedor: proveedor.nombreProveedor,
        correo: proveedor.correo,
        numero: proveedor.numero,
        productos: sql<string>`COUNT(${producto.idProducto})`,
        unidades_disponibles: sql<string>`SUM(${producto.stock})`,
        valor_inventario: valorInventario,
        stock_minimo: sql<number>`MIN(${producto.stock})`,
        stock_maximo: sql<number>`MAX(${producto.stock})`,
      })
      .from(producto)
      .innerJoin(proveedor, eq(proveedor.idProveedor, producto.idProveedor))
      .groupBy(proveedor.idProveedor, proveedor.nombreProveedor, proveedor.correo, proveedor.numero)
      .orderBy(desc(valorInventario));
    return { data };
  }, { detail: { summary: 'Inventory by provider (JOIN)', tags: ['Reports'] } })

  .get('/api/reports/join/customer-purchases', async ({ headers, set }) => {
    const user = ensureReportRole(headers.cookie, set);
    if (!user) return accessError(set);
    const empleado = alias(usuario, 'empleado');
    const data = await orm
      .select({
        id_compra: compra.idCompra,
        cliente: cliente.nombre,
        nit: cliente.nit,
        empleado: empleado.nombre,
        fecha_compra: compra.fechaCompra,
        total: sql<string>`SUM(${detalleCompra.cantidad} * ${detalleCompra.precioUnitario})`,
      })
      .from(compra)
      .innerJoin(cliente, eq(cliente.idCliente, compra.idCliente))
      .innerJoin(empleado, eq(empleado.idUsuario, compra.idEmpleado))
      .innerJoin(detalleCompra, eq(detalleCompra.idCompra, compra.idCompra))
      .groupBy(compra.idCompra, cliente.nombre, cliente.nit, empleado.nombre, compra.fechaCompra)
      .orderBy(desc(compra.fechaCompra))
      .limit(50);
    return { data };
  }, { detail: { summary: 'Customer purchase history (JOIN)', tags: ['Reports'] } })

  .get('/api/reports/subquery/low-stock', async ({ headers, set }) => {
    const user = ensureReportRole(headers.cookie, set);
    if (!user) return accessError(set);
    const promedioStock = sql<string>`ROUND((SELECT AVG(${producto.stock}) FROM ${producto}), 2)`;
    const data = await orm
      .select({
        id_producto: producto.idProducto,
        nombre_producto: producto.nombreProducto,
        grupo_kpop: producto.grupoKpop,
        stock: producto.stock,
        promedio_stock: promedioStock,
      })
      .from(producto)
      .where(sql`${producto.stock} < (SELECT AVG(${producto.stock}) FROM ${producto})`)
      .orderBy(asc(producto.stock));
    return { data };
  }, { detail: { summary: 'Low stock alert (subquery)', tags: ['Reports'] } })

  .get('/api/reports/subquery/frequent-customers', async ({ headers, set }) => {
    const user = ensureReportRole(headers.cookie, set);
    if (!user) return accessError(set);
    const compras = sql<string>`COUNT(${compra.idCompra})`;
    const data = await orm
      .select({
        id_usuario: cliente.idCliente,
        nombre: cliente.nombre,
        correo: cliente.correo,
        nit: cliente.nit,
        compras,
      })
      .from(cliente)
      .innerJoin(compra, eq(compra.idCliente, cliente.idCliente))
      .groupBy(cliente.idCliente, cliente.nombre, cliente.correo, cliente.nit)
      .having(sql`COUNT(${compra.idCompra}) >= 2`)
      .orderBy(desc(compras), asc(cliente.nombre));
    return { data };
  }, { detail: { summary: 'Frequent customers (subquery)', tags: ['Reports'] } })

  .get('/api/reports/aggregate/category-sales', async ({ headers, set }) => {
    const user = ensureReportRole(headers.cookie, set);
    if (!user) return accessError(set);
    const total = sql<string>`SUM(${detalleCompra.cantidad} * ${detalleCompra.precioUnitario})`;
    const data = await orm
      .select({
        nombre_categoria: categoria.nombreCategoria,
        compras: sql<string>`COUNT(DISTINCT ${compra.idCompra})`,
        unidades: sql<string>`SUM(${detalleCompra.cantidad})`,
        total,
      })
      .from(categoria)
      .innerJoin(producto, eq(producto.idCategoria, categoria.idCategoria))
      .innerJoin(detalleCompra, eq(detalleCompra.idProducto, producto.idProducto))
      .innerJoin(compra, eq(compra.idCompra, detalleCompra.idCompra))
      .groupBy(categoria.idCategoria, categoria.nombreCategoria)
      .having(sql`SUM(${detalleCompra.cantidad} * ${detalleCompra.precioUnitario}) > 100`)
      .orderBy(desc(total));
    return { data };
  }, { detail: { summary: 'Category sales (GROUP BY + HAVING)', tags: ['Reports'] } })

  .get('/api/reports/sales-summary', async ({ headers, set }) => {
    const user = ensureSeller(headers.cookie, set);
    if (!user) return accessError(set);
    const data = await orm
      .select({
        id_compra: vistaResumenVentas.idCompra,
        fecha_compra: vistaResumenVentas.fechaCompra,
        cliente: vistaResumenVentas.cliente,
        empleado: vistaResumenVentas.empleado,
        metodo_pago: vistaResumenVentas.metodoPago,
        estado: vistaResumenVentas.estado,
        productos_distintos: vistaResumenVentas.productosDistintos,
        unidades: vistaResumenVentas.unidades,
        total: vistaResumenVentas.total,
      })
      .from(vistaResumenVentas)
      .orderBy(desc(vistaResumenVentas.fechaCompra), desc(vistaResumenVentas.idCompra))
      .limit(100);
    return { data };
  }, { detail: { summary: 'Sales summary (VIEW)', tags: ['Reports'] } })

  .get('/api/reports/sales-summary.csv', async ({ headers, set }) => {
    const user = ensureReportRole(headers.cookie, set);
    if (!user) return accessError(set);
    const data = await orm
      .select({
        fechaCompra: vistaResumenVentas.fechaCompra,
        cliente: vistaResumenVentas.cliente,
        empleado: vistaResumenVentas.empleado,
        metodoPago: vistaResumenVentas.metodoPago,
        estado: vistaResumenVentas.estado,
        productosDistintos: vistaResumenVentas.productosDistintos,
        unidades: vistaResumenVentas.unidades,
        total: vistaResumenVentas.total,
      })
      .from(vistaResumenVentas)
      .orderBy(desc(vistaResumenVentas.fechaCompra), desc(vistaResumenVentas.idCompra))
      .limit(100);
    const rows = data.map((row) => ({
      Fecha: formatCsvTimestamp(row.fechaCompra),
      Cliente: row.cliente,
      Empleado: row.empleado,
      'Metodo de pago': row.metodoPago,
      Estado: row.estado,
      Productos: row.productosDistintos,
      Unidades: row.unidades,
      Total: formatQuetzales(row.total),
    }));
    set.headers['Content-Type'] = 'text/csv; charset=utf-8';
    set.headers['Content-Disposition'] = 'attachment; filename="kstore_galaxy_resumen_ventas.csv"';
    return `\uFEFF${toCsv(rows)}`;
  }, { detail: { summary: 'Export sales summary to CSV', tags: ['Reports'] } })

  .onError(({ error, set }) => {
    console.error(error);
    return fail(set, 'Error interno del servidor', 500);
  });

// ─── Start ────────────────────────────────────────────────────────────────────

app.listen({ port, hostname: '0.0.0.0' });
console.log(`KStore Galaxy API escuchando en http://localhost:${port}`);
console.log(`Documentacion OpenAPI: http://localhost:${port}/openapi`);

process.on('SIGTERM', async () => {
  await pool.end();
  process.exit(0);
});

// ─── Eden type export ─────────────────────────────────────────────────────────
// Import this type in the frontend for end-to-end type safety with Eden
export type App = typeof app;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function ensureAuth(cookieHeader: string | undefined, set: RouteSet): boolean {
  return Boolean(getAuthenticatedUser(cookieHeader, set));
}

function getAuthenticatedUser(cookieHeader: string | undefined, set: RouteSet): SessionUser | null {
  const { user } = readSession(cookieHeader);
  if (!user) { fail(set, 'Debe iniciar sesion', 401); return null; }
  return user;
}

function ensureSeller(cookieHeader: string | undefined, set: RouteSet): SessionUser | null {
  const user = getAuthenticatedUser(cookieHeader, set);
  if (!user) return null;
  if (!hasRole(user, [RoleName.admin, RoleName.manager, RoleName.supervisor, RoleName.cashier])) {
    fail(set, 'Solo personal de tienda puede realizar esta accion', 403);
    return null;
  }
  return user;
}

function ensureReportRole(cookieHeader: string | undefined, set: RouteSet): SessionUser | null {
  const user = getAuthenticatedUser(cookieHeader, set);
  if (!user) return null;
  if (!hasRole(user, [RoleName.admin, RoleName.manager, RoleName.supervisor])) {
    fail(set, 'Solo administradores, supervisores o gerentes pueden ver este reporte', 403);
    return null;
  }
  return user;
}

function ensureCatalogEditor(cookieHeader: string | undefined, set: RouteSet): SessionUser | null {
  const user = getAuthenticatedUser(cookieHeader, set);
  if (!user) return null;
  if (!hasRole(user, [RoleName.admin, RoleName.manager, RoleName.inventory])) {
    fail(set, 'Solo administradores, gerentes o inventario pueden editar catalogo', 403);
    return null;
  }
  return user;
}

function ensureProviderRole(cookieHeader: string | undefined, set: RouteSet): SessionUser | null {
  const user = getAuthenticatedUser(cookieHeader, set);
  if (!user) return null;
  if (!hasRole(user, [RoleName.admin, RoleName.manager, RoleName.inventory])) {
    fail(set, 'Solo administradores, gerentes o inventario pueden crear proveedores', 403);
    return null;
  }
  return user;
}

function ensureStockRole(cookieHeader: string | undefined, set: RouteSet): SessionUser | null {
  const user = getAuthenticatedUser(cookieHeader, set);
  if (!user) return null;
  if (!hasRole(user, [RoleName.admin, RoleName.manager, RoleName.supervisor, RoleName.inventory])) {
    fail(set, 'Solo administradores, gerentes, supervisores o inventario pueden reponer stock', 403);
    return null;
  }
  return user;
}

function ensureTeamManager(cookieHeader: string | undefined, set: RouteSet): SessionUser | null {
  const user = getAuthenticatedUser(cookieHeader, set);
  if (!user) return null;
  if (!hasRole(user, [RoleName.admin, RoleName.manager, RoleName.supervisor])) {
    fail(set, 'Solo administradores, gerentes o supervisores pueden administrar equipo', 403);
    return null;
  }
  return user;
}

function ensureAdmin(cookieHeader: string | undefined, set: RouteSet): SessionUser | null {
  const user = getAuthenticatedUser(cookieHeader, set);
  if (!user) return null;
  if (user.nombre_rol !== RoleName.admin) {
    fail(set, 'Solo administradores pueden realizar esta accion', 403);
    return null;
  }
  return user;
}

function hasRole(user: SessionUser, roles: readonly string[]): boolean {
  return roles.includes(user.nombre_rol);
}

function creatableRoleIds(user: SessionUser): number[] {
  if (user.nombre_rol === RoleName.admin) {
    return [RoleId.admin, RoleId.manager, RoleId.supervisor, RoleId.cashier, RoleId.inventory];
  }

  if (user.nombre_rol === RoleName.manager) {
    return [RoleId.supervisor, RoleId.cashier, RoleId.inventory];
  }

  if (user.nombre_rol === RoleName.supervisor) {
    return [RoleId.cashier, RoleId.inventory];
  }

  return [];
}

function visibleEmployeeRoles(user: SessionUser): string[] {
  if (user.nombre_rol === RoleName.admin) {
    return [RoleName.admin, RoleName.manager, RoleName.supervisor, RoleName.cashier, RoleName.inventory];
  }

  if (user.nombre_rol === RoleName.manager) {
    return [RoleName.supervisor, RoleName.cashier, RoleName.inventory];
  }

  if (user.nombre_rol === RoleName.supervisor) {
    return [RoleName.cashier, RoleName.inventory];
  }

  return [];
}

function fail(set: RouteSet, message: string, status: number) {
  set.status = status;
  return { error: message };
}

function authError() { return { error: 'Debe iniciar sesion' }; }

function accessError(set: RouteSet) {
  return { error: set.status === 403 ? 'No tiene permisos para realizar esta accion' : 'Debe iniciar sesion' };
}

function databaseError(set: RouteSet, error: unknown) {
  const pgError = error as { code?: string; message?: string };
  if (pgError.code === '23505') return fail(set, 'Ya existe un registro con un valor unico repetido', 409);
  if (pgError.code === '23503') return fail(set, 'No se puede eliminar o guardar: el registro esta relacionado con otros datos', 409);
  if (pgError.code === '23514') return fail(set, 'Los datos no cumplen una regla de validacion de la base de datos', 400);
  console.error(error);
  return fail(set, pgError.message ?? 'Error de base de datos', 500);
}

function formatCsvTimestamp(value: string | Date): string {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 16).replace('T', ' ');
  }

  return value.slice(0, 16).replace('T', ' ');
}

function formatQuetzales(value: string | number): string {
  const amount = Number(value);
  if (!Number.isFinite(amount)) {
    return `Q ${value}`;
  }

  return `Q ${amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
