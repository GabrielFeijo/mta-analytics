# 📊 MTA Analytics

> Plataforma full-stack de telemetria, auditoria econômica, cartografia térmica e detecção de anomalias em tempo real para **MTA:SA Roleplay**, composta por coletor Lua 100% server-side com assinatura HMAC-SHA256 e spool local, API NestJS + Prisma + Bull/Redis, WebSocket autenticado multi-réplica e dashboard SPA projetado no design system **"Garage Night"** em conjunto com o `mta_radar`, o `mta_racing` e o `mta_speedometer`.

[![MTA:SA](https://img.shields.io/badge/MTA%3ASA-%3E%3D1.5.9-1E2024?style=flat)](https://multitheftauto.com/)
[![Lua](https://img.shields.io/badge/Lua-Server--Only_%2B_HMAC--SHA256-2C2D72?logo=lua&logoColor=white)](https://www.lua.org/)
[![NestJS](https://img.shields.io/badge/NestJS-10.3-E0234E?logo=nestjs&logoColor=white)](https://nestjs.com/)
[![React](https://img.shields.io/badge/React-18.2-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.3-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-5.0-646CFF?logo=vite&logoColor=white)](https://vitejs.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3.4-38B2AC?logo=tailwind-css&logoColor=white)](https://tailwindcss.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)](https://redis.io/)
[![Design System](https://img.shields.io/badge/Design_System-Garage_Night-D9482F)](frontend/src/styles/tokens.css)

---

## 📸 Preview do Painel

### Visão geral e telemetria ao vivo
![Visão geral do dashboard](docs/images/overview.png)

### Cartografia térmica de San Andreas (Heatmap)
![Mapa de calor Garage Night](docs/images/heatmap.png)

### Auditoria de pilotos e ficha de telemetria
| Monitoramento de pilotos online e risco | Ficha completa de telemetria do piloto |
| :---: | :---: |
| ![Lista de jogadores](docs/images/players.png) | ![Modal de detalhes do piloto](docs/images/player-modal.png) |

### Economia e radar de multas
| Massa monetária e livro-razão em tempo real | Autuações de trânsito e maiores infratores |
| :---: | :---: |
| ![Módulo econômico](docs/images/economy.png) | ![Radar de multas](docs/images/fines.png) |

### Lojas, concessionárias e corridas clandestinas (`mta_racing`)
![Telemetria de corridas e lojas](docs/images/resources.png)

---

## 🎯 Destaques

- **Coletor Lua 100% Server-Side & Resiliente (`mta_analytics_resource`)**: credenciais configuradas via [`server/secrets.json`](mta_analytics_resource/server/secrets.example.json) ou `settings.xml` do MTA (sem expor segredos ao client), `eventId` único por evento (`MtaAnalyticsUtils.generateEventId()`), relógio monotônico ancorado (`nowMs()`), spool local de contingência em `server/pending-spool.json` persistido no `onResourceStop` e restaurado no `onResourceStart`, resolução automática de `targetPlayer` para `targetSerial`/`targetName` no `logEvent`, assinatura **HMAC-SHA256 RFC 2104** ([`crypto.lua`](mta_analytics_resource/server/core/crypto.lua)), agregação de dano em `1500ms` ([`combat-events.lua`](mta_analytics_resource/server/collectors/combat-events.lua)) e **Circuit Breaker FSM** ([`request.lua`](mta_analytics_resource/server/core/request.lua)).
- **Backend NestJS Idempotente, Seguro & Auditado**: [`ApiKeyGuard`](backend/src/common/guards/api-key.guard.ts) com `crypto.timingSafeEqual` e janela anti-replay (`±5 min`), idempotência ponta a ponta via `eventId` (`jobId` determinístico na Bull Queue + índice único PostgreSQL `events_eventId_key` + isolamento de side-effects pós-commit), proteção contra eventos fora de ordem (`isNewerThanLastSeen` e `loginAt <= eventTime`), `GET /api/health` ([`health.controller.ts`](backend/src/health/health.controller.ts)), CRUD RBAC de operadores (`/api/auth/operators`), cálculo de `avgPlayerWealth` alinhado a jogadores ativos não banidos, prune sequencial com duração de sessões órfãs ([`metric.processor.ts`](backend/src/analytics/processors/metric.processor.ts)), CTE single-scan SQL em [`ResourceFinesAnalyticsService`](backend/src/analytics/services/resource-fines-analytics.service.ts) e revogação WebSocket multi-réplica via Redis Pub/Sub (`auth:token-revoked`) + sweep de expiração a cada `60s` ([`analytics.gateway.ts`](backend/src/analytics/analytics.gateway.ts)).
- **Frontend SPA Modular (`kebab-case`) & Resiliente**: roteamento com code-splitting (`React.lazy` + `Suspense`), `ErrorBoundary` global ([`error-boundary.tsx`](frontend/src/components/common/error-boundary.tsx)), chunks manuais de vendors no Vite (`vendor-react`, `vendor-charts`, `vendor-query`, `vendor-socket`), resolução automática de `WS_URL` em produção ([`ws-url.ts`](frontend/src/lib/ws-url.ts)), rota `/operators` exclusiva para `ADMIN`, ficha do piloto com abas `Timeline (24h)`, `Transações` e `Sessões` (IP condicionado ao RBAC), Modo Snapshot Local ([`telemetry-snapshot.ts`](frontend/src/mocks/telemetry-snapshot.ts)) e suíte de testes offline (`npm test`).
- **Infraestrutura Docker Pronta para Produção**: [`docker-compose.yml`](docker-compose.yml) na raiz orquestra `postgresql`, `redis`, `backend-migrate` (target `migrator`), `backend` (target `runner` sem `npx`) e `frontend` Nginx com proxy reverso para `/api/` e `/socket.io/`, `/healthz` e cabeçalhos de segurança/CSP, além de [`backend/docker-compose.yml`](backend/docker-compose.yml) para desenvolvimento local.
- **Design System "Garage Night" & Ecossistema RP**: paleta noturna de alta legibilidade em [`tokens.css`](frontend/src/styles/tokens.css), fontes locais embarcadas e auditoria unificada de corridas clandestinas (`mta_racing`), concessionárias (`carshop`), lojas, oficinas, postos e radares de trânsito (`fine_issued`).

---

## 🔌 API, WebSocket e Exports

### Endpoints REST (`/api`)

| Grupo | Endpoint | Autenticação | Finalidade |
| :--- | :--- | :--- | :--- |
| **Saúde** | `GET /api/health` | Público | Verifica conectividade com PostgreSQL e Redis (`200` ou `503`) |
| **Ingestão MTA** | `POST /api/mta/event` · `POST /api/mta/events/batch` · `POST /api/mta/heartbeat` | HMAC-SHA256 + `x-api-key` | Recebe evento unitário, lote (`1..200`) e pulso de saúde do servidor |
| **Autenticação** | `POST /api/auth/login` · `POST /api/auth/register` | Público (Rate-Limit Redis) | Autentica operador ou registra (1º admin livre; demais restritos) |
| **Sessão & RBAC** | `GET /api/auth/me` · `POST /api/auth/logout` · `GET/POST /api/auth/operators` · `PATCH /api/auth/operators/:id/role` · `DELETE /api/auth/operators/:id` | JWT Bearer (`ADMIN` em `/operators`) | Perfil, revogação de sessão e gestão completa de operadores |
| **Analytics** | `GET /api/analytics/dashboard` · `server-status` · `overview` · `heatmap` · `events/recent` · `players/:id/activity` · `resources` · `fines` | JWT Bearer | KPIs do painel, status do servidor, fluxo 7d, heatmap SQL, recursos e multas |
| **Jogadores** | `GET /api/players/online` · `search?q=` · `:id` · `:id/stats` | JWT Bearer | Jogadores ativos (últimos 5 min), busca global e ficha completa |
| **Economia** | `GET /api/economy/snapshot` · `timeseries` · `transactions/recent` · `transactions/player/:id` | JWT Bearer | Snapshot monetário, séries (`24h`/`7d`/`30d`) e livro-razão |

### WebSocket em Tempo Real (`ws://.../analytics`)

| Direção | Evento | Payload / Comportamento |
| :--- | :--- | :--- |
| **Conexão** | `connect` (`auth: { token }`) | Valida JWT + checagem de revogação (Redis + Pub/Sub) e emite `initial-data` |
| **Cliente → Servidor** | `subscribe:heatmap` · `subscribe:players` | Entra na sala e recebe `heatmap:data` ou `players:list` |
| **Servidor → Cliente** | `event:new` · `player:online` · `player:offline` · `economy:update` | Atualiza feed, contagem online e snapshot econômico em tempo real |

### Exports do Resource Lua ([`meta.xml`](mta_analytics_resource/meta.xml))

- `logTransaction(player, transType, amount, description)` (`server`) → registra movimentação financeira tipada (`job_payout`, `shop_purchase`, `race_dirty_earn`, `deposit`, etc.)
- `logMoneyChange(player, amount, newBalance, changeSource)` (`server`) → registra variação direta de saldo (`player_money_change`)
- `logVehiclePurchase(player, model, price, paymentMethod)` (`server`) → registra aquisição em concessionária (`vehicle_purchase`)
- `logFine(player, amount, reason, plate)` (`server`) → registra autuação de radar/trânsito (`fine_issued`)
- `logEvent(player, eventType, data)` (`server`) → registra evento customizado resolvendo automaticamente `targetPlayer` em `targetSerial`/`targetName`
- `getQueueStatus()` (`server`) → retorna `{ pending, totalQueued, totalDropped, circuitOpen, circuitState, inFlight }`

```lua
exports["mta_analytics_resource"]:logTransaction(player, "race_dirty_earn", 45000, "1º Lugar — High Stakes: El Corona")
exports["mta_analytics_resource"]:logFine(player, 4800, "Radar 198 km/h — Mulholland", "R34-9981")
```

---

## 📦 Estrutura do Projeto

```text
[MTA-ANALYTICS]/
├── backend/                                          # API NestJS + Bull Queue + Prisma ORM
│   ├── prisma/
│   │   ├── migrations/                               # 5 migrations SQL (incl. hardening e idempotência)
│   │   └── schema.prisma                             # Modelos Admin, Session, Player, Event, Transaction, Metrics
│   ├── src/
│   │   ├── analytics/
│   │   │   ├── dto/analytics-query.dto.ts            # Validação de queries (heatmap, hours, limit)
│   │   │   ├── processors/                           # event-mapper, event.processor (idempotente), metric.processor (+ .spec.ts)
│   │   │   ├── services/                             # dashboard, economy-metrics, heatmap, resource-fines (CTE), risk-scoring (+ .spec.ts)
│   │   │   ├── analytics.controller.ts               # Endpoints REST /api/analytics/*
│   │   │   ├── analytics.gateway.ts                  # Gateway Socket.IO /analytics + Pub/Sub + sweep 60s (+ .spec.ts)
│   │   │   ├── analytics.module.ts                   # Registro de filas Bull e serviços SRP
│   │   │   └── analytics.service.ts                  # Fachada e agendamento de jobs recorrentes
│   │   ├── auth/                                     # Login, registro, logout, /operators RBAC e Pub/Sub (+ .spec.ts)
│   │   ├── common/                                   # env.validation, CorsIoAdapter, decorators e guards (+ .spec.ts)
│   │   ├── database/                                 # PrismaService e RedisService (pipeline + Pub/Sub)
│   │   ├── economy/                                  # Endpoints e validações de economia e transações (+ .spec.ts)
│   │   ├── health/                                   # HealthController (GET /api/health)
│   │   ├── mta/                                      # DTOs e ingestão autenticada com jobId determinístico
│   │   ├── players/                                  # Jogadores online, busca e ficha com IP por RBAC (+ .spec.ts)
│   │   ├── app.integration.spec.ts                   # Testes de integração NestJS
│   │   ├── app.module.ts                             # Módulo raiz NestJS
│   │   └── main.ts                                   # Bootstrap HTTP (helmet, compression, trust proxy, CORS)
│   ├── .env.example                                  # Template de configuração do backend
│   ├── Dockerfile                                    # Multi-stage (builder, migrator, runner sem npx)
│   ├── docker-compose.yml                            # PostgreSQL 16 + Redis 7 para dev local
│   ├── package.json                                  # Scripts (type-check, build, test)
│   └── README.md                                     # Documentação específica do backend
├── frontend/                                         # Painel SPA React + Vite + Tailwind CSS (Garage Night)
│   ├── public/                                       # Cartografia de San Andreas e fontes locais
│   ├── scripts/run-tests.mjs                         # Executor offline de testes (esbuild + node --test)
│   ├── src/
│   │   ├── components/                               # common (incl. ErrorBoundary), dashboard, economy, layout, players, ui
│   │   ├── contexts/analytics-socket-context.tsx     # Conexão Socket.IO única com multiplexação de listeners
│   │   ├── hooks/                                    # useAnalyticsSocket e useDebouncedValue
│   │   ├── lib/                                      # cn, formatters, query-client, san-andreas-map, ws-url (+ .spec.ts)
│   │   ├── mocks/telemetry-snapshot.ts               # Dataset isolado para o Modo Snapshot Local (+ .spec.ts)
│   │   ├── pages/                                    # dashboard, players, economy, fines, resources, operators, login, register
│   │   ├── services/                                 # http-client Axios e módulos auth/analytics/players/economy
│   │   ├── stores/                                   # Stores Zustand (auth-store e dashboard-store + .spec.ts)
│   │   ├── styles/                                   # Tokens CSS Garage Night e estilos globais
│   │   ├── types/telemetry.ts                        # Contratos TypeScript estritos (zero any)
│   │   ├── app.tsx                                   # Roteamento lazy-loaded autenticado e público
│   │   └── main.tsx                                  # Entry point React + ErrorBoundary + React Query
│   ├── .env.example                                  # URLs VITE_API_URL e VITE_WS_URL
│   ├── Dockerfile                                    # Build Vite + Nginx Alpine
│   ├── nginx.conf                                    # Proxy reverso /api/ e /socket.io/, /healthz e headers CSP
│   ├── package.json                                  # Scripts (dev, type-check, test, build)
│   ├── vite.config.ts                                # Manual vendor chunks (react, charts, query, socket)
│   └── README.md                                     # Documentação específica do frontend
├── mta_analytics_resource/                           # Resource Lua 100% server-side para MTA:SA
│   ├── server/
│   │   ├── collectors/                               # combat-events.lua, player-details.lua, player-events.lua
│   │   ├── core/                                     # crypto.lua, exports.lua, queue.lua, request.lua, utils.lua
│   │   ├── config.lua                                # Leitura de settings.xml e secrets.json, intervalos e debug
│   │   ├── main.lua                                  # Timers, restoreSpool (start) e persistSpool/flush (stop)
│   │   └── secrets.example.json                      # Template para criação de server/secrets.json
│   ├── meta.xml                                      # Manifesto server-only, exports e ACL
│   └── README.md                                     # Documentação específica do resource Lua
├── docs/images/                                      # Capturas reais do painel usadas neste README
├── docker-compose.yml                                # Stack completa (DB, Redis, migrator, backend, frontend Nginx)
└── README.md                                         # Visão geral completa do projeto
```

---

## 🚀 Instalação, Ativação e Verificação

### Opção A — Stack Completa com Docker (Produção / Homologação)

```bash
docker compose up -d --build
```

- **Painel + Proxy Reverso Nginx**: `http://localhost:8080` (`/api/`, `/socket.io/` e `/healthz`)
- **Migrations**: executadas automaticamente pelo serviço `backend-migrate` (`target: migrator`) antes da subida do `backend` (`target: runner`).

### Opção B — Desenvolvimento Local

#### 1. Subir PostgreSQL e Redis (Docker)

```bash
cd backend
docker-compose up -d
```

#### 2. Configurar e iniciar o Backend

```bash
cd backend
npm install
cp .env.example .env
npx prisma generate
npx prisma migrate deploy
npm run start:dev
```

#### 3. Configurar e iniciar o Frontend

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

- **Painel Web**: `http://localhost:5173` (sem backend ativo, use **Inspecionar Telemetria (Snapshot Local)** na tela de login)
- **API REST**: `http://localhost:3000/api` (healthcheck em `GET /api/health`)
- **WebSocket**: `ws://localhost:3000/analytics`

### Ativação do Resource no Servidor MTA:SA

1. Copie [`mta_analytics_resource/server/secrets.example.json`](mta_analytics_resource/server/secrets.example.json) para `mta_analytics_resource/server/secrets.json` e configure `apiUrl`, `apiKey` e `apiSecret` alinhando com `MTA_API_KEYS` e `MTA_SECRET` do backend (ou defina as mesmas settings no `settings.xml` do servidor MTA).
2. Garanta permissão ACL para `function.fetchRemote` declarada em [`meta.xml`](mta_analytics_resource/meta.xml) (`aclrequest allow mta_analytics_resource all`).
3. No console do servidor MTA:

```text
refresh
start mta_analytics_resource
```

### Verificação Automatizada

```bash
cd backend && npx prisma generate && npm run type-check && npm run build && npm test

cd frontend && npm run type-check && npm test && npm run build
```

---

Desenvolvido por **Gabriel Feijó**.
