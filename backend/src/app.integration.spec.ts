import { after, before, describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { PassThrough } from 'node:stream';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { getQueueToken } from '@nestjs/bull';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { AuthController } from './auth/auth.controller';
import { AuthService, hashToken } from './auth/auth.service';
import { JwtStrategy } from './auth/strategies/jwt.strategy';
import { ApiKeyGuard } from './common/guards/api-key.guard';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RateLimitGuard } from './common/guards/rate-limit.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { PrismaService } from './database/prisma.service';
import { RedisService } from './database/redis.service';
import { HealthController } from './health/health.controller';
import { MtaController } from './mta/mta.controller';
import { MtaService } from './mta/mta.service';
import { PlayersController } from './players/players.controller';
import { PlayersService } from './players/players.service';

const TEST_JWT_SECRET = 'integration-test-jwt-secret-key-123456';
const TEST_MTA_SECRET = 'integration-test-mta-hmac-secret-123456';
const TEST_MTA_API_KEY = 'garage-server-secret-api-key';

async function dispatchRequest(
    handler: (req: IncomingMessage, res: ServerResponse) => void,
    options: {
        method: string;
        url: string;
        headers?: Record<string, string>;
        body?: string;
    },
): Promise<{ status: number; body: Record<string, unknown> | null; rawText: string }> {
    return new Promise((resolve, reject) => {
        const socket = new PassThrough();
        const req = new IncomingMessage(socket as unknown as Socket);
        req.method = options.method;
        req.url = options.url;
        req.headers = {
            host: 'localhost',
            ...(options.headers ?? {}),
        };
        if (options.body !== undefined) {
            if (!req.headers['content-type']) {
                req.headers['content-type'] = 'application/json';
            }
            if (!req.headers['content-length']) {
                req.headers['content-length'] = String(Buffer.byteLength(options.body, 'utf8'));
            }
        }

        const chunks: Buffer[] = [];
        const res = new ServerResponse(req);
        res.assignSocket(socket as unknown as Socket);

        const origWrite = res.write.bind(res);
        res.write = ((chunk: Buffer | string, ...rest: unknown[]) => {
            if (chunk) {
                chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
            }
            return (origWrite as (...args: unknown[]) => boolean)(chunk, ...rest);
        }) as typeof res.write;

        const origEnd = res.end.bind(res);
        res.end = ((chunk?: Buffer | string, ...rest: unknown[]) => {
            if (chunk) {
                chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
            }
            const result = (origEnd as (...args: unknown[]) => ServerResponse)(chunk, ...rest);
            const rawText = Buffer.concat(chunks).toString('utf8');
            let parsed: Record<string, unknown> | null = null;
            try {
                parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
            } catch {
                parsed = null;
            }
            resolve({
                status: res.statusCode,
                body: parsed,
                rawText,
            });
            return result;
        }) as typeof res.end;

        socket.on('error', reject);
        handler(req, res);
        if (options.body !== undefined) {
            req.push(Buffer.from(options.body, 'utf8'));
        }
        req.push(null);
    });
}

function signMtaRequest(rawBody: string, timestamp: string): Record<string, string> {
    const hmac = crypto
        .createHmac('sha256', TEST_MTA_SECRET)
        .update(`${timestamp}.${rawBody}`)
        .digest('hex');
    return {
        'x-api-key': TEST_MTA_API_KEY,
        'x-timestamp': timestamp,
        'x-hmac-signature': hmac,
    };
}

describe('Backend HTTP Integration', () => {
    let app: INestApplication;
    let expressHandler: (req: IncomingMessage, res: ServerResponse) => void;
    let jwtService: JwtService;

    const queuedJobs: Array<{ name: string; data: unknown; opts: unknown }> = [];
    const redisKv = new Map<string, string>();
    const replayKeys = new Set<string>();
    const rateCounters = new Map<string, number>();
    let dbHealthy = true;
    let redisHealthy = true;
    let viewerPasswordHash = '';
    const activeSessions = new Map<
        string,
        { adminId: number; expiresAt: Date; admin: { id: number; username: string; role: Role } }
    >();

    before(async () => {
        viewerPasswordHash = await bcrypt.hash('ViewerPass123!', 4);

        const fakePrisma = {
            $queryRaw: async () => {
                if (!dbHealthy) {
                    throw new Error('DB down');
                }
                return [{ '?column?': 1 }];
            },
            admin: {
                findUnique: async (args: { where: { email?: string; id?: number } }) => {
                    if (args.where.email === 'viewer@garage.rp' || args.where.id === 10) {
                        return {
                            id: 10,
                            username: 'ViewerOp',
                            email: 'viewer@garage.rp',
                            password: viewerPasswordHash,
                            role: Role.VIEWER,
                        };
                    }
                    if (args.where.id === 1) {
                        return {
                            id: 1,
                            username: 'RootAdmin',
                            email: 'admin@garage.rp',
                            password: viewerPasswordHash,
                            role: Role.ADMIN,
                        };
                    }
                    return null;
                },
                findMany: async () => [
                    {
                        id: 1,
                        username: 'RootAdmin',
                        email: 'admin@garage.rp',
                        role: Role.ADMIN,
                        createdAt: new Date(),
                        updatedAt: new Date(),
                    },
                ],
            },
            session: {
                create: async (args: {
                    data: { adminId: number; token: string; expiresAt: Date };
                }) => {
                    const admin =
                        args.data.adminId === 1
                            ? { id: 1, username: 'RootAdmin', role: Role.ADMIN }
                            : { id: 10, username: 'ViewerOp', role: Role.VIEWER };
                    activeSessions.set(args.data.token, {
                        adminId: args.data.adminId,
                        expiresAt: args.data.expiresAt,
                        admin,
                    });
                    return { id: 'sess-1', ...args.data };
                },
                findFirst: async (args: {
                    where: { OR: Array<{ token: string }> };
                }) => {
                    for (const clause of args.where.OR) {
                        const found = activeSessions.get(clause.token);
                        if (found) {
                            return found;
                        }
                    }
                    return null;
                },
                deleteMany: async () => ({ count: 1 }),
            },
            player: {
                findUnique: async (args: {
                    where: { id: number };
                    include: { sessions: { select: { ip: boolean } } };
                }) => {
                    if (args.where.id !== 42) {
                        return null;
                    }
                    return {
                        id: 42,
                        serial: 'SER-42',
                        lastUsername: 'Speedster',
                        sessions: [
                            {
                                id: 5,
                                playerId: 42,
                                loginAt: new Date('2026-12-06T10:00:00.000Z'),
                                logoutAt: null,
                                duration: null,
                                ...(args.include.sessions.select.ip ? { ip: '10.0.0.42' } : {}),
                            },
                        ],
                        transactions: [],
                        relationships: [],
                    };
                },
            },
        } as unknown as PrismaService;

        const fakeRedis = {
            ping: async () => {
                if (!redisHealthy) {
                    throw new Error('Redis down');
                }
                return 'PONG';
            },
            get: async (key: string) => redisKv.get(key) ?? null,
            set: async (key: string, value: string) => {
                redisKv.set(key, value);
            },
            exists: async (key: string) => redisKv.has(key),
            setNxEx: async (key: string) => {
                if (replayKeys.has(key)) {
                    return false;
                }
                replayKeys.add(key);
                return true;
            },
            incrementWithTtl: async (key: string) => {
                const next = (rateCounters.get(key) ?? 0) + 1;
                rateCounters.set(key, next);
                return next;
            },
            publish: async () => 1,
            pipeline: () => ({
                setex: () => undefined,
                del: () => undefined,
                exec: async () => [],
            }),
        } as unknown as RedisService;

        const fakeEventsQueue = {
            add: async (name: string, data: unknown, opts: unknown) => {
                queuedJobs.push({ name, data, opts });
                return { id: 'q-1' };
            },
            addBulk: async (jobs: Array<{ name: string; data: unknown; opts: unknown }>) => {
                queuedJobs.push(...jobs);
                return [];
            },
        };

        const moduleRef = await Test.createTestingModule({
            imports: [
                PassportModule,
                JwtModule.register({
                    secret: TEST_JWT_SECRET,
                    signOptions: { expiresIn: '1h' },
                }),
            ],
            controllers: [MtaController, AuthController, HealthController, PlayersController],
            providers: [
                {
                    provide: ConfigService,
                    useValue: {
                        get: (key: string, defaultValue?: unknown) => {
                            const values: Record<string, string> = {
                                JWT_SECRET: TEST_JWT_SECRET,
                                JWT_EXPIRES_IN: '1h',
                                MTA_API_KEYS: `garage-main:${TEST_MTA_API_KEY}`,
                                MTA_SECRET: TEST_MTA_SECRET,
                            };
                            return values[key] ?? defaultValue;
                        },
                    } as unknown as ConfigService,
                },
                MtaService,
                AuthService,
                JwtStrategy,
                PlayersService,
                ApiKeyGuard,
                RolesGuard,
                RateLimitGuard,
                JwtAuthGuard,
                { provide: PrismaService, useValue: fakePrisma },
                { provide: RedisService, useValue: fakeRedis },
                { provide: getQueueToken('events'), useValue: fakeEventsQueue },
            ],
        }).compile();

        app = moduleRef.createNestApplication({ rawBody: true });
        app.useGlobalPipes(
            new ValidationPipe({
                whitelist: true,
                transform: true,
                forbidNonWhitelisted: true,
                transformOptions: {
                    enableImplicitConversion: true,
                },
            }),
        );
        app.setGlobalPrefix('api');
        await app.init();

        expressHandler = app.getHttpAdapter().getInstance();
        jwtService = moduleRef.get(JwtService);
    });

    after(async () => {
        if (app) {
            await app.close();
        }
    });

    it('reports health status 200 when up and 503 when degraded', async () => {
        dbHealthy = true;
        redisHealthy = true;
        const okRes = await dispatchRequest(expressHandler, {
            method: 'GET',
            url: '/api/health',
        });
        assert.equal(okRes.status, 200);
        assert.equal(okRes.body?.status, 'ok');

        redisHealthy = false;
        const degradedRes = await dispatchRequest(expressHandler, {
            method: 'GET',
            url: '/api/health',
        });
        assert.equal(degradedRes.status, 503);
        assert.equal(degradedRes.body?.status, 'degraded');
        redisHealthy = true;
    });

    it('verifies rawBody HMAC signature, anti-replay, ValidationPipe, and Bull jobId on /api/mta/event', async () => {
        const payload = JSON.stringify({
            eventId: 'evt-integ-1',
            eventType: 'player_join',
            playerSerial: 'SER-90',
            playerName: 'Tester',
            data: { money: 1000 },
        });
        const timestamp = String(Date.now());
        const headers = signMtaRequest(payload, timestamp);

        const accepted = await dispatchRequest(expressHandler, {
            method: 'POST',
            url: '/api/mta/event',
            headers,
            body: payload,
        });
        assert.equal(accepted.status, 200, accepted.rawText);
        assert.equal(accepted.body?.success, true);
        assert.equal(queuedJobs.length, 1);
        assert.equal((queuedJobs[0].opts as { jobId?: string }).jobId, 'event:garage-main:evt-integ-1');

        const replayed = await dispatchRequest(expressHandler, {
            method: 'POST',
            url: '/api/mta/event',
            headers,
            body: payload,
        });
        assert.equal(replayed.status, 401);

        const invalidPayload = JSON.stringify({
            eventType: 'player_join',
            playerSerial: 'SER-90',
            playerName: 'Tester',
            data: {},
            unexpectedField: true,
        });
        const invalidRes = await dispatchRequest(expressHandler, {
            method: 'POST',
            url: '/api/mta/event',
            headers: signMtaRequest(invalidPayload, String(Date.now())),
            body: invalidPayload,
        });
        assert.equal(invalidRes.status, 400);
    });

    it('enforces RolesGuard, IP redaction by role, and RateLimitGuard across Auth and Players routes', async () => {
        const viewerToken = jwtService.sign({
            sub: 10,
            username: 'ViewerOp',
            role: Role.VIEWER,
            jti: 'jti-viewer',
        });
        activeSessions.set(hashToken(viewerToken), {
            adminId: 10,
            expiresAt: new Date(Date.now() + 3_600_000),
            admin: { id: 10, username: 'ViewerOp', role: Role.VIEWER },
        });

        const adminToken = jwtService.sign({
            sub: 1,
            username: 'RootAdmin',
            role: Role.ADMIN,
            jti: 'jti-admin',
        });
        activeSessions.set(hashToken(adminToken), {
            adminId: 1,
            expiresAt: new Date(Date.now() + 3_600_000),
            admin: { id: 1, username: 'RootAdmin', role: Role.ADMIN },
        });

        const forbiddenOperators = await dispatchRequest(expressHandler, {
            method: 'GET',
            url: '/api/auth/operators',
            headers: { authorization: `Bearer ${viewerToken}` },
        });
        assert.equal(forbiddenOperators.status, 403, forbiddenOperators.rawText);

        const allowedOperators = await dispatchRequest(expressHandler, {
            method: 'GET',
            url: '/api/auth/operators',
            headers: { authorization: `Bearer ${adminToken}` },
        });
        assert.equal(allowedOperators.status, 200);
        assert.ok(Array.isArray(allowedOperators.body));

        const viewerPlayer = await dispatchRequest(expressHandler, {
            method: 'GET',
            url: '/api/players/42',
            headers: { authorization: `Bearer ${viewerToken}` },
        });
        assert.equal(viewerPlayer.status, 200);
        const viewerSessions = viewerPlayer.body?.sessions as Array<{ ip?: string }>;
        assert.equal('ip' in viewerSessions[0], false);

        const adminPlayer = await dispatchRequest(expressHandler, {
            method: 'GET',
            url: '/api/players/42',
            headers: { authorization: `Bearer ${adminToken}` },
        });
        assert.equal(adminPlayer.status, 200);
        const adminSessions = adminPlayer.body?.sessions as Array<{ ip?: string }>;
        assert.equal(adminSessions[0].ip, '10.0.0.42');

        const loginBody = JSON.stringify({
            email: 'viewer@garage.rp',
            password: 'ViewerPass123!',
        });
        let rateLimitedStatus = 0;
        for (let i = 0; i < 11; i += 1) {
            const loginRes = await dispatchRequest(expressHandler, {
                method: 'POST',
                url: '/api/auth/login',
                body: loginBody,
            });
            rateLimitedStatus = loginRes.status;
            if (i < 10) {
                assert.equal(loginRes.status, 200);
            }
        }
        assert.equal(rateLimitedStatus, 429);
    });
});
