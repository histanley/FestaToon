import { execFileSync } from 'node:child_process';

interface EnvCliOptions {
  environment: string;
  region: string;
  cluster: string;
  apiService: string;
  webService: string;
  rdsIdentifier: string;
  dryRun: boolean;
}

function parseArgs(argv: string[]): EnvCliOptions {
  let environment = process.env.FESTATOON_ENV ?? 'staging';
  let region = process.env.AWS_REGION ?? 'us-east-1';
  let cluster = '';
  let apiService = '';
  let webService = '';
  let rdsIdentifier = '';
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
    dryRun,
  };
}

function runAwsCommand(args: string[], dryRun: boolean): void {
  const rendered = `aws ${args.join(' ')}`;
  if (dryRun) {
    console.log(`[dry-run] ${rendered}`);
    return;
  }

  console.log(`[env-down] Executando: ${rendered}`);
  execFileSync('aws', args, { stdio: 'inherit' });
}

function main(): void {
  const opts = parseArgs(process.argv.slice(2));

  console.log(
    `[env-down] Pausando ambiente AWS "${opts.environment}" na região ${opts.region} (ECS -> 0 réplicas + parada do RDS)...`,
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
      opts.apiService,
      '--desired-count',
      '0',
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
      '0',
    ],
    opts.dryRun,
  );

  runAwsCommand(
    [
      'rds',
      'stop-db-instance',
      '--region',
      opts.region,
      '--db-instance-identifier',
      opts.rdsIdentifier,
    ],
    opts.dryRun,
  );

  console.log('');
  console.log(
    'AVISO IMPORTANTE: O Amazon RDS religa automaticamente após 7 dias parado (regra da AWS).',
  );
  console.log(
    'Além disso, ALB e ElastiCache continuam ativos enquanto existirem na conta. Para zerar 100% dos custos de staging quando não estiver usando:',
  );
  console.log(
    '  cd infra/terraform && terraform destroy -var-file=environments/staging/terraform.tfvars.example',
  );
}

main();
