import { drizzle } from 'drizzle-orm/node-postgres';
import {
  boolean,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  varchar,
} from 'drizzle-orm/pg-core';
import { pool } from './db';

export const orm = drizzle(pool);

export const rol = pgTable('rol', {
  idRol: integer('id_rol').primaryKey().generatedByDefaultAsIdentity(),
  nombreRol: varchar('nombre_rol', { length: 50 }).notNull(),
});

export const usuario = pgTable('usuario', {
  idUsuario: integer('id_usuario').primaryKey().generatedByDefaultAsIdentity(),
  idRol: integer('id_rol').notNull(),
  nombre: varchar('nombre', { length: 120 }).notNull(),
  correo: varchar('correo', { length: 120 }).notNull(),
  numero: varchar('numero', { length: 20 }).notNull(),
  activo: boolean('activo').notNull().default(true),
});

export const credencialUsuario = pgTable('credencial_usuario', {
  idUsuario: integer('id_usuario').primaryKey(),
  passwordHash: varchar('password_hash', { length: 64 }).notNull(),
});

export const cliente = pgTable('cliente', {
  idCliente: integer('id_cliente').primaryKey().generatedByDefaultAsIdentity(),
  nombre: varchar('nombre', { length: 120 }).notNull(),
  correo: varchar('correo', { length: 120 }).notNull(),
  numero: varchar('numero', { length: 20 }).notNull(),
  nit: varchar('nit', { length: 20 }),
});

export const categoria = pgTable('categoria', {
  idCategoria: integer('id_categoria').primaryKey().generatedByDefaultAsIdentity(),
  nombreCategoria: varchar('nombre_categoria', { length: 100 }).notNull(),
  descripcion: text('descripcion').notNull(),
});

export const proveedor = pgTable('proveedor', {
  idProveedor: integer('id_proveedor').primaryKey().generatedByDefaultAsIdentity(),
  nombreProveedor: varchar('nombre_proveedor', { length: 120 }).notNull(),
  correo: varchar('correo', { length: 120 }).notNull(),
  numero: varchar('numero', { length: 20 }).notNull(),
});

export const producto = pgTable('producto', {
  idProducto: integer('id_producto').primaryKey().generatedByDefaultAsIdentity(),
  nombreProducto: varchar('nombre_producto', { length: 140 }).notNull(),
  idCategoria: integer('id_categoria').notNull(),
  idProveedor: integer('id_proveedor').notNull(),
  grupoKpop: varchar('grupo_kpop', { length: 80 }).notNull(),
  precio: numeric('precio', { precision: 10, scale: 2 }).notNull(),
  stock: integer('stock').notNull(),
  descripcion: text('descripcion').notNull(),
});

export const compra = pgTable('compra', {
  idCompra: integer('id_compra').primaryKey().generatedByDefaultAsIdentity(),
  idCliente: integer('id_cliente').notNull(),
  idEmpleado: integer('id_empleado').notNull(),
  fechaCompra: timestamp('fecha_compra').notNull().defaultNow(),
  metodoPago: varchar('metodo_pago', { length: 30 }).notNull(),
  estado: varchar('estado', { length: 20 }).notNull().default('pagada'),
});

export const detalleCompra = pgTable('detalle_compra', {
  idCompra: integer('id_compra').notNull(),
  idProducto: integer('id_producto').notNull(),
  cantidad: integer('cantidad').notNull(),
  precioUnitario: numeric('precio_unitario', { precision: 10, scale: 2 }).notNull(),
});

export const vistaResumenVentas = pgTable('vista_resumen_ventas', {
  idCompra: integer('id_compra').notNull(),
  fechaCompra: timestamp('fecha_compra', { mode: 'string' }).notNull(),
  cliente: varchar('cliente', { length: 120 }).notNull(),
  empleado: varchar('empleado', { length: 120 }).notNull(),
  metodoPago: varchar('metodo_pago', { length: 30 }).notNull(),
  estado: varchar('estado', { length: 20 }).notNull(),
  productosDistintos: integer('productos_distintos').notNull(),
  unidades: integer('unidades').notNull(),
  total: numeric('total', { precision: 10, scale: 2 }).notNull(),
});
