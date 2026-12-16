import { afterAll, describe, expect, it } from 'vitest';
import { CARICATURE_JOB_STATUSES } from '@festatoon/shared';
import { buildServer } from './server.js';

describe('@festatoon/api server', () => {
  const app = buildServer();

  afterAll(async () => {
    await app.close();
  });

  it('returns ok on GET /health', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/health',
    });

    expect(response.statusCode).toBe(200);
    const body = response.json() as { status: string; service: string; timestamp: string };
    expect(body.status).toBe('ok');
    expect(body.service).toBe('festatoon-api');
    expect(typeof body.timestamp).toBe('string');
  });

  it('returns the shared job statuses on GET /v1/meta/job-statuses', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/v1/meta/job-statuses',
    });

    expect(response.statusCode).toBe(200);
    const body = response.json() as { statuses: string[] };
    expect(body.statuses).toEqual([...CARICATURE_JOB_STATUSES]);
  });
});
