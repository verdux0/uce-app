import type { Request } from 'express';
import { pool, type Db } from '../../db.ts';

export type Severity = 'info' | 'warning' | 'critical';

export interface SecurityEvent {
  type: string;
  severity?: Severity;
  actorId?: string | null;
  targetId?: string | null;
  description?: string;
  /** Solo datos imprescindibles: nunca contraseñas, tokens ni datos personales innecesarios. */
  metadata?: Record<string, unknown>;
}

export async function logSecurity(event: SecurityEvent, req?: Request, db: Db = pool): Promise<void> {
  await db.query(
    `INSERT INTO security_log (event_type, severity, actor_id, target_id, ip, description, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      event.type,
      event.severity ?? 'info',
      event.actorId ?? req?.user?.id ?? null,
      event.targetId ?? null,
      req ? clientIp(req) : null,
      event.description ?? '',
      event.metadata ?? {},
    ],
  );
}

export function clientIp(req: Request): string | null {
  const ip = req.ip ?? null;
  return ip?.startsWith('::ffff:') ? ip.slice(7) : ip;
}
