import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';

export const WallDesktopConfigSchema = z.object({
  apiBaseUrl: z
    .string()
    .trim()
    .url('Informe uma URL válida para a API')
    .default('http://localhost:4000'),
  webBaseUrl: z
    .string()
    .trim()
    .url('Informe uma URL válida para o Web/Telão')
    .default('http://localhost:3000'),
  pairingCode: z
    .string()
    .trim()
    .transform((value) => value.toUpperCase())
    .default(''),
  printerName: z.string().trim().default(''),
  kioskMode: z.boolean().default(true),
  autoStart: z.boolean().default(true),
  dryRunPrint: z.boolean().default(false),
});

export type WallDesktopConfig = z.infer<typeof WallDesktopConfigSchema>;

export const DEFAULT_WALL_DESKTOP_CONFIG: WallDesktopConfig = WallDesktopConfigSchema.parse({});

/**
 * Gerencia a persistência atômica das configurações locais do aplicativo desktop.
 */
export class ConfigStore {
  constructor(private readonly filePath: string) {}

  load(): WallDesktopConfig {
    if (!existsSync(this.filePath)) {
      return { ...DEFAULT_WALL_DESKTOP_CONFIG };
    }

    try {
      const raw = JSON.parse(readFileSync(this.filePath, 'utf8')) as unknown;
      return WallDesktopConfigSchema.parse(raw);
    } catch {
      return { ...DEFAULT_WALL_DESKTOP_CONFIG };
    }
  }

  save(input: Partial<WallDesktopConfig>): WallDesktopConfig {
    const merged = WallDesktopConfigSchema.parse({
      ...this.load(),
      ...input,
    });

    mkdirSync(dirname(this.filePath), { recursive: true });
    const tempPath = `${this.filePath}.tmp`;
    writeFileSync(tempPath, JSON.stringify(merged, null, 2), 'utf8');
    renameSync(tempPath, this.filePath);
    return merged;
  }
}
