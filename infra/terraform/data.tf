resource "random_password" "db_password" {
  length           = 28
  special          = true
  override_special = "!#$%&*()-_=+[]{}:?"
}

resource "random_password" "jwt_access_secret" {
  length  = 48
  special = false
}

resource "random_password" "jwt_refresh_secret" {
  length  = 48
  special = false
}

resource "aws_db_subnet_group" "postgres" {
  name       = "${local.name_prefix}-db-subnet-group"
  subnet_ids = aws_subnet.private[*].id
}

resource "aws_db_instance" "postgres" {
  identifier              = "${local.name_prefix}-postgres"
  engine                  = "postgres"
  engine_version          = "16.4"
  instance_class          = local.effective_db_instance_class
  multi_az                = local.effective_db_multi_az
  allocated_storage       = var.db_allocated_storage
  storage_encrypted       = true
  db_name                 = "festatoon"
  username                = "festatoon"
  password                = random_password.db_password.result
  db_subnet_group_name    = aws_db_subnet_group.postgres.name
  vpc_security_group_ids  = [aws_security_group.rds.id]
  skip_final_snapshot     = var.environment != "production"
  backup_retention_period = var.environment == "production" ? 7 : 1
  deletion_protection     = var.environment == "production"
}

resource "aws_elasticache_subnet_group" "redis" {
  name       = "${local.name_prefix}-redis-subnet-group"
  subnet_ids = aws_subnet.private[*].id
}

resource "aws_elasticache_cluster" "redis" {
  cluster_id           = "${local.name_prefix}-redis"
  engine               = "redis"
  engine_version       = "7.1"
  node_type            = local.effective_redis_node_type
  num_cache_nodes      = 1
  parameter_group_name = "default.redis7"
  port                 = 6379
  subnet_group_name    = aws_elasticache_subnet_group.redis.name
  security_group_ids   = [aws_security_group.redis.id]
}

resource "aws_secretsmanager_secret" "api_runtime" {
  name                    = "${local.name_prefix}/api-runtime-secrets"
  recovery_window_in_days = var.environment == "production" ? 30 : 0
}

resource "aws_secretsmanager_secret_version" "api_runtime" {
  secret_id = aws_secretsmanager_secret.api_runtime.id
  secret_string = jsonencode({
    DATABASE_URL       = "postgresql://${aws_db_instance.postgres.username}:${urlencode(random_password.db_password.result)}@${aws_db_instance.postgres.endpoint}/${aws_db_instance.postgres.db_name}?schema=public"
    JWT_ACCESS_SECRET  = random_password.jwt_access_secret.result
    JWT_REFRESH_SECRET = random_password.jwt_refresh_secret.result
  })
}

# Segredo dedicado para chaves externas (ex.: GEMINI_API_KEY).
# O valor NUNCA fica no repositório; deve ser gravado fora do Git via AWS Secrets Manager CLI/Console.
resource "aws_secretsmanager_secret" "external_providers" {
  name                    = "${local.name_prefix}/external-ai-providers"
  recovery_window_in_days = var.environment == "production" ? 30 : 0
}
