# Seguridad, roles, stored procedures y ORM - Proyecto 3

## Roles definidos en PostgreSQL

`database/db.sql` crea exactamente cinco roles de seguridad con `CREATE ROLE`. Todos son puestos internos; `cliente` es una tabla de negocio y no cuenta como rol.

| Rol DBMS | Usuario de prueba | Responsabilidad | Acceso principal |
|---|---|---|---|
| `kstore_administrador` | `emily@kstoregalaxy.gt` / `admin123` | Control total | CRUD completo, eliminacion de catalogo, equipo, ventas, reportes y procedures |
| `kstore_gerente` | `mateo.lee@kstoregalaxy.gt` / `gerente123` | Gestion operativa | Catalogo, proveedores, ventas, reportes y creacion de supervisor/cajero/inventario |
| `kstore_supervisor` | `valeria.choi@kstoregalaxy.gt` / `supervisor123` | Supervision de tienda | Ventas, clientes, reposicion, reportes y creacion de cajero/inventario |
| `kstore_cajero` | `luis.angel@kstoregalaxy.gt` / `empleado123` | Caja | Clientes, ventas y consulta de catalogo |
| `kstore_bodeguero` | `camila@kstoregalaxy.gt` / `bodega123` | Inventario | Catalogo, proveedores y reposicion de stock |

Jerarquia de creacion de equipo:

- Administrador puede crear cualquier puesto.
- Gerente solo puede crear Supervisor, Empleado de caja y Encargado de inventario.
- Supervisor solo puede crear Empleado de caja y Encargado de inventario.
- Cajero e Inventario no pueden crear puestos.

## Stored procedures invocados desde backend

| Procedure | Ruta backend que lo invoca | Proposito |
|---|---|---|
| `sp_crear_cliente` | `POST /api/customers` | Crear cliente de negocio con NIT opcional |
| `sp_crear_empleado` | `POST /api/employees` | Crear usuario interno y credencial |
| `sp_crear_proveedor` | `POST /api/providers` | Crear proveedor con parametros de entrada/salida y manejo de excepciones |
| `sp_reponer_stock` | `POST /api/products/:id/restock` | Aumentar inventario |
| `sp_registrar_venta` | `POST /api/sales` | Registrar compra, detalle y descuento de stock |

`sp_registrar_venta` valida items, bloquea productos con `FOR UPDATE`, descuenta stock, inserta detalle y termina con `COMMIT`. Si hay error de datos o stock insuficiente, ejecuta `ROLLBACK`.

## ORM

Drizzle ORM esta configurado en `backend/src/orm.ts`. El backend usa ORM en autenticacion, listados, CRUD de catalogo, reportes y CSV. Los `CALL` a stored procedures se mantienen porque PostgreSQL requiere esa sintaxis para invocar procedures.

## Proteccion visible en UI

- Administrador ve todo y puede eliminar catalogo.
- Gerente ve ventas, reportes, proveedores, catalogo y equipo inferior.
- Supervisor ve ventas, clientes, reportes, reposicion y equipo operativo.
- Cajero ve productos/categorias, clientes y venta transaccional.
- Encargado de inventario ve productos/categorias, proveedores y reposicion, sin ventas ni reportes.
