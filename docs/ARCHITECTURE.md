# ARCHITECTURE.md — FestaToon

Documento vivo de arquitetura do SaaS **FestaToon** (cabine de caricatura com IA ao vivo).

---

## 1. Visão Arquitetural

O **FestaToon** é estruturado como um monorepo `pnpm` com separação clara entre frontend, API HTTP/SSE, processamento assíncrono em fila e pacotes compartilhados de domínio e banco de dados.

```mermaid
flowchart LR
    Guest["Convidado (PWA Mobile)<br/>/g/[code]"] -->|"1. Presign + Selfie + Nome + LGPD"| API["API Fastify<br/>(@festatoon/api)"]
    API -->|"2. Valida upload + registra ConsentRecord"| DB[("PostgreSQL<br/>(@festatoon/db)")]
    API -->|"3. Salva selfie (sem EXIF)"| Storage[("S3 / MinIO<br/>Bucket Privado")]
    API -->|"4. Enfileira job"| Queue[("Redis + BullMQ")]
    Queue --> Worker["Worker Assíncrono<br/>(@festatoon/worker)"]
    Worker -->|"5. Modera texto + imagem"| Mod["ModerationProvider"]
    Worker -->|"6. Gera Line Art -> Cor"| AI["AiCaricatureProvider"]
    Worker -->|"7. Atualiza status + ativos"| DB
    Worker -->|"8. Publica eventos"| PubSub[("Redis Pub/Sub")]
    PubSub -->|"9. SSE em tempo real"| Wall["Telão ao Vivo (Wall)<br/>/wall/[slug]"]
    Worker -->|"10. Composição 300 DPI + QR"| Print["PrintProvider<br/>(Bridge Local / PrintNode / Mock)"]
    Worker -->|"11. Link / QR / E-mail"| Delivery["Entrega ao Convidado<br/>/c/[token]"]
```

---

## 2. Layout do Monorepo

| Workspace | Caminho | Stack Principal | Papel |
| --- | --- | --- | --- |
| `@festatoon/web` | `apps/web` | Next.js 15 (App Router), React 19, TypeScript | Interfaces web: Convidado PWA (`/g/[code]`), Telão (`/wall/[code]`), Entrega (`/c/[token]`), Operador (`/login`, `/dashboard`) |
| `@festatoon/wall-desktop` | `apps/wall-desktop` | Electron, esbuild, electron-builder | App Windows Kiosk (`/wall/[code]`), auto-start, recuperação de crash e fila persistente de impressão silenciosa |
| `@festatoon/api` | `apps/api` | Fastify 5, Zod, SSE | API REST, ingestão segura de selfies, leitura de status, stream SSE do Wall e painel admin |
| `@festatoon/worker` | `apps/worker` | BullMQ, Redis, Sharp/Canvas (marcos futuros) | Pipeline assíncrono de moderação, geração IA em 2 fases, composição para impressão e envio de e-mail |
| `@festatoon/shared` | `packages/shared` | TypeScript, Zod | Máquina de estados `CaricatureJobStatus`, schemas de entrada e contratos de eventos do Wall |
| `@festatoon/ai-provider` | `packages/ai-provider` | TypeScript | Contratos de geração IA em 2 fases (`AiCaricatureProvider`), presets de estilo e `MockAiCaricatureProvider` |
| `@festatoon/db` | `packages/db` | Prisma, PostgreSQL | Schema relacional multi-tenant, cliente singleton e migrações |

---

## 3. Máquina de Estados do Job (`JobStatus`)

Toda caricatura segue uma máquina de estados estrita validada por `assertValidJobTransition` em `@festatoon/shared`:

```mermaid
stateDiagram-v2
    [*] --> uploaded
    uploaded --> moderating
    moderating --> rejected: Bloqueado na moderação
    moderating --> queued: Aprovado (consome crédito)
    queued --> generating
    generating --> failed: Erro na geração (devolve crédito)
    generating --> ready: Line art -> Cor prontas
    ready --> printed: Impresso automaticamente
    rejected --> [*]
    failed --> [*]
    printed --> [*]
```

Regras:
- `rejected`, `failed` e `printed` são estados terminais.
- O telão recebe `job.lineart_ready` durante `generating` (assim que a line art fica pronta) e `job.color_ready` quando o job atinge `ready`.
- Reprovações em `moderating` encerram em `rejected` com motivo auditável (`rejectionReason`), sem consumo de créditos e sem exibição pública.

---

## 4. Modelo de Dados e Ledger de Créditos (Multi-Tenant + LGPD)

Definido em [schema.prisma](file:///c:/Users/hista/OneDrive/Documentos/Sistemas%20hgama/FestaToon/packages/db/prisma/schema.prisma):

- **`Owner`**: titular/cliente SaaS dono dos eventos, dispositivos de telão e saldo de créditos (`passwordHash` em Argon2id e sessões em `RefreshToken`).
- **`RefreshToken`**: tokens de atualização armazenados apenas como hash SHA-256 (`tokenHash`), com expiração e revogação/rotação.
- **`Event`**: evento individual (`name`, `shortCode` curto e não adivinhável, `status` `draft | live | ended | archived`, `printEnabled` padrão `false`, `retentionDays`, `theme`, `moderationRequired`, `consentVersion`).
- **`Job`**: ciclo completo da solicitação do convidado (`status`, `guestName`, `guestMessage`, `guestEmail`, `deliveryToken`, aceite LGPD versionado `consentAccepted`/`consentVersion`/`consentAcceptedAt`/`consentIpHash`, chaves privadas no bucket e `selfiePurgeAt`).
- **`CreditLedger`**: livro-razão **somente-inserção (append-only)** com `entryType` (`grant | consume | refund | adjustment`), `amount` inteiro com sinal e `idempotencyKey` único:
  - Consumo (`consume`, `-1`) ocorre apenas na transição `moderating -> queued`, exigindo saldo suficiente.
  - Devolução (`refund`, `+1`) ocorre automaticamente na transição `generating -> failed`.
  - Reprovações (`moderating -> rejected`) não geram consumo no ledger.
- **`WallDevice`**: dispositivos de telão vinculados a um `Event` (`deviceCode` único, `status` `online | offline | revoked`, `lastHeartbeatAt`).

Todos os modelos operacionais carregam `ownerId` e/ou `eventId` indexados para isolamento entre clientes.

---

## 5. Tempo Real no Telão (Wall) e SSE

1. A página `/wall/[code]` realiza pareamento por código de 8 caracteres (`POST /v1/wall/pair` usando `WallDevice.deviceCode` ou `Event.shortCode`), carrega o estado inicial (`GET /v1/wall/:code/state`) e abre uma conexão **SSE** (`GET /v1/events/:code/stream`) com reconexão automática exponencial e ressincronização.
2. A API escuta o barramento de eventos por evento (`InMemoryEventStreamBus` em dev/testes ou `RedisEventStreamBus` via Pub/Sub) e envia eventos tipados (`WallEventSchema`):
   - `wall.heartbeat`: mantém a conexão ativa e atualiza o status `online` do dispositivo.
   - `job.lineart_ready`: sinaliza a geração do traço (line art).
   - `job.ready`: envia a caricatura completa para a fila FIFO do telão (revelação progressiva em `<canvas>` da line art seguida de fade colorido).
   - `job.rejected` / `job.failed`: notifica rejeição na moderação ou falha definitiva com devolução de crédito (`creditRefunded`).
   - `wall.item_removed` / `wall.order_updated`: sincronizam instantaneamente remoções e reordenações feitas pelo operador no dashboard.
3. O cliente do Wall mantém uma **fila FIFO local** exibindo **um convidado por vez** sem sobreposição, alternando para o QR Code de entrada quando ocioso e exibindo o mural já desenhado ao fundo em TVs horizontais ou verticais.

---

## 6. Impressão Automática

1. Ao concluir `GENERATING_COLOR`, o worker gera a versão final de impressão (**300 DPI**, moldura configurável do evento + nome/mensagem + QR Code apontando para `/c/[token]`).
2. Se `event.autoPrintEnabled` estiver ativo, cria um `PrintJob` (`PENDING`) e envia ao `PrintProvider` configurado:
   - `mock` (padrão local/CI): registra despacho e confirma impressão simulada.
   - Futuro (`M5`): agente local (**Print Bridge** via WebSocket/fila autenticada no local do evento) ou API cloud (ex.: PrintNode).
3. Falhas de impressão não invalidam a entrega digital (`/c/[token]` e e-mail) e permitem reimpressão manual pelo painel `/admin`.

---

## 7. Segurança, Moderação e LGPD

- **Sem instalação para o convidado**: fluxo 100% browser mobile via HTTPS.
- **Consentimento antes do processamento**: formulário mobile exige aceite ativo (`consentAccepted: true`) antes de habilitar captura/envio.
- **Sanitização de mídia**: validação por magic bytes, limite de tamanho, re-encoding e remoção de metadados EXIF na borda de entrada.
- **Storage privado**: chaves S3/MinIO nunca ficam públicas; apenas URLs assinadas temporárias ou rotas autenticadas servem imagens.
- **Expurgo programado**: `selfiePurgeAt` definido na criação do job com base em `event.retentionHours`; tarefa recorrente remove a selfie original mantendo a caricatura pelo período contratado.
- **Moderação dupla**: moderação de texto (`guestName`, `guestMessage`) e imagem (selfie e saída IA quando aplicável) antes de qualquer exibição pública ou impressão.

---

## 8. Roadmap de Marcos

| Marco | Escopo |
| --- | --- |
| **M0** | Fundação do monorepo `pnpm`, `AGENTS.md`, `ARCHITECTURE.md`, contratos `@festatoon/shared` e `@festatoon/ai-provider`, schema Prisma `@festatoon/db`, Docker local (`infra:up`), CI (`.github/workflows/ci.yml`) e skeletons (`api`, `worker`, `web`) |
| **M1** | Dados e contratos: entidades Zod + máquina de estados + ledger somente-inserção em `@festatoon/shared`, schema Prisma (`Owner`, `Event`, `Job`, `CreditLedger`, `WallDevice`), migration inicial, seed de dev e serviço de ledger na API |
| **M2** | Operador e eventos: cadastro/login de `Owner` (`argon2`, JWT curto + refresh, rate limit), CRUD de `Event` (`shortCode`, `printEnabled=false`, `retentionDays`, `theme`), isolamento de autorização entre operadores e telas `/login`, `/dashboard`, `/dashboard/events/[id]` com QR Code |
| **M3** | Convidado mobile-first (PWA `/g/[code]`): fluxo boas-vindas, consentimento LGPD, câmera frontal com fallback para galeria, URL pré-assinada S3/MinIO, validação de magic bytes, remoção de EXIF/GPS, redimensionamento, rate limit por IP/evento e criação do `Job` em `uploaded` |
| **M3** | Pipeline completo do Worker (BullMQ): moderação (texto/imagem), provedor de IA plugável (line art → cor) + Redis Pub/Sub |
| **M4** | Pipeline de geração: `CaricatureProvider` e `ModerationProvider` em `@festatoon/ai-provider` (mocks com atraso configurável, rejeição e falha), fila BullMQ/in-memory com retries, timeout, devolução automática de crédito, seleção por `AI_PROVIDER`/`MODERATION_PROVIDER` e SSE (`job.ready`, `job.rejected`, `job.failed`) |
| **M5** | Telão ao Vivo (`/wall/[code]`) em tela cheia (TV vertical e horizontal): pareamento por código de 8 chars (`WallDevice`), reconexão automática SSE, QR ocioso, revelação em `<canvas>` (line art → fade colorido) em fila FIFO sem sobreposição, mural ao fundo e controles de 1 toque no dashboard (mover/remover) |
| **M5** | Entrega e Impressão Automática: composição 300 DPI com moldura/QR, `PrintJob` + Print Bridge/adapter, página de entrega `/c/[token]` e disparo de e-mail |
| **M6** | `apps/wall-desktop` (Electron + `electron-builder` Windows `.exe`): modo kiosk, auto-start e recuperação pós-crash, impressão silenciosa com template do evento e cópias, fila local persistente offline com retry/backoff, tela de configurações e log visível de erros |
| **M7** | Pós-evento e LGPD: entrega ao convidado em `/c/[token]` (download em tamanho real, compartilhamento e envio por e-mail SMTP/Mailpit), galeria do evento no dashboard (`.zip` em lote e mural PNG em alta resolução 2400 px), rotina agendada de retenção (`retentionDays`), ação manual "Apagar tudo do evento", páginas `/privacidade` e `/termos` e registro explícito em `ConsentRecord` por job |
| **M8** | Produção AWS e monetização: saldo/pacotes de créditos com `PaymentProvider` + `MockPaymentProvider` (`/dashboard/credits`), bloqueio sem saldo (`402`), marca d'água `DEMO` antes da compra, `Dockerfile`s para `api` e `web`, IaC completa AWS (`infra/terraform`: VPC, RDS, ElastiCache Redis, S3 privado, ECR, ECS Fargate, ALB, Secrets Manager), CD (`.github/workflows/deploy-staging.yml`), logs JSON com redaction, `/health/ready` e métricas `/v1/metrics` |
| **M9** | IA real e moderação em cadeia: `GeminiCaricatureProvider` (Nano Banana em `@google/genai`, 1 chamada com `store: false`), `SharpLineArtExtractor` pixel-alinhado substituível, `ChainedModerationProvider` (`RekognitionImageModerationProvider` → `GeminiTextModerationProvider` com short-circuit), script `scripts/benchmark-providers.ts`, ADRs em [DECISIONS.md](file:///c:/Users/hista/OneDrive/Documentos/Sistemas%20hgama/FestaToon/docs/DECISIONS.md) e permissões Rekognition/Secrets Manager no Terraform AWS |
