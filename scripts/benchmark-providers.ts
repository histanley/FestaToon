import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  CARICATURE_STYLE_PRESETS,
  createCaricatureProviderFromEnv,
  createModerationProviderFromEnv,
  estimateImageCostUsd,
  SharpLineArtExtractor,
  type CaricatureStylePreset,
} from '../packages/ai-provider/src/index.js';

interface BenchmarkCliArgs {
  dir: string;
  provider: string;
  model: string;
  theme: CaricatureStylePreset;
  limit?: number;
  outDir: string;
  skipModeration: boolean;
  usdToBrl: number;
}

interface BenchmarkImageResult {
  file: string;
  status: 'ok' | 'rejected' | 'error';
  moderationMs: number;
  generationMs: number;
  lineArtMs: number;
  totalMs: number;
  estimatedCostUsd: number;
  estimatedCostBrl: number;
  colorFile?: string;
  lineArtFile?: string;
  detail?: string;
}

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

function parseCliArgs(argv: string[]): BenchmarkCliArgs {
  let dir = '';
  let provider = process.env.AI_PROVIDER ?? 'mock';
  let model = process.env.GEMINI_IMAGE_MODEL ?? 'gemini-nano-banana-2.1';
  let theme: CaricatureStylePreset = 'classic-toon';
  let limit: number | undefined;
  let outDir = path.resolve(
    process.cwd(),
    'benchmark-results',
    new Date().toISOString().replace(/[:.]/g, '-'),
  );
  let skipModeration = false;
  let usdToBrl = Number(process.env.USD_TO_BRL_RATE) || 5.8;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];

    if (arg === '--dir' && next) {
      dir = path.resolve(next);
      i += 1;
    } else if (arg === '--provider' && next) {
      provider = next.trim().toLowerCase();
      i += 1;
    } else if (arg === '--model' && next) {
      model = next.trim();
      i += 1;
    } else if (arg === '--theme' && next) {
      if ((CARICATURE_STYLE_PRESETS as readonly string[]).includes(next)) {
        theme = next as CaricatureStylePreset;
      }
      i += 1;
    } else if (arg === '--limit' && next) {
      const parsed = Number(next);
      if (Number.isInteger(parsed) && parsed > 0) {
        limit = parsed;
      }
      i += 1;
    } else if (arg === '--out' && next) {
      outDir = path.resolve(next);
      i += 1;
    } else if (arg === '--skip-moderation') {
      skipModeration = true;
    } else if (arg === '--usd-brl' && next) {
      const parsed = Number(next);
      if (Number.isFinite(parsed) && parsed > 0) {
        usdToBrl = parsed;
      }
      i += 1;
    }
  }

  if (!dir) {
    throw new Error(
      'Uso: pnpm benchmark:providers -- --dir <pasta-selfies> [--provider mock|gemini] [--model gemini-nano-banana-2.1] [--theme classic-toon] [--limit N] [--out <pasta-saida>] [--skip-moderation]',
    );
  }

  return { dir, provider, model, theme, limit, outDir, skipModeration, usdToBrl };
}

function percentile95(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
  return sorted[index] ?? 0;
}

function sanitizeBaseName(filename: string): string {
  const parsed = path.parse(filename).name;
  return parsed.replace(/[^a-zA-Z0-9-_]+/g, '-');
}

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));
  const entries = await readdir(args.dir, { withFileTypes: true });
  let files = entries
    .filter((entry) => entry.isFile() && IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase()))
    .map((entry) => entry.name)
    .sort();

  if (args.limit !== undefined) {
    files = files.slice(0, args.limit);
  }

  if (files.length === 0) {
    throw new Error(`Nenhuma imagem (.jpg, .png, .webp) encontrada em: ${args.dir}`);
  }

  await mkdir(args.outDir, { recursive: true });

  const envOverrides: Record<string, string | undefined> = {
    ...process.env,
    AI_PROVIDER: args.provider,
    GEMINI_IMAGE_MODEL: args.model,
    ...(args.provider === 'mock' ? { MOCK_AI_DELAY_MS: process.env.MOCK_AI_DELAY_MS ?? '50' } : {}),
  };

  const caricatureProvider = createCaricatureProviderFromEnv(envOverrides);
  const moderationProvider = args.skipModeration
    ? null
    : createModerationProviderFromEnv(envOverrides);
  const lineArtExtractor = new SharpLineArtExtractor();

  const results: BenchmarkImageResult[] = [];
  const unitCostUsd = estimateImageCostUsd(args.provider, args.model);

  console.log(
    `[benchmark] Executando ${files.length} imagem(ns) | provider=${args.provider} | model=${args.model} | theme=${args.theme}`,
  );

  for (let index = 0; index < files.length; index += 1) {
    const filename = files[index];
    if (!filename) {
      continue;
    }

    const fullPath = path.join(args.dir, filename);
    const selfieBuffer = await readFile(fullPath);
    const baseName = sanitizeBaseName(filename);
    const totalStart = Date.now();
    let moderationMs = 0;
    let generationMs = 0;
    let lineArtMs = 0;

    try {
      if (moderationProvider) {
        const modStart = Date.now();
        const decision = await moderationProvider.moderate({
          guestName: baseName,
          selfieBuffer,
        });
        moderationMs = Date.now() - modStart;

        if (!decision.approved) {
          results.push({
            file: filename,
            status: 'rejected',
            moderationMs,
            generationMs: 0,
            lineArtMs: 0,
            totalMs: Date.now() - totalStart,
            estimatedCostUsd: 0,
            estimatedCostBrl: 0,
            detail: decision.reason ?? 'Reprovado na moderação',
          });
          console.log(`- [${index + 1}/${files.length}] ${filename}: REJEITADA (${decision.reason})`);
          continue;
        }
      }

      const genStart = Date.now();
      const colorOutput = caricatureProvider.generateCaricature
        ? await caricatureProvider.generateCaricature({
            jobId: `bench_${index + 1}_${baseName}`,
            selfieBuffer,
            stylePreset: args.theme,
            guestName: baseName,
          })
        : await caricatureProvider.generateColor({
            jobId: `bench_${index + 1}_${baseName}`,
            selfieBuffer,
            lineArtBuffer: Buffer.alloc(0),
            stylePreset: args.theme,
            guestName: baseName,
          });
      generationMs = Date.now() - genStart;

      const lineStart = Date.now();
      const lineArtOutput = await lineArtExtractor.extractLineArt(colorOutput.buffer);
      lineArtMs = Date.now() - lineStart;

      const colorFile = `${baseName}-color.png`;
      const lineArtFile = `${baseName}-lineart.png`;
      await Promise.all([
        writeFile(path.join(args.outDir, colorFile), colorOutput.buffer),
        writeFile(path.join(args.outDir, lineArtFile), lineArtOutput.buffer),
      ]);

      const totalMs = Date.now() - totalStart;
      const estimatedCostBrl = Number((unitCostUsd * args.usdToBrl).toFixed(4));

      results.push({
        file: filename,
        status: 'ok',
        moderationMs,
        generationMs,
        lineArtMs,
        totalMs,
        estimatedCostUsd: unitCostUsd,
        estimatedCostBrl,
        colorFile,
        lineArtFile,
      });

      console.log(
        `- [${index + 1}/${files.length}] ${filename}: OK | IA=${generationMs}ms | LineArt=${lineArtMs}ms | Total=${totalMs}ms | US$${unitCostUsd.toFixed(3)}`,
      );
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Erro desconhecido no benchmark';
      results.push({
        file: filename,
        status: 'error',
        moderationMs,
        generationMs,
        lineArtMs,
        totalMs: Date.now() - totalStart,
        estimatedCostUsd: 0,
        estimatedCostBrl: 0,
        detail,
      });
      console.error(`- [${index + 1}/${files.length}] ${filename}: ERRO (${detail})`);
    }
  }

  const okResults = results.filter((item) => item.status === 'ok');
  const totalDurations = okResults.map((item) => item.totalMs);
  const avgMs =
    totalDurations.length > 0
      ? Math.round(totalDurations.reduce((acc, v) => acc + v, 0) / totalDurations.length)
      : 0;
  const p95Ms = percentile95(totalDurations);
  const totalCostUsd = Number(
    results.reduce((acc, item) => acc + item.estimatedCostUsd, 0).toFixed(4),
  );
  const totalCostBrl = Number(
    results.reduce((acc, item) => acc + item.estimatedCostBrl, 0).toFixed(4),
  );

  const report = {
    generatedAt: new Date().toISOString(),
    provider: args.provider,
    model: args.model,
    theme: args.theme,
    totalImages: results.length,
    succeeded: okResults.length,
    rejected: results.filter((item) => item.status === 'rejected').length,
    errors: results.filter((item) => item.status === 'error').length,
    latencyMs: {
      avgTotal: avgMs,
      p95Total: p95Ms,
    },
    estimatedCost: {
      usdToBrlRate: args.usdToBrl,
      totalUsd: totalCostUsd,
      totalBrl: totalCostBrl,
    },
    results,
  };

  const mdLines = [
    `# Relatório de Benchmark — FestaToon (${args.provider} / ${args.model})`,
    '',
    `- **Data:** ${report.generatedAt}`,
    `- **Tema:** \`${args.theme}\``,
    `- **Imagens:** ${report.succeeded}/${report.totalImages} concluídas (${report.rejected} rejeitadas, ${report.errors} erros)`,
    `- **Latência total:** média \`${avgMs} ms\` • p95 \`${p95Ms} ms\``,
    `- **Custo estimado:** US$ ${totalCostUsd.toFixed(4)} (~R$ ${totalCostBrl.toFixed(2)})`,
    '',
    '| Arquivo | Status | Moderação (ms) | Geração IA (ms) | Line Art Local (ms) | Total (ms) | Custo Est. (USD) | Saída |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |',
    ...results.map(
      (item) =>
        `| ${item.file} | ${item.status} | ${item.moderationMs} | ${item.generationMs} | ${item.lineArtMs} | ${item.totalMs} | ${item.estimatedCostUsd.toFixed(4)} | ${item.colorFile ?? item.detail ?? '-'} |`,
    ),
    '',
  ];

  await Promise.all([
    writeFile(path.join(args.outDir, 'report.json'), JSON.stringify(report, null, 2), 'utf8'),
    writeFile(path.join(args.outDir, 'report.md'), mdLines.join('\n'), 'utf8'),
  ]);

  console.log(`[benchmark] Relatórios salvos em: ${args.outDir}`);
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
