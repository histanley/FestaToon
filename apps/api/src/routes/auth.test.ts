import { afterEach, describe, expect, it } from 'vitest';
import { InMemoryOperatorRepository } from '../repositories/operator.repository.js';
import { buildServer } from '../server.js';

describe('Rotas de autenticação (/v1/auth)', () => {
  const appsToClose: Array<{ close: () => Promise<void> }> = [];

  afterEach(async () => {
    while (appsToClose.length > 0) {
      const app = appsToClose.pop();
      if (app) {
        await app.close();
      }
    }
  });

  function createTestApp(rateLimitMax = 50) {
    const repository = new InMemoryOperatorRepository();
    const app = buildServer({
      repository,
      authRateLimitMax: rateLimitMax,
      authConfig: {
        accessSecret: 'test-access-secret-com-32-caracteres-min',
        refreshSecret: 'test-refresh-secret-com-32-caracteres-min',
        accessTtlSeconds: 300,
        refreshTtlSeconds: 3600,
      },
    });
    appsToClose.push(app);
    return { app, repository };
  }

  it('cadastra um Owner com senha hash Argon2id, realiza login e protege /me', async () => {
    const { app, repository } = createTestApp();

    const registerResponse = await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: {
        name: 'Studio Caricatura',
        email: 'studio@festatoon.local',
        password: 'senha-super-segura',
      },
    });

    expect(registerResponse.statusCode).toBe(201);
    const registerBody = registerResponse.json() as {
      accessToken: string;
      refreshToken: string;
      expiresInSeconds: number;
      owner: { id: string; email: string; name: string };
    };
    expect(registerBody.owner.email).toBe('studio@festatoon.local');
    expect(registerBody.accessToken.length).toBeGreaterThan(20);
    expect(registerBody.refreshToken.length).toBeGreaterThan(20);

    const savedOwner = await repository.findOwnerByEmail('studio@festatoon.local');
    expect(savedOwner?.passwordHash.startsWith('$argon2id$')).toBe(true);

    const loginResponse = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: {
        email: 'studio@festatoon.local',
        password: 'senha-super-segura',
      },
    });
    expect(loginResponse.statusCode).toBe(200);

    const meResponse = await app.inject({
      method: 'GET',
      url: '/v1/auth/me',
      headers: {
        authorization: `Bearer ${registerBody.accessToken}`,
      },
    });
    expect(meResponse.statusCode).toBe(200);
    expect((meResponse.json() as { owner: { id: string } }).owner.id).toBe(registerBody.owner.id);
  });

  it('rejeita cadastro duplicado e senha incorreta com mensagens em pt-BR', async () => {
    const { app } = createTestApp();

    await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: {
        name: 'Operador Um',
        email: 'um@festatoon.local',
        password: 'senha-valida-123',
      },
    });

    const dup = await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: {
        name: 'Operador Um',
        email: 'um@festatoon.local',
        password: 'senha-valida-123',
      },
    });
    expect(dup.statusCode).toBe(409);
    expect((dup.json() as { message: string }).message).toContain('e-mail');

    const badLogin = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: {
        email: 'um@festatoon.local',
        password: 'senha-errada',
      },
    });
    expect(badLogin.statusCode).toBe(401);
  });

  it('rotaciona o refresh token e bloqueia reutilização ou token após logout', async () => {
    const { app } = createTestApp();

    const reg = await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: {
        name: 'Operador Refresh',
        email: 'refresh@festatoon.local',
        password: 'senha-valida-123',
      },
    });
    const firstTokens = reg.json() as { accessToken: string; refreshToken: string };

    const refreshed = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: firstTokens.refreshToken },
    });
    expect(refreshed.statusCode).toBe(200);
    const nextTokens = refreshed.json() as { accessToken: string; refreshToken: string };
    expect(nextTokens.refreshToken).not.toBe(firstTokens.refreshToken);

    const replay = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: firstTokens.refreshToken },
    });
    expect(replay.statusCode).toBe(401);

    const logout = await app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      payload: { refreshToken: nextTokens.refreshToken },
    });
    expect(logout.statusCode).toBe(204);

    const afterLogout = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: nextTokens.refreshToken },
    });
    expect(afterLogout.statusCode).toBe(401);
  });

  it('aplica rate limit nas rotas de autenticação retornando HTTP 429', async () => {
    const { app } = createTestApp(2);

    const first = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'a@b.com', password: '123' },
    });
    const second = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'a@b.com', password: '123' },
    });
    const third = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'a@b.com', password: '123' },
    });

    expect(first.statusCode).toBe(401);
    expect(second.statusCode).toBe(401);
    expect(third.statusCode).toBe(429);
    expect((third.json() as { message: string }).message).toContain('Muitas tentativas');
  });
});
