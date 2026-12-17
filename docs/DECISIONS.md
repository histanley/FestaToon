# Registro de Decisões Arquiteturais (ADRs) — FestaToon

Este documento registra as principais decisões técnicas tomadas para levar o **FestaToon** de protótipo para produção.

---

## ADR-001 — Nuvem Principal: Amazon Web Services (AWS)

- **Status:** Aceita
- **Contexto:** O FestaToon precisa de infraestrutura reproduzível em staging/produção com banco relacional PostgreSQL, fila BullMQ em Redis, storage privado para selfies/artes, gerenciamento seguro de segredos e execução em containers para API e Web.
- **Decisão:** Adotar a **AWS** como nuvem principal via Terraform (`infra/terraform`), utilizando:
  - **ECS Fargate + ALB** para `@festatoon/api` e `@festatoon/web`;
  - **Amazon RDS (PostgreSQL 16)** e **ElastiCache (Redis 7)** em subnets privadas;
  - **Amazon S3** privado com lifecycle LGPD;
  - **AWS Secrets Manager** para segredos de runtime e **OIDC** no GitHub Actions.
- **Consequências:** Zero credenciais estáticas no repositório; integração nativa via IAM Role para S3 e moderação de imagem (Amazon Rekognition).

---

## ADR-002 — Provedor Real de Caricatura: Família Google Gemini Nano Banana (`@google/genai`)

- **Status:** Aceita
- **Contexto:** A cabine ao vivo exige preservação fiel da fisionomia dos convidados (incluindo óculos, cabelo e casais/grupos), resposta rápida (< 10–15s em festa) e custo por imagem compatível com pacotes de créditos a partir de R$ 1,40/arte.
- **Decisão:** Utilizar a família **Gemini Nano Banana** via SDK oficial `@google/genai` (Interactions API, modelo padrão configurável `gemini-nano-banana-2.1`, suportando `gemini-nano-banana-3` e `gemini-3.1-flash-lite-image`), sempre com `store: false` para não reter selfies nos servidores da API. O provedor `mock` (`AI_PROVIDER=mock`) permanece padrão para desenvolvimento offline, testes e CI.
- **Consequências:** Custo estimado ~US\$ 0,034/imagem no tier padrão 1K/2K, alta semelhança facial e possibilidade de troca de modelo apenas ajustando `GEMINI_IMAGE_MODEL` (via Secrets/env).

---

## ADR-003 — 1 Chamada IA (Colorida) + Extração Local de Line Art Pixel-Alinhada

- **Status:** Aceita
- **Contexto:** O telão (`/wall/[code]`) revela o desenho em duas etapas: primeiro o traço (`line art`) desenhado no `<canvas>` e em seguida o fade para a versão colorida. Realizar 2 chamadas separadas ao provedor de IA dobra custo e latência e pode introduzir desalinhamento espacial entre traço e pintura.
- **Decisão:** Realizar **1 única chamada de IA** para gerar a caricatura colorida completa (`generateCaricature` / `generateColor`) e executar, como etapa separada e substituível (`LineArtExtractor` / `SharpLineArtExtractor`), a extração local do traço em fundo branco **pixel-a-pixel alinhado** à imagem colorida. Sem variável de ambiente para alternar entre 1 e 2 chamadas neste momento.
- **Consequências:** Reduz o custo e o tempo de geração pela metade e garante transição visual perfeita (`0 px` de deslocamento) no telão ao vivo, mantendo o contrato `LineArtExtractor` desacoplado caso seja substituído no futuro.

---

## ADR-004 — Moderação em Cadeia: Amazon Rekognition (Imagem) → Gemini (Texto)

- **Status:** Aceita
- **Contexto:** Nenhuma selfie imprópria pode ser enviada ao modelo generativo nem exibida em telão público; da mesma forma, nomes e recados de convidados em português precisam de moderação antes do mural.
- **Decisão:** Implementar `ChainedModerationProvider` atrás da interface `ModerationProvider` (`MODERATION_PROVIDER=rekognition-gemini`), executando estritamente em cadeia com **short-circuit**:
  1. **Amazon Rekognition (`DetectModerationLabels`)**: avalia a selfie **antes de qualquer envio ao Gemini** usando IAM Task Role da AWS (`REKOGNITION_MIN_CONFIDENCE=75`). Se reprovar, encerra imediatamente.
  2. **Gemini Decisions API (`gemini-decision-2`)**: modera `guestName` e `guestMessage` em `pt-BR`/`en`.
  Para desenvolvimento offline e CI, `MODERATION_PROVIDER=mock` permanece como padrão.
- **Consequências:** Bloqueio rápido de imagens impróprias dentro da própria rede AWS antes de tocar a API generativa externa, com custo previsível e 100% testável offline.
