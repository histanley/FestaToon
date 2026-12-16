# ARCHITECTURE.md — FestaToon

Documento vivo de arquitetura do SaaS **FestaToon** (cabine de caricatura com IA ao vivo).

---

## 1. Visão Arquitetural

O **FestaToon** é estruturado como um monorepo `pnpm` com separação clara entre frontend, API HTTP/SSE, processamento assíncrono em fila e pacotes compartilhados de domínio e banco de dados.

```mermaid
flowchart LR
    Guest["Convidado (Web Mobile)<br/>/e/[slug]"] -->|"1. Selfie + Nome + Mensagem + LGPD"| API["API Fastify<br/>(@festatoon/api)"]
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
| `@festatoon/web` | `apps/web` | Next.js 15 (App Router), React 19, TypeScript | Interfaces web: Mobile (`/e/[slug]`), Wall (`/wall/[slug]`), Entrega (`/c/[token]`), Admin (`/admin`) |
| `@festatoon/api` | `apps/api` | Fastify 5, Zod, SSE | API REST, ingestão segura de selfies, leitura de status, stream SSE do Wall e painel admin |
| `@festatoon/worker` | `apps/worker` | BullMQ, Redis, Sharp/Canvas (marcos futuros) | Pipeline assíncrono de moderação, geração IA em 2 fases, composição para impressão e envio de e-mail |
| `@festatoon/shared` | `packages/shared` | TypeScript, Zod | Máquina de estados `CaricatureJobStatus`, schemas de entrada e contratos de eventos do Wall |
| `@festatoon/ai-provider` | `packages/ai-provider` | TypeScript | Contratos de geração IA em 2 fases (`AiCaricatureProvider`), presets de estilo e `MockAiCaricatureProvider` |
| `@festatoon/db` | `packages/db` | Prisma, PostgreSQL | Schema relacional multi-tenant, cliente singleton e migrações |

---

## 3. Máquina de Estados do Job (`CaricatureJobStatus`)

Toda caricatura segue uma máquina de estados estrita validada por `assertValidJobTransition` em `@festatoon/shared`:

```mermaid
stateDiagram-v2
    [*] --> PENDING_UPLOAD
    PENDING_UPLOAD --> QUEUED
    PENDING_UPLOAD --> FAILED
    QUEUED --> MODERATING
    QUEUED --> FAILED
    MODERATING --> GENERATING_LINEART: Aprovado
    MODERATING --> REJECTED: Bloqueado na moderação
    MODERATING --> FAILED
    GENERATING_LINEART --> GENERATING_COLOR: Line art pronta (evento Wall)
    GENERATING_LINEART --> FAILED
    GENERATING_COLOR --> COMPLETED: Cor pronta (evento Wall + Print + Entrega)
    GENERATING_COLOR --> FAILED
    REJECTED --> [*]
    COMPLETED --> [*]
    FAILED --> [*]
```

Regras:
- `REJECTED`, `COMPLETED` e `FAILED` são estados terminais.
- O telão só recebe eventos a partir da conclusão de `GENERATING_LINEART` (`job.lineart_ready`) e `GENERATING_COLOR` (`job.color_ready`).
- Reprovações em `MODERATING` encerram em `REJECTED` com motivo auditável (`rejectionReason`) e sem exibição pública.

---

## 4. Modelo de Dados Inicial (Multi-Tenant + LGPD)

Definido em [schema.prisma](file:///c:/Users/hista/OneDrive/Documentos/Sistemas%20hgama/FestaToon/packages/db/prisma/schema.prisma):

- **`Organization`**: locatário SaaS dono dos eventos, limites e branding.
- **`Event`**: evento individual (`slug` único, título, `status` `DRAFT | LIVE | ENDED | ARCHIVED`, `autoPrintEnabled`, `retentionHours`, `moderationRequired`).
- **`ConsentRecord`**: registro imutável do aceite LGPD (`consentVersion`, `acceptedAt`, `ipHash`, `userAgent`, vinculado ao `Event` e ao `CaricatureJob`).
- **`CaricatureJob`**: ciclo completo da solicitação do convidado (`status`, `guestName`, `guestMessage`, `guestEmail`, `deliveryToken`, chaves privadas no bucket para selfie, line art, arte colorida e arte de impressão, timestamps de estágio e `selfiePurgeAt`).
- **`PrintJob`**: fila de impressão vinculada ao `CaricatureJob` (`status`: `PENDING | DISPATCHED | PRINTED | FAILED`, `printerTarget`, `copies`, `attempts`, `errorMessage`).

Todos os modelos operacionais carregam `organizationId` e `eventId` indexados para isolamento entre clientes.

---

## 5. Tempo Real no Telão (Wall)

1. A página `/wall/[slug]` abre uma conexão **SSE** (`GET /v1/events/:slug/wall/stream`).
2. A API escuta o canal Redis Pub/Sub do evento (`wall:event:<eventId>`) e envia eventos tipados (`WallEventSchema`):
   - `wall.heartbeat`: mantém a conexão ativa e sinaliza saúde do stream.
   - `job.lineart_ready`: dispara a primeira fase do reveal no telão (traço/line art sendo desenhado ao vivo, com nome e mensagem do convidado).
   - `job.color_ready`: dispara a segunda fase do reveal (aplicação de cor sobre o traço, transição para galeria e QR de download).
3. O cliente do Wall mantém uma **fila local de reprodução** para evitar sobreposição visual quando vários convidados enviam selfies simultaneamente, garantindo tempo mínimo de tela por caricatura.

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
| **M1** | Storage privado (S3/MinIO), sanitização de upload (magic bytes + remoção EXIF), registro de consentimento LGPD, criação de evento e endpoints de ingestão na API |
| **M2** | Experiência Mobile do convidado (`/e/[slug]`): câmera/selfie, nome/mensagem, termo LGPD, upload, acompanhamento de status em tempo real |
| **M3** | Pipeline completo do Worker (BullMQ): moderação (texto/imagem), provedor de IA plugável (line art → cor) + Redis Pub/Sub |
| **M4** | Telão ao Vivo (`/wall/[slug]`): SSE com fila de apresentação, animação de reveal em 2 etapas (line art → cor), QR Code de entrada e modo exibição contínua |
| **M5** | Entrega e Impressão Automática: composição 300 DPI com moldura/QR, `PrintJob` + Print Bridge/adapter, página de entrega `/c/[token]` e disparo de e-mail |
| **M6** | Painel Admin (`/admin`), autenticação multi-tenant, moderação manual/overrides, reimpressão, métricas do evento e rotina automática de expurgo LGPD |
