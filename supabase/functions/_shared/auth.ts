// Who is calling? Reads the caller's token, asks Supabase Auth to verify it, and checks staff permissions
// through the database function has_permission() (which also demands the second factor, aal2).
// A guest browser sends only the public anon key as its "token": that is NOT a user, so optionalUser() returns null.

import { adminClient, userClient } from './clients.ts';
import { AppError, fromDbError } from './errors.ts';

export type AuthUser = { id: string; email: string | null; authHeader: string };

/** The token from "Authorization: Bearer <token>", or null. */
export function bearerToken(req: Request): string | null {
  const m = /^Bearer\s+([A-Za-z0-9._-]{20,4096})$/i.exec((req.headers.get('authorization') || '').trim());
  return m ? m[1] : null;
}

/** The signed-in user, or null for a guest / an invalid or expired token. */
export async function optionalUser(req: Request): Promise<AuthUser | null> {
  const token = bearerToken(req);
  if (!token) return null;
  const { data, error } = await adminClient().auth.getUser(token);
  if (error || !data?.user) return null;
  return { id: data.user.id, email: data.user.email ?? null, authHeader: `Bearer ${token}` };
}

export async function requireUser(req: Request): Promise<AuthUser> {
  const user = await optionalUser(req);
  if (!user) throw new AppError('AUTH_REQUIRED');
  return user;
}

/** True only for an ACTIVE staff member whose role holds the permission and who passed the second factor. */
export async function hasPermission(user: AuthUser, permission: string): Promise<boolean> {
  const { data, error } = await userClient(user.authHeader).rpc('has_permission', { p_permission: permission });
  if (error) throw fromDbError(error);
  return data === true;
}

/** Signed in AND allowed. Throws AUTH_REQUIRED or FORBIDDEN. */
export async function requirePermission(req: Request, permission: string): Promise<AuthUser> {
  const user = await requireUser(req);
  if (!(await hasPermission(user, permission))) throw new AppError('FORBIDDEN');
  return user;
}

// END OF FILE
