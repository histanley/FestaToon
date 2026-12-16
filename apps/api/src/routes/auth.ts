import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  LoginOwnerSchema,
  RefreshTokenSchema,
  RegisterOwnerSchema,
  type AuthOwnerProfile,
} from '@festatoon/shared';
import { AuthError, type AuthService } from '../services/auth.service.js';

declare module 'fastify' {
  interface FastifyRequest {
    authOwner?: AuthOwnerProfile;
  }
}

export interface AuthRoutesOptions {
  authService: AuthService;
  rateLimitMax?: number;
  rateLimitTimeWindow?: string | number;
}

/**
 * Extrai e valida o token Bearer do cabeçalho Authorization.
 */
export async function requireAuthOwner(
  request: FastifyRequest,
  reply: FastifyReply,
  authService: AuthService,
): Promise<AuthOwnerProfile | null> {
  const authorization = request.headers.authorization;
  if (!authorization || !authorization.startsWith('Bearer ')) {
    await reply.status(401).send({
      message: 'Autenticação obrigatória. Envie o token Bearer',
    });
    return null;
  }

  const token = authorization.slice('Bearer '.length).trim();
  if (!token) {
    await reply.status(401).send({
      message: 'Token de acesso ausente',
    });
    return null;
  }

  try {
    const owner = await authService.verifyAccessToken(token);
    request.authOwner = owner;
    return owner;
  } catch (error) {
    const message =
      error instanceof AuthError ? error.message : 'Token de autenticação inválido ou expirado';
    await reply.status(401).send({ message });
    return null;
  }
}

/**
 * Registra as rotas de autenticação de operador com rate limit dedicado.
 */
export async function registerAuthRoutes(
  app: FastifyInstance,
  options: AuthRoutesOptions,
): Promise<void> {
  const max = options.rateLimitMax ?? (Number(process.env.AUTH_RATE_LIMIT_MAX) || 20);
  const timeWindow = options.rateLimitTimeWindow ?? '1 minute';

  await app.register(rateLimit, {
    max,
    timeWindow,
    errorResponseBuilder: (_request, context) => ({
      statusCode: 429,
      message: `Muitas tentativas de autenticação. Aguarde ${Math.ceil(context.ttl / 1000)} segundos e tente novamente`,
    }),
  });

  app.post('/register', async (request, reply) => {
    const parsed = RegisterOwnerSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        message: parsed.error.issues[0]?.message ?? 'Dados inválidos para cadastro',
        issues: parsed.error.issues,
      });
    }

    try {
      const tokens = await options.authService.register(parsed.data);
      return reply.status(201).send(tokens);
    } catch (error) {
      if (error instanceof AuthError) {
        return reply.status(error.statusCode).send({ message: error.message });
      }
      throw error;
    }
  });

  app.post('/login', async (request, reply) => {
    const parsed = LoginOwnerSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        message: parsed.error.issues[0]?.message ?? 'Dados inválidos para login',
        issues: parsed.error.issues,
      });
    }

    try {
      const tokens = await options.authService.login(parsed.data);
      return reply.status(200).send(tokens);
    } catch (error) {
      if (error instanceof AuthError) {
        return reply.status(error.statusCode).send({ message: error.message });
      }
      throw error;
    }
  });

  app.post('/refresh', async (request, reply) => {
    const parsed = RefreshTokenSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        message: parsed.error.issues[0]?.message ?? 'Refresh token inválido',
        issues: parsed.error.issues,
      });
    }

    try {
      const tokens = await options.authService.refresh(parsed.data.refreshToken);
      return reply.status(200).send(tokens);
    } catch (error) {
      if (error instanceof AuthError) {
        return reply.status(error.statusCode).send({ message: error.message });
      }
      throw error;
    }
  });

  app.post('/logout', async (request, reply) => {
    const parsed = RefreshTokenSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        message: parsed.error.issues[0]?.message ?? 'Refresh token inválido',
      });
    }

    await options.authService.logout(parsed.data.refreshToken);
    return reply.status(204).send();
  });

  app.get('/me', async (request, reply) => {
    const owner = await requireAuthOwner(request, reply, options.authService);
    if (!owner) {
      return;
    }
    return reply.status(200).send({ owner });
  });
}
