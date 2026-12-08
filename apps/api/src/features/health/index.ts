import { Hono } from 'hono';

export interface HealthDeps {
  /** Whether the database answers. */
  databaseUp: () => Promise<boolean>;
}

/**
 * `GET /health`: the API answers, without waking the database (D-047, rule « never keep the
 * database awake »). `GET /health/db`: the database too, for a person checking by hand.
 */
export function healthRoutes(deps: HealthDeps): Hono {
  return new Hono()
    .get('/', (c) => c.json({ status: 'ok' }))
    .get('/db', async (c) => {
      const up = await deps.databaseUp();
      return c.json(
        { status: up ? 'ok' : 'degraded', database: up ? 'ok' : 'down' },
        up ? 200 : 503,
      );
    });
}
