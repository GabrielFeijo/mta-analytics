# ⚙️ MTA Analytics Backend (`backend`)

> API REST e WebSocket em **NestJS + Prisma + PostgreSQL + Bull Queue + Redis** para ingestão segura e idempotente de telemetria MTA:SA, processamento assíncrono, agregações espaciais/financeiras em SQL nativo e avaliação contínua de risco (`0.0–1.0`).

[![NestJS](https://img.shields.io/badge/NestJS-10.3-E0234E?logo=nestjs&logoColor=white)](https://nestjs.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.3-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Prisma](https://img.shields.io/badge/Prisma-5.8-2D3748?logo=prisma&logoColor=white)](https://www.prisma.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)](https://redis.io/)
[![Bull](https://img.shields.io/badge/Bull-4.12-F59E0B?style=flat)](https://github.com/OptimalBits/bull)

---

## 🎯 Destaques

- **Ingestão Autenticada via HMAC-SHA256 & Anti-Replay**: [`ApiKeyGuard`](src/common/guards/api-key.guard.ts) exige `x-api-key`, `x-timestamp` (janela máxima de `±5` minutos) e `x-hmac-signature` validado com `crypto.timingSafeEqual` sobre `${timestamp}.${rawBody}`, injetando `serverId` na requisição para rastreamento multi-servidor.
- **Idempotência Ponta a Ponta & Proteção Fora de Ordem**: [`MtaService`](src/mta/mta.service.ts) atribui `jobId` determinístico na Bull Queue (`event:${serverId}:${eventId}`); [`EventProcessor`](src/analytics/processors/event.processor.ts) garante unicidade via índice PostgreSQL `events_eventId_key` (tratando `P2002`), isola side-effects pós-commit (WebSocket/cache em `try/catch` fora da transação), protege perfis contra eventos atrasados (`isNewerThanLastSeen`) e valida `loginAt <= eventTime` em sessões.
- **Segurança HTTP, RBAC de Operadores & WebSocket Multi-Réplica**: [`main.ts`](src/main.ts) habilita `rawBody`, `helmet`, `compression`, `TRUST_PROXY`, CORS por `CORS_ORIGIN` (`CorsIoAdapter`) e validação fail-fast via [`env.validation.ts`](src/common/config/env.validation.ts); [`AuthController`](src/auth/auth.controller.ts) expõe CRUD RBAC de operadores (`/api/auth/operators` para `ADMIN`) e [`PlayersService`](src/players/players.service.ts) restringe IPs de sessão a `ADMIN`/`MODERATOR`; [`AnalyticsGateway`](src/analytics/analytics.gateway.ts) valida JWT, escuta revogações em tempo real via Redis Pub/Sub (`auth:token-revoked`) e executa sweep periódico de expiração a cada `60s`.
- **Healthcheck, SQL Otimizado & Retenção Sequencial**: [`HealthController`](src/health/health.controller.ts) expõe `GET /api/health` (PostgreSQL + Redis); [`ResourceFinesAnalyticsService`](src/analytics/services/resource-fines-analytics.service.ts) consolida telemetria de corridas, veículos e lojas em uma única query CTE (`WITH categorized, filtered, ranked`); [`EconomyMetricsService`](src/analytics/services/economy-metrics.service.ts) calcula `avgPlayerWealth` sobre jogadores ativos (`lastSeen` ≤ 30d) e não banidos; [`MetricProcessor`](src/analytics/processors/metric.processor.ts) executa prune em lotes de `5000` registros e fecha sessões órfãs sequencialmente calculando duração (`1..1440` min).

---

## 🔐 Variáveis de Ambiente ([`.env.example`](.env.example))

| Variável | Obrigatória | Descrição |
| :--- | :--- | :--- |
| `DATABASE_URL` | Sim | String de conexão PostgreSQL utilizada pelo Prisma |
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_PASSWORD` | Sim | Conexão Redis para Bull Queue, cache, heartbeat, Pub/Sub e rate limiting |
| `JWT_SECRET` / `JWT_EXPIRES_IN` | Sim | Chave (mín. 16 chars em produção) e expiração dos tokens JWT |
| `MTA_API_KEYS` / `MTA_SECRET` | Sim | Chaves válidas (`serverId:apiKey`, separadas por vírgula) e segredo HMAC-SHA256 |
| `ALLOW_PUBLIC_REGISTRATION` | Não | `false` por padrão (apenas `ADMIN` registra novos operadores após o 1º cadastro) |
| `TRUST_PROXY` | Não | Configura `trust proxy` no Express (`false` padrão, `1` atrás de Nginx/proxy reverso) |
| `EVENT_RETENTION_DAYS` | Não | Dias de retenção de eventos `player_position` e `player_status_sync` antes do prune (padrão `14`) |
| `CORS_ORIGIN` / `FRONTEND_URL` / `PORT` | Não | Origens permitidas no CORS/Socket.IO e porta HTTP (padrão `3000`) |

---

## 📦 Estrutura do Projeto

```text
backend/
├── prisma/
│   ├── migrations/
│   │   ├── 20260215012801_initial_migration/                 # Estrutura base de tabelas e índices
│   │   ├── 20260216011204_add_player_detail/                 # Campos de perfil do gamemode em players
│   │   ├── 20261121000000_add_dirty_money_and_indexes/       # Campo dirtyMoney e índices de consulta
│   │   ├── 20261122000000_hardening_indexes_and_online_status/ # Flag isOnline e índices de hardening
│   │   └── 20261206000000_event_idempotency_and_search_indexes/ # Índice único events_eventId_key e busca
│   └── schema.prisma                                         # Schema Prisma ORM
├── src/
│   ├── analytics/
│   │   ├── dto/analytics-query.dto.ts                        # HeatmapQueryDto, HoursQueryDto e LimitQueryDto
│   │   ├── processors/
│   │   │   ├── event-mapper.ts                               # Mapeamento puro de transações e métricas (+ .spec.ts)
│   │   │   ├── event.processor.ts                            # Worker Bull idempotente da fila 'events' (+ .spec.ts)
│   │   │   └── metric.processor.ts                           # Workers horários e prune/sessões órfãs (+ .spec.ts)
│   │   ├── services/
│   │   │   ├── dashboard-analytics.service.ts                # KPIs, tendência real, heartbeat e timeline
│   │   │   ├── economy-metrics.service.ts                    # Snapshot (avgPlayerWealth ativo) e overview 7d (+ .spec.ts)
│   │   │   ├── heatmap-analytics.service.ts                  # Grid espacial SQL com limite de 2000 células (+ .spec.ts)
│   │   │   ├── resource-fines-analytics.service.ts           # CTE single-scan de recursos e multas (+ .spec.ts)
│   │   │   └── risk-scoring.service.ts                       # Cálculo normalizado de risco 0.0–1.0 (+ .spec.ts)
│   │   ├── analytics.controller.ts                           # Rotas /api/analytics/*
│   │   ├── analytics.gateway.ts                              # Gateway Socket.IO /analytics + Pub/Sub + sweep 60s (+ .spec.ts)
│   │   ├── analytics.module.ts                               # Módulo Analytics e registro de filas Bull
│   │   └── analytics.service.ts                              # Fachada e agendamento cron no onModuleInit
│   ├── auth/
│   │   ├── dto/auth.dto.ts                                   # LoginDto, RegisterDto, CreateOperatorDto, UpdateOperatorRoleDto
│   │   ├── strategies/jwt.strategy.ts                        # Validação de Bearer JWT e sessão ativa
│   │   ├── auth.controller.ts                                # /api/auth/{login,register,logout,me,operators}
│   │   ├── auth.module.ts                                    # Módulo Auth
│   │   └── auth.service.ts                                   # Hash bcrypt, CRUD RBAC, denylist e Pub/Sub Redis (+ .spec.ts)
│   ├── common/
│   │   ├── adapters/cors-io.adapter.ts                       # Adapter Socket.IO alinhado ao CORS_ORIGIN
│   │   ├── config/env.validation.ts                          # Validação fail-fast de env vars (+ .spec.ts)
│   │   ├── decorators/                                       # @RateLimit e @Roles
│   │   └── guards/                                           # ApiKeyGuard (+ .spec.ts), JwtAuthGuard, RateLimitGuard (+ .spec.ts), RolesGuard
│   ├── database/                                             # DatabaseModule, PrismaService e RedisService (Pub/Sub + pipeline)
│   ├── economy/                                              # /api/economy/* e DTOs validados (+ .spec.ts)
│   ├── health/                                               # GET /api/health (readiness PostgreSQL + Redis)
│   ├── mta/                                                  # DTOs e ingestão /api/mta/* com jobId determinístico
│   ├── players/                                              # /api/players/* com IP restrito por RBAC (+ .spec.ts)
│   ├── app.integration.spec.ts                               # Suíte de integração NestJS (HTTP + Guards + RBAC)
│   ├── app.module.ts                                         # Módulo raiz NestJS
│   └── main.ts                                               # Entry point HTTP (helmet, compression, trust proxy, CORS)
├── .env.example                                              # Variáveis de ambiente exemplo
├── Dockerfile                                                # Multi-stage build (builder, migrator, runner sem npx)
├── docker-compose.yml                                        # PostgreSQL 16 + Redis 7 para desenvolvimento local
├── nest-cli.json                                             # Configuração CLI NestJS
├── package.json                                              # Dependências e scripts
├── tsconfig.json                                             # TypeScript com strictNullChecks habilitado
└── README.md                                                 # Documentação do backend
```

---

## 🚀 Instalação, Docker e Scripts

### Subir banco de dados e cache para desenvolvimento local

```bash
cd backend
docker-compose up -d
```

### Rodar em desenvolvimento

```bash
cd backend
npm install
cp .env.example .env
npx prisma generate
npx prisma migrate deploy
npm run start:dev
```

### Scripts disponíveis ([`package.json`](package.json))

```bash
npm run start:dev       # Dev server com watch
npm run type-check      # Checagem estrita (tsc --noEmit)
npm run build           # Compilação TypeScript para dist/
npm test                # Build + suíte unitária e de integração NestJS (node --test "dist/**/*.spec.js")
npm run start:prod      # Execução em produção (node dist/main)
npm run prisma:generate # Regera o Prisma Client
npm run prisma:migrate  # Cria/aplica migrações em desenvolvimento
npm run prisma:studio   # Interface visual Prisma Studio
```

---

Desenvolvido por **Gabriel Feijó**.
