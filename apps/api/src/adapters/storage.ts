import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface PresignedUploadTarget {
  uploadUrl: string;
  key: string;
  method: 'PUT';
  expiresInSeconds: number;
  requiredHeaders: Record<string, string>;
}

/**
 * Interface de armazenamento privado de selfies e caricaturas.
 */
export interface StorageProvider {
  createPresignedUploadUrl(params: {
    key: string;
    contentType: string;
    maxBytes: number;
    expiresInSeconds?: number;
    baseUrl?: string;
  }): Promise<PresignedUploadTarget>;
  putObject(params: { key: string; body: Buffer; contentType: string }): Promise<void>;
  getObject(key: string): Promise<Buffer | null>;
  deleteObject(key: string): Promise<void>;
}

interface StoredObject {
  body: Buffer;
  contentType: string;
}

interface LocalUploadTokenPayload {
  key: string;
  contentType: string;
  maxBytes: number;
  exp: number;
}

/**
 * Implementação em memória com URL pré-assinada via HMAC-SHA256 para desenvolvimento local e testes.
 */
export class MemoryStorageProvider implements StorageProvider {
  private readonly objects = new Map<string, StoredObject>();
  private readonly signingSecret: string;
  private readonly defaultBaseUrl: string;

  constructor(options?: { signingSecret?: string; defaultBaseUrl?: string }) {
    this.signingSecret =
      options?.signingSecret ??
      process.env.STORAGE_SIGNING_SECRET ??
      'dev-storage-signing-secret-32bytes';
    this.defaultBaseUrl =
      options?.defaultBaseUrl ??
      process.env.API_PUBLIC_URL ??
      `http://localhost:${process.env.API_PORT ?? 4000}`;
  }

  async createPresignedUploadUrl(params: {
    key: string;
    contentType: string;
    maxBytes: number;
    expiresInSeconds?: number;
    baseUrl?: string;
  }): Promise<PresignedUploadTarget> {
    const expiresInSeconds = params.expiresInSeconds ?? 300;
    const payload: LocalUploadTokenPayload = {
      key: params.key,
      contentType: params.contentType,
      maxBytes: params.maxBytes,
      exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
    };

    const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const signature = this.sign(encodedPayload);
    const token = `${encodedPayload}.${signature}`;
    const baseUrl = (params.baseUrl ?? this.defaultBaseUrl).replace(/\/+$/, '');

    return {
      uploadUrl: `${baseUrl}/v1/guest/uploads/local?token=${encodeURIComponent(token)}`,
      key: params.key,
      method: 'PUT',
      expiresInSeconds,
      requiredHeaders: {
        'content-type': params.contentType,
      },
    };
  }

  verifyLocalUploadToken(token: string): LocalUploadTokenPayload | null {
    const parts = token.split('.');
    if (parts.length !== 2) {
      return null;
    }

    const [encodedPayload, providedSignature] = parts;
    if (!encodedPayload || !providedSignature) {
      return null;
    }

    const expectedSignature = this.sign(encodedPayload);
    const providedBuf = Buffer.from(providedSignature, 'utf8');
    const expectedBuf = Buffer.from(expectedSignature, 'utf8');
    if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
      return null;
    }

    try {
      const payload = JSON.parse(
        Buffer.from(encodedPayload, 'base64url').toString('utf8'),
      ) as LocalUploadTokenPayload;
      if (payload.exp < Math.floor(Date.now() / 1000)) {
        return null;
      }
      return payload;
    } catch {
      return null;
    }
  }

  async putObject(params: { key: string; body: Buffer; contentType: string }): Promise<void> {
    this.objects.set(params.key, {
      body: Buffer.from(params.body),
      contentType: params.contentType,
    });
  }

  async getObject(key: string): Promise<Buffer | null> {
    const item = this.objects.get(key);
    return item ? Buffer.from(item.body) : null;
  }

  async deleteObject(key: string): Promise<void> {
    this.objects.delete(key);
  }

  listKeys(): string[] {
    return Array.from(this.objects.keys());
  }

  private sign(encodedPayload: string): string {
    return createHmac('sha256', this.signingSecret).update(encodedPayload).digest('base64url');
  }
}

export interface S3StorageConfig {
  endpoint?: string;
  region: string;
  bucket: string;
  accessKeyId?: string;
  secretAccessKey?: string;
}

/**
 * Implementação compatível com AWS S3 e MinIO usando URLs pré-assinadas e bucket privado.
 */
export class S3StorageProvider implements StorageProvider {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: S3StorageConfig) {
    this.bucket = config.bucket;
    this.client = new S3Client({
      region: config.region,
      ...(config.endpoint
        ? {
            endpoint: config.endpoint,
            forcePathStyle: true,
          }
        : {}),
      ...(config.accessKeyId && config.secretAccessKey
        ? {
            credentials: {
              accessKeyId: config.accessKeyId,
              secretAccessKey: config.secretAccessKey,
            },
          }
        : {}),
    });
  }

  async createPresignedUploadUrl(params: {
    key: string;
    contentType: string;
    maxBytes: number;
    expiresInSeconds?: number;
  }): Promise<PresignedUploadTarget> {
    const expiresInSeconds = params.expiresInSeconds ?? 300;
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: params.key,
      ContentType: params.contentType,
    });

    const uploadUrl = await getSignedUrl(this.client, command, {
      expiresIn: expiresInSeconds,
    });

    return {
      uploadUrl,
      key: params.key,
      method: 'PUT',
      expiresInSeconds,
      requiredHeaders: {
        'content-type': params.contentType,
      },
    };
  }

  async putObject(params: { key: string; body: Buffer; contentType: string }): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: params.key,
        Body: params.body,
        ContentType: params.contentType,
      }),
    );
  }

  async getObject(key: string): Promise<Buffer | null> {
    try {
      const response = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key,
        }),
      );
      if (!response.Body) {
        return null;
      }
      const bytes = await response.Body.transformToByteArray();
      return Buffer.from(bytes);
    } catch {
      return null;
    }
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
    );
  }
}
