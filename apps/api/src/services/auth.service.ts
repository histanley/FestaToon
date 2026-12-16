import { createHash, randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import { SignJWT, jwtVerify } from 'jose';
import type { AuthOwnerProfile, AuthTokensResponse } from '@festatoon/shared';
import {
  buildOwnerSlug,
  type OperatorRepository,
  type OwnerRecord,
} from '../repositories/operator.repository.js';

export class AuthError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

export interface AuthServiceConfig {
  accessSecret: string;
  refreshSecret: string;
  accessTtlSeconds: number;
  refreshTtlSeconds: number;
  initialOwnerCredits: number;
}

const DEFAULT_ACCESS_TTL_SECONDS = 15 * 60;
const DEFAULT_REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;
const DEFAULT_INITIAL_OWNER_CREDITS = 50;

/**
 * Serviço de autenticação de operadores com Argon2id e JWT curto + refresh token rotacionável.
 */
export class AuthService {
  private readonly accessKey: Uint8Array;
  private readonly refreshKey: Uint8Array;
  private readonly accessTtlSeconds: number;
  private readonly refreshTtlSeconds: number;
  private readonly initialOwnerCredits: number;

  constructor(
    private readonly repository: OperatorRepository,
    config?: Partial<AuthServiceConfig>,
  ) {
    const accessSecret =
      config?.accessSecret ??
      process.env.JWT_ACCESS_SECRET ??
      'dev-access-secret-troque-em-producao-32bytes';
    const refreshSecret =
      config?.refreshSecret ??
      process.env.JWT_REFRESH_SECRET ??
      'dev-refresh-secret-troque-em-producao-32bytes';

    this.accessKey = new TextEncoder().encode(accessSecret);
    this.refreshKey = new TextEncoder().encode(refreshSecret);
    this.accessTtlSeconds =
      config?.accessTtlSeconds ??
      (Number(process.env.JWT_ACCESS_TTL_SECONDS) || DEFAULT_ACCESS_TTL_SECONDS);
    this.refreshTtlSeconds =
      config?.refreshTtlSeconds ??
      (Number(process.env.JWT_REFRESH_TTL_SECONDS) || DEFAULT_REFRESH_TTL_SECONDS);
    const envInitialCredits = Number(process.env.INITIAL_OWNER_CREDITS);
    this.initialOwnerCredits =
      config?.initialOwnerCredits ??
      (Number.isFinite(envInitialCredits) && envInitialCredits >= 0
        ? envInitialCredits
        : DEFAULT_INITIAL_OWNER_CREDITS);
  }

  async register(input: {
    name: string;
    email: string;
    password: string;
  }): Promise<AuthTokensResponse> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const existing = await this.repository.findOwnerByEmail(normalizedEmail);
    if (existing) {
      throw new AuthError(409, 'Já existe uma conta cadastrada com este e-mail');
    }

    const passwordHash = await argon2.hash(input.password, {
      type: argon2.argon2id,
    });

    const owner = await this.repository.createOwner({
      name: input.name.trim(),
      slug: buildOwnerSlug(input.name),
      email: normalizedEmail,
      passwordHash,
    });

    if (this.initialOwnerCredits > 0) {
      await this.repository.appendCreditEntry({
        ownerId: owner.id,
        eventId: null,
        jobId: null,
        entryType: 'grant',
        amount: this.initialOwnerCredits,
        reason: 'Créditos iniciais de boas-vindas',
        idempotencyKey: `owner:${owner.id}:welcome-grant`,
      });
    }

    return this.issueTokenPair(owner);
  }

  async login(input: { email: string; password: string }): Promise<AuthTokensResponse> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const owner = await this.repository.findOwnerByEmail(normalizedEmail);
    if (!owner) {
      throw new AuthError(401, 'E-mail ou senha inválidos');
    }

    const validPassword = await argon2.verify(owner.passwordHash, input.password);
    if (!validPassword) {
      throw new AuthError(401, 'E-mail ou senha inválidos');
    }

    return this.issueTokenPair(owner);
  }

  async refresh(refreshToken: string): Promise<AuthTokensResponse> {
    const payload = await this.verifyToken(refreshToken, this.refreshKey, 'refresh');
    const tokenHash = hashToken(refreshToken);

    const storedToken = await this.repository.findRefreshTokenByHash(tokenHash);
    if (!storedToken || storedToken.revokedAt !== null || storedToken.expiresAt <= new Date()) {
      throw new AuthError(401, 'Sessão expirada ou revogada. Faça login novamente');
    }

    await this.repository.revokeRefreshTokenByHash(tokenHash);

    const owner = await this.repository.findOwnerById(payload.sub);
    if (!owner) {
      throw new AuthError(401, 'Operador não encontrado');
    }

    return this.issueTokenPair(owner);
  }

  async logout(refreshToken: string): Promise<void> {
    const tokenHash = hashToken(refreshToken);
    await this.repository.revokeRefreshTokenByHash(tokenHash);
  }

  async verifyAccessToken(accessToken: string): Promise<AuthOwnerProfile> {
    const payload = await this.verifyToken(accessToken, this.accessKey, 'access');
    const owner = await this.repository.findOwnerById(payload.sub);
    if (!owner) {
      throw new AuthError(401, 'Operador não autorizado');
    }
    return toPublicProfile(owner);
  }

  private async issueTokenPair(owner: OwnerRecord): Promise<AuthTokensResponse> {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const accessExp = nowSeconds + this.accessTtlSeconds;
    const refreshExp = nowSeconds + this.refreshTtlSeconds;

    const accessToken = await new SignJWT({
      email: owner.email,
      tokenUse: 'access',
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(owner.id)
      .setJti(randomUUID())
      .setIssuedAt(nowSeconds)
      .setExpirationTime(accessExp)
      .sign(this.accessKey);

    const refreshToken = await new SignJWT({
      tokenUse: 'refresh',
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(owner.id)
      .setJti(randomUUID())
      .setIssuedAt(nowSeconds)
      .setExpirationTime(refreshExp)
      .sign(this.refreshKey);

    await this.repository.saveRefreshToken({
      ownerId: owner.id,
      tokenHash: hashToken(refreshToken),
      expiresAt: new Date(refreshExp * 1000),
    });

    return {
      accessToken,
      refreshToken,
      expiresInSeconds: this.accessTtlSeconds,
      owner: toPublicProfile(owner),
    };
  }

  private async verifyToken(
    token: string,
    key: Uint8Array,
    expectedUse: 'access' | 'refresh',
  ): Promise<{ sub: string }> {
    try {
      const { payload } = await jwtVerify(token, key, {
        algorithms: ['HS256'],
      });
      if (typeof payload.sub !== 'string' || payload.tokenUse !== expectedUse) {
        throw new AuthError(401, 'Token de autenticação inválido');
      }
      return { sub: payload.sub };
    } catch (error) {
      if (error instanceof AuthError) {
        throw error;
      }
      throw new AuthError(401, 'Token de autenticação inválido ou expirado');
    }
  }
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function toPublicProfile(owner: OwnerRecord): AuthOwnerProfile {
  return {
    id: owner.id,
    name: owner.name,
    slug: owner.slug,
    email: owner.email,
    createdAt: owner.createdAt,
  };
}
