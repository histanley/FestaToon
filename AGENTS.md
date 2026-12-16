# AGENTS.md — FestaToon

Regras obrigatórias de engenharia, governança e operação para agentes e desenvolvedores no repositório **FestaToon**.

---

## 1. Visão Geral do Produto

**FestaToon** é um SaaS de cabine de caricatura com IA ao vivo para eventos (casamentos, formaturas, eventos corporativos, festas), no estilo do GuestGrin.

Fluxo central do produto:
1. O convidado lê um QR Code exibido no telão (**Wall**) e abre uma página web no celular (sem instalar aplicativo).
2. Tira uma selfie, informa nome e mensagem opcional e aceita o termo de consentimento (**LGPD**).
3. O backend valida o upload, modera imagem e texto, enfileira o job e gera a caricatura via IA em duas etapas visuais.
4. O telão (**Wall**) revela o desenho ao vivo: **line art primeiro**, seguido da **versão colorida**.
5. A caricatura final com moldura e QR do evento é **impressa automaticamente** e entregue ao convidado via **link único, QR Code e e-mail** (quando informado).

---

## 2. Fluxo de Trabalho e Marcos

- **Um marco por vez**: trabalhe estritamente dentro do escopo do marco atual (`M0`, `M1`, ...).
- **Branch dedicada**: nunca implemente diretamente na `main`. Crie e trabalhe em uma branch `feat/m<N>-<slug>` (ex.: `feat/m0-monorepo-bootstrap`).
- **Plano curto antes de codar**: antes de criar ou editar arquivos em um novo marco, apresente um plano objetivo listando os arquivos que serão criados/alterados e aguarde aprovação explícita do usuário.
- **Verificação obrigatória ao concluir o marco**:
  - `pnpm lint`
  - `pnpm typecheck`
  - `pnpm test`
  - `pnpm build`
  - (Quando houver alterações no schema Prisma: `pnpm db:validate` e `pnpm db:generate`)
- **Infraestrutura e desenvolvimento local**:
  - `pnpm infra:up` / `pnpm infra:down` gerenciam os serviços Docker (`postgres`, `redis`, `minio`, `mailpit`).
  - `pnpm dev` sobe `web` e `api` em paralelo; `.github/workflows/ci.yml` executa `install`, `lint`, `typecheck`, `test` e `build`.
- **Controle de Git**: nunca faça `git push`, `merge` para `main` ou alteração destrutiva de histórico sem autorização explícita do usuário.
- **Resumo final**: ao concluir cada marco, relate exatamente o que foi feito, os resultados reais dos comandos executados e o que ficou pendente para o próximo marco.

---

## 3. Mapa do Monorepo

| Caminho | Pacote | Responsabilidade |
| --- | --- | --- |
| `apps/web` | `@festatoon/web` | Frontend Next.js (App Router): Captura Mobile PWA (`/g/[code]`), Telão ao Vivo (`/wall/[code]`), Entrega (`/c/[token]`), Operador (`/login`, `/dashboard`) e Admin (`/admin`) |
| `apps/wall-desktop` | `@festatoon/wall-desktop` | App Electron Windows (kiosk, auto-start, recuperação pós-crash, fila persistente e impressão silenciosa) |
| `apps/api` | `@festatoon/api` | API Fastify + Zod + SSE para stream em tempo real do Wall, ingestão de uploads e endpoints operacionais |
| `apps/worker` | `@festatoon/worker` | Worker BullMQ + Redis: moderação, geração IA (line art → cor), renderização de impressão e notificações |
| `packages/shared` | `@festatoon/shared` | Schemas Zod compartilhados, máquina de estados (`CaricatureJobStatus`) e contratos de eventos do Wall |
| `packages/ai-provider` | `@festatoon/ai-provider` | Interfaces de provedor de IA (line art → cor), presets de estilo e implementação `mock` |
| `packages/db` | `@festatoon/db` | Schema Prisma, cliente PostgreSQL compartilhado e utilitários de persistência |
| `docs/ARCHITECTURE.md` | — | Arquitetura detalhada, fluxos, modelo de dados e roadmap de marcos |

---

## 4. Padrões de Engenharia

- **TypeScript `strict`**: `strict: true`, `noUncheckedIndexedAccess: true` e `noImplicitOverride: true` em todos os pacotes. Proibido usar `any` sem justificativa documentada.
- **Validação de fronteiras com Zod**: toda entrada HTTP, payload de fila, variável de ambiente e evento SSE deve ser validado com schemas de `@festatoon/shared` ou locais ao serviço.
- **Padrão Adapter / Interface**: integrações externas (IA de imagem, moderação de imagem/texto, storage S3/MinIO, impressão e envio de e-mail) devem ser encapsuladas atrás de interfaces TypeScript com implementação `mock` funcional por padrão para desenvolvimento e testes offline.
- **Idioma**:
  - Identificadores de código, nomes de arquivos, símbolos, logs técnicos e schemas em **inglês** (`CaricatureJob`, `guestName`, `assertValidJobTransition`).
  - Interface do usuário (UI), documentação (`AGENTS.md`, `docs/ARCHITECTURE.md`) e mensagens voltadas ao usuário em **português brasileiro (pt-BR)**.
- **Testes automatizados (Vitest)**:
  - Regras de domínio, máquina de estados, pipeline de worker e endpoints da API devem possuir testes determinísticos executáveis sem serviços externos.
  - Nunca remova nem relaxe asserções para fazer um teste passar.
- **Preservação de código e docs**: preserve comentários e docstrings existentes não relacionados à sua alteração.

---

## 5. Privacidade, Segurança e LGPD

1. **Consentimento explícito e versionado**: nenhum upload de selfie pode ser aceito ou enfileirado sem registro explícito (`ConsentRecord`) vinculado à versão vigente do termo (`consentAccepted === true`, `consentVersion`, timestamp e metadados mínimos de auditoria).
2. **Higienização de upload**:
   - Valide magic bytes (JPEG/PNG/WebP) e tamanho máximo de arquivo no servidor antes de aceitar ou persistir.
   - Remova metadados **EXIF** (incluindo GPS/dispositivo) da selfie original antes do armazenamento e do envio para provedores externos.
3. **Storage privado**: selfies originais e artes geradas ficam em bucket privado; o acesso ocorre exclusivamente via **URLs assinadas** com expiração curta ou proxy autenticado.
4. **Retenção curta e expurgo automático**: selfies originais devem possuir política de retenção curta (ex.: 24h após o evento) com rotina automática de expurgo/anonimização, preservando apenas o necessário para entrega e auditoria legal.
5. **Moderação obrigatória antes do telão e da impressão**: toda selfie, nome e mensagem passam por moderação (imagem + texto) antes de entrarem na geração, exibição pública no Wall ou fila de impressão. Jobs reprovados transitam para `REJECTED` e nunca são exibidos no telão.
6. **Isolamento multi-tenant**: toda consulta e mutação no banco, storage e stream deve ser escopada por `organizationId` e/ou `eventId` para evitar vazamento entre eventos ou clientes SaaS.
