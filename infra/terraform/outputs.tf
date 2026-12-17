output "alb_dns_name" {
  description = "Endpoint HTTP público do Application Load Balancer"
  value       = aws_lb.main.dns_name
}

output "ecr_api_repository_url" {
  description = "URL do repositório ECR para a imagem da API"
  value       = aws_ecr_repository.api.repository_url
}

output "ecr_web_repository_url" {
  description = "URL do repositório ECR para a imagem do Web"
  value       = aws_ecr_repository.web.repository_url
}

output "ecs_cluster_name" {
  description = "Nome do cluster ECS Fargate"
  value       = aws_ecs_cluster.main.name
}

output "s3_media_bucket" {
  description = "Nome do bucket S3 privado para selfies e caricaturas"
  value       = aws_s3_bucket.media.bucket
}

output "rds_endpoint" {
  description = "Endpoint do PostgreSQL gerenciado (rede privada)"
  value       = aws_db_instance.postgres.endpoint
}

output "redis_endpoint" {
  description = "Endpoint do ElastiCache Redis gerenciado (rede privada)"
  value       = aws_elasticache_cluster.redis.cache_nodes[0].address
}

output "secrets_manager_arn" {
  description = "ARN do segredo com DATABASE_URL e chaves JWT no AWS Secrets Manager"
  value       = aws_secretsmanager_secret.api_runtime.arn
}

output "external_providers_secret_arn" {
  description = "ARN do segredo dedicado para GEMINI_API_KEY no AWS Secrets Manager"
  value       = aws_secretsmanager_secret.external_providers.arn
}

output "profile_mode" {
  description = "Perfil de custos provisionado (lean para staging ou full para produção)"
  value       = var.lean ? "lean" : "full"
}

output "ecs_api_service_name" {
  description = "Nome do serviço ECS da API"
  value       = aws_ecs_service.api.name
}

output "ecs_web_service_name" {
  description = "Nome do serviço ECS do Web"
  value       = aws_ecs_service.web.name
}

output "rds_instance_identifier" {
  description = "Identificador da instância RDS PostgreSQL"
  value       = aws_db_instance.postgres.identifier
}
