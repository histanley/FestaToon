# Infraestrutura AWS FestaToon (Terraform)

Infraestrutura como código (IaC) para subir um ambiente de **staging** ou **produção** reproduzível a partir do zero na AWS, sem nenhum segredo armazenado no repositório.

## Recursos provisionados

- **Rede (`network.tf`)**: VPC dedicada, 2 subnets públicas (ALB + NAT Gateway) e 2 subnets privadas (ECS Fargate, RDS e Redis) com Security Groups restritos por camada.
- **Banco e Fila (`data.tf`)**: Amazon RDS PostgreSQL 16 criptografado + ElastiCache Redis 7 gerenciado.
- **Segredos (`data.tf`)**: senhas de banco e chaves JWT geradas dinamicamente via `random_password` e gravadas apenas no **AWS Secrets Manager**.
- **Storage e Registro (`storage.tf`)**: bucket S3 privado (bloqueio público total, criptografia AES256 e lifecycle LGPD) + repositórios ECR para `api` e `web`.
- **Compute (`compute.tf`)**: Cluster ECS Fargate, Application Load Balancer (rotas `/v1/*`, `/health*`, `/metrics` para API e `/` para Web) e CloudWatch Logs estruturados.

## Provisionamento de staging a partir do zero

1. Copie `environments/staging/terraform.tfvars.example` para `environments/staging/staging.tfvars` (não commitar `.tfvars` com dados específicos se adicionar domínios/overrides).
2. Inicialize e aplique o Terraform com suas credenciais AWS autenticadas (SSO/OIDC):

```bash
cd infra/terraform
terraform init
terraform plan -var-file=environments/staging/terraform.tfvars.example
terraform apply -var-file=environments/staging/terraform.tfvars.example
```

3. Faça build e push das imagens iniciais para os repositórios ECR exibidos nos outputs (`ecr_api_repository_url` e `ecr_web_repository_url`), ou configure no GitHub Actions a variável `AWS_ROLE_TO_ASSUME` (OIDC) e execute o workflow `.github/workflows/deploy-staging.yml`.
4. Verifique saúde e métricas após o deploy:
   - `GET http://<alb_dns_name>/health`
   - `GET http://<alb_dns_name>/health/ready`
   - `GET http://<alb_dns_name>/v1/metrics`

## Perfis de Infraestrutura (`lean` vs Produção Completa)

O Terraform suporta dois perfis controlados pela variável `lean` (padrão `false` para produção):

| Recurso | Produção Completa (`lean = false`, padrão) | Staging Enxuto (`lean = true`) |
| --- | --- | --- |
| **NAT Gateway** | Ativo (`1x`, tasks em subnet privada) | **Removido** (tasks em subnet pública com Security Group aceitando entrada apenas do ALB) |
| **RDS PostgreSQL** | `db.t4g.small`, **Multi-AZ** (`db_multi_az = true`) | `db.t4g.micro`, **Single-AZ** (`db_multi_az = false`) |
| **ElastiCache Redis** | `cache.t4g.small` | `cache.t4g.micro` |
| **ECS Fargate (`api` e `web`)** | `512` CPU / `1024` MiB (`0.5 vCPU / 1 GB`) | `256` CPU / `512` MiB (`0.25 vCPU / 0.5 GB`) |

Exemplos prontos sem segredos:
- Staging (`lean = true`): [`environments/staging/terraform.tfvars.example`](./environments/staging/terraform.tfvars.example)
- Produção (`lean = false`): [`environments/production/terraform.tfvars.example`](./environments/production/terraform.tfvars.example)

## Desenvolvimento Local (Docker Compose)

Antes de subir recursos pagos na AWS, rode tudo localmente com Docker:

```bash
pnpm infra:up
pnpm dev
```

## Pausar, Religar e Destruir Staging (`env:down`, `env:up` e `terraform destroy`)

Para pausar rapidamente o ambiente quando estiver em staging (requer AWS CLI autenticada):

```bash
pnpm env:down -- --env staging --region us-east-1
```

> **Atenção:** o Amazon RDS **religa automaticamente após 7 dias parado** (comportamento padrão da AWS), e ALB/ElastiCache continuam existindo.

Para religar quando for testar novamente:

```bash
pnpm env:up -- --env staging --region us-east-1
```

Para zerar completamente os custos de staging quando não estiver usando por mais tempo, destrua a stack Terraform e suba novamente depois quando precisar:

```bash
cd infra/terraform
terraform destroy -var-file=environments/staging/terraform.tfvars.example
```

## Habilitando IA Real (Gemini Nano Banana + Amazon Rekognition)

O acesso ao **Amazon Rekognition** (`rekognition:DetectModerationLabels`) já é concedido automaticamente via IAM Task Role do ECS (sem chaves AWS estáticas). Para habilitar o Gemini sem guardar nenhum segredo no repositório:

```bash
aws secretsmanager put-secret-value \
  --secret-id "$(terraform output -raw external_providers_secret_arn)" \
  --secret-string '{"GEMINI_API_KEY":"SUA_CHAVE_GEMINI_AQUI"}'
```

Em seguida, aplique com `ai_provider = "gemini"`, `moderation_provider = "rekognition-gemini"` e `enable_gemini_secret_injection = true`.
