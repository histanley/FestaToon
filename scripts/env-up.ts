import { execFileSync } from 'node:child_process';

interface EnvUpCliOptions {
  environment: string;
  region: string;
  cluster: string;
  apiService: string;
  webService: string;
  rdsIdentifier: string;
  apiDesiredCount: number;
  webDesiredCount: number;
  waitForStable: boolean;
  dryRun: boolean;
}

function parseArgs(argv: string[]): EnvUpCliOptions {
  let environment = process.env.FESTATOON_ENV ?? 'staging';
  let region = process.env.AWS_REGION ?? 'us-east-1';
  let cluster = '';
  let apiService = '';
  let webService = '';
  let rdsIdentifier = '';
  let apiDesiredCount = 1;
  let webDesiredCount = 1;
  let waitForStable = true;
  let dryRun = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];

    if (arg === '--env' && next) {
      environment = next.trim();
      i += 1;
    } else if (arg === '--region' && next) {
      region = next.trim();
      i += 1;
    } else if (arg === '--cluster' && next) {
      cluster = next.trim();
      i += 1;
    } else if (arg === '--api-service' && next) {
      apiService = next.trim();
      i += 1;
    } else if (arg === '--web-service' && next) {
      webService = next.trim();
      i += 1;
    } else if (arg === '--rds-id' && next) {
      rdsIdentifier = next.trim();
      i += 1;
    } else if (arg === '--api-count' && next) {
      const parsed = Number(next);
      if (Number.isInteger(parsed) && parsed >= 0) {
        apiDesiredCount = parsed;
      }
      i += 1;
    } else if (arg === '--web-count' && next) {
      const parsed = Number(next);
      if (Number.isInteger(parsed) && parsed >= 0) {
        webDesiredCount = parsed;
      }
      i += 1;
    } else if (arg === '--no-wait') {
      waitForStable = false;
    } else if (arg === '--dry-run') {
      dryRun = true;
    }
  }

  const prefix = `festatoon-${environment}`;
  return {
    environment,
    region,
    cluster: cluster || `${prefix}-cluster`,
    apiService: apiService || `${prefix}-api`,
    webService: webService || `${prefix}-web`,
    rdsIdentifier: rdsIdentifier || `${prefix}-postgres`,
    apiDesiredCount,
    webDesiredCount,
    waitForStable,
    dryRun,
  };
}

function runAwsCommand(args: string[], dryRun: boolean): void {
  const rendered = `aws ${args.join(' ')}`;
  if (dryRun) {
    console.log(`[dry-run] ${rendered}`);
    return;
  }

  console.log(`[env-up] Executando: ${rendered}`);
  execFileSync('aws', args, { stdio: 'inherit' });
}

function main(): void {
  const opts = parseArgs(process.argv.slice(2));

  console.log(
    `[env-up] Religando ambiente AWS "${opts.environment}" na região ${opts.region} (RDS -> ECS ${opts.apiDesiredCount}/${opts.webDesiredCount})...`,
  );

  runAwsCommand(
    [
      'rds',
      'start-db-instance',
      '--region',
      opts.region,
      '--db-instance-identifier',
      opts.rdsIdentifier,
    ],
    opts.dryRun,
  );

  if (opts.waitForStable) {
    runAwsCommand(
      [
        'rds',
        'wait',
        'db-instance-available',
        '--region',
        opts.region,
        '--db-instance-identifier',
        opts.rdsIdentifier,
      ],
      opts.dryRun,
    );
  }

  runAwsCommand(
    [
      'ecs',
      'update-service',
      '--region',
      opts.region,
      '--cluster',
      opts.cluster,
      '--service',
      opts.apiService,
      '--desired-count',
      String(opts.apiDesiredCount),
    ],
    opts.dryRun,
  );

  runAwsCommand(
    [
      'ecs',
      'update-service',
      '--region',
      opts.region,
      '--cluster',
      opts.cluster,
      '--service',
      opts.webService,
      '--desired-count',
      String(opts.webDesiredCount),
    ],
    opts.dryRun,
  );

  if (opts.waitForStable) {
    runAwsCommand(
      [
        'ecs',
        'wait',
        'services-stable',
        '--region',
        opts.region,
        '--cluster',
        opts.cluster,
        '--services',
        opts.apiService,
        opts.webService,
      ],
      opts.dryRun,
    );
  }

  console.log('[env-up] Concluído.');
}

main();
