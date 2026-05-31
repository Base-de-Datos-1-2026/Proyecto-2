import { createHash, randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { credencialUsuario, orm, rol, usuario } from './orm';

export type SessionUser = {
  id_usuario: number;
  id_rol: number;
  nombre_rol: string;
  nombre: string;
  correo: string;
};

const sessions = new Map<string, SessionUser>();

export function hashPassword(password: string): string {
  return createHash('sha256').update(password).digest('hex');
}

export async function authenticate(correo: string, password: string): Promise<SessionUser | null> {
  const [user] = await orm
    .select({
      id_usuario: usuario.idUsuario,
      id_rol: usuario.idRol,
      nombre_rol: rol.nombreRol,
      nombre: usuario.nombre,
      correo: usuario.correo,
    })
    .from(usuario)
    .innerJoin(rol, eq(rol.idRol, usuario.idRol))
    .where(and(
      eq(usuario.correo, correo.trim().toLowerCase()),
      eq(usuario.activo, true),
    ))
    .limit(1);

  if (!user) {
    return null;
  }

  const [employeePassword] = await orm
    .select({ password_hash: credencialUsuario.passwordHash })
    .from(credencialUsuario)
    .where(eq(credencialUsuario.idUsuario, user.id_usuario))
    .limit(1);

  if (!employeePassword || employeePassword.password_hash !== hashPassword(password)) {
    return null;
  }

  return {
    id_usuario: user.id_usuario,
    id_rol: user.id_rol,
    nombre_rol: user.nombre_rol,
    nombre: user.nombre,
    correo: user.correo,
  };
}

export function createSession(user: SessionUser): string {
  const token = randomUUID();
  sessions.set(token, user);
  return token;
}

export function deleteSession(token: string | null): void {
  if (token) {
    sessions.delete(token);
  }
}

export function readSession(cookieHeader: string | undefined): { token: string | null; user: SessionUser | null } {
  const token = parseCookie(cookieHeader).get('kpop_session') ?? null;
  return {
    token,
    user: token ? sessions.get(token) ?? null : null,
  };
}

export function sessionCookie(token: string): string {
  return `kpop_session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=86400`;
}

export function expiredSessionCookie(): string {
  return 'kpop_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0';
}

function parseCookie(cookieHeader: string | undefined): Map<string, string> {
  const cookies = new Map<string, string>();
  if (!cookieHeader) {
    return cookies;
  }

  for (const part of cookieHeader.split(';')) {
    const [rawKey, ...rawValue] = part.trim().split('=');
    if (!rawKey) {
      continue;
    }

    cookies.set(rawKey, decodeURIComponent(rawValue.join('=')));
  }

  return cookies;
}
