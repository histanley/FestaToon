variable "project_name" {
  description = "Nome base do projeto usado para prefixar recursos na AWS"
  type        = string
  default     = "festatoon"
}

variable "environment" {
  description = "Nome do ambiente (ex.: staging, production)"
  type        = string
  default     = "staging"
}

variable "lean" {
  description = "Perfil enxuto para staging/validação (sem NAT Gateway, tasks em subnet pública com SG restrito ao ALB, RDS single-AZ, Fargate 0.25 vCPU / 0.5 GB). Padrão false para produção."
  type        = bool
  default     = false
}

variable "aws_region" {
  description = "Região AWS onde a infraestrutura será criada"
  type        = string
  default     = "us-east-1"
}

variable "vpc_cidr" {
  description = "Bloco CIDR da VPC"
  type        = string
  default     = "10.20.0.0/16"
}

variable "availability_zones" {
  description = "Zonas de disponibilidade usadas pelas subnets públicas e privadas"
  type        = list(string)
  default     = ["us-east-1a", "us-east-1b"]
}

variable "db_instance_class" {
  description = "Classe da instância gerenciada RDS PostgreSQL"
  type        = string
  default     = "db.t4g.micro"
}

variable "db_multi_az" {
  description = "Habilita Multi-AZ no RDS PostgreSQL em produção (no perfil lean=true é forçado para false / single-AZ)"
  type        = bool
  default     = true
}

variable "db_allocated_storage" {
  description = "Armazenamento inicial em GB para o RDS PostgreSQL"
  type        = number
  default     = 20
}

variable "redis_node_type" {
  description = "Tipo do nó ElastiCache Redis"
  type        = string
  default     = "cache.t4g.micro"
}

variable "api_image_tag" {
  description = "Tag da imagem Docker da API no ECR"
  type        = string
  default     = "latest"
}

variable "web_image_tag" {
  description = "Tag da imagem Docker do Web no ECR"
  type        = string
  default     = "latest"
}

variable "api_cpu" {
  description = "Unidades de CPU da task ECS da API (256, 512, 1024...)"
  type        = number
  default     = 512
}

variable "api_memory" {
  description = "Memória em MiB da task ECS da API"
  type        = number
  default     = 1024
}

variable "web_cpu" {
  description = "Unidades de CPU da task ECS do frontend Web"
  type        = number
  default     = 512
}

variable "web_memory" {
  description = "Memória em MiB da task ECS do frontend Web"
  type        = number
  default     = 1024
}

variable "api_desired_count" {
  description = "Quantidade desejada de réplicas da API no ECS"
  type        = number
  default     = 1
}

variable "web_desired_count" {
  description = "Quantidade desejada de réplicas do Web no ECS"
  type        = number
  default     = 1
}

variable "ai_provider" {
  description = "Provedor de IA configurado via ambiente (mock em staging inicial ou gemini em produção)"
  type        = string
  default     = "mock"
}

variable "moderation_provider" {
  description = "Provedor de moderação configurado via ambiente (mock ou rekognition-gemini)"
  type        = string
  default     = "mock"
}

variable "gemini_image_model" {
  description = "Modelo Gemini Nano Banana usado pelo GeminiCaricatureProvider"
  type        = string
  default     = "gemini-nano-banana-2.1"
}

variable "gemini_moderation_model" {
  description = "Modelo Gemini Decisions usado para moderação de texto"
  type        = string
  default     = "gemini-decision-2"
}

variable "rekognition_min_confidence" {
  description = "Confiança mínima (0..100) do Amazon Rekognition DetectModerationLabels"
  type        = number
  default     = 75
}

variable "enable_gemini_secret_injection" {
  description = "Habilita injeção automática de GEMINI_API_KEY do Secrets Manager após popular o valor fora do Git"
  type        = bool
  default     = false
}

variable "selfie_retention_days_bucket" {
  description = "Dias de expiração automática no lifecycle do S3 para prefixo selfies/ e staging/"
  type        = number
  default     = 7
}
