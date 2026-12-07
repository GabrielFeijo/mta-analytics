import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';
import { Job } from 'bull';
import { PrismaService } from '../../database/prisma.service';
import { RedisService } from '../../database/redis.service';
import { PlayerEventPayload } from '../../mta/dto/player-event.dto';
import { AnalyticsGateway } from '../analytics.gateway';
import { DashboardAnalyticsService } from '../services/dashboard-analytics.service';
import { RiskScoringService } from '../services/risk-scoring.service';
import { EventProcessor } from './event.processor';

function createJob(data: PlayerEventPayload): Job<PlayerEventPayload> {
    return { id: 'job-1', data } as unknown as Job<PlayerEventPayload>;
}

describe('EventProcessor', () => {
    it('skips duplicate events matched by eventId before mutating player or broadcasting', async () => {
        let upserted = false;
        let created = false;
        const broadcasts: Array<{ eventType: string; data: unknown }> = [];

        const tx = {
            event: {
                findUnique: async (args: { where: { eventId: string } }) => {
                    assert.equal(args.where.eventId, 'srv-1:evt-100');
                    return { id: BigInt(99) };
                },
                create: async () => {
                    created = true;
                    return {};
                },
            },
            player: {
                findUnique: async () => null,
                upsert: async () => {
                    upserted = true;
                    return { id: 1, riskScore: 0 };
                },
            },
        };

        const fakePrisma = {
            $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
        } as unknown as PrismaService;
        const fakeRedis = { del: async () => undefined } as unknown as RedisService;
        const fakeGateway = {
            broadcastEvent: (eventType: string, data: unknown) => {
                broadcasts.push({ eventType, data });
            },
        } as unknown as AnalyticsGateway;
        const fakeDashboard = {
            getOnlinePlayersCount: async () => 1,
        } as unknown as DashboardAnalyticsService;
        const fakeRisk = {
            evaluateForEvent: async () => 0,
        } as unknown as RiskScoringService;

        const processor = new EventProcessor(
            fakePrisma,
            fakeRedis,
            fakeGateway,
            fakeDashboard,
            fakeRisk,
        );

        await processor.handleEvent(
            createJob({
                eventId: 'evt-100',
                serverId: 'srv-1',
                eventType: 'player_join',
                playerSerial: 'SER-1',
                playerName: 'Driver',
                data: {},
            }),
        );

        assert.equal(upserted, false);
        assert.equal(created, false);
        assert.equal(broadcasts.length, 0);
    });

    it('treats P2002 unique violation on eventId as idempotent duplicate without throwing', async () => {
        const fakePrisma = {
            $transaction: async () => {
                throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
                    code: 'P2002',
                    clientVersion: '5.22.0',
                    meta: { target: ['eventId'] },
                });
            },
        } as unknown as PrismaService;
        const fakeRedis = { del: async () => undefined } as unknown as RedisService;
        const fakeGateway = { broadcastEvent: () => undefined } as unknown as AnalyticsGateway;
        const fakeDashboard = {
            getOnlinePlayersCount: async () => 0,
        } as unknown as DashboardAnalyticsService;
        const fakeRisk = { evaluateForEvent: async () => 0 } as unknown as RiskScoringService;

        const processor = new EventProcessor(
            fakePrisma,
            fakeRedis,
            fakeGateway,
            fakeDashboard,
            fakeRisk,
        );

        await processor.handleEvent(
            createJob({
                eventId: 'evt-race',
                serverId: 'srv-1',
                eventType: 'player_status_sync',
                playerSerial: 'SER-1',
                playerName: 'Driver',
                data: {},
            }),
        );
    });

    it('rethrows P2002 unique violation when eventId is absent or target is another column', async () => {
        const fakePrisma = {
            $transaction: async () => {
                throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
                    code: 'P2002',
                    clientVersion: '5.22.0',
                    meta: { target: ['serial'] },
                });
            },
        } as unknown as PrismaService;
        const fakeRedis = { del: async () => undefined } as unknown as RedisService;
        const fakeGateway = { broadcastEvent: () => undefined } as unknown as AnalyticsGateway;
        const fakeDashboard = {
            getOnlinePlayersCount: async () => 0,
        } as unknown as DashboardAnalyticsService;
        const fakeRisk = { evaluateForEvent: async () => 0 } as unknown as RiskScoringService;

        const processor = new EventProcessor(
            fakePrisma,
            fakeRedis,
            fakeGateway,
            fakeDashboard,
            fakeRisk,
        );

        await assert.rejects(() =>
            processor.handleEvent(
                createJob({
                    eventId: 'evt-2',
                    eventType: 'player_join',
                    playerSerial: 'SER-1',
                    playerName: 'Driver',
                    data: {},
                }),
            ),
        );
    });

    it('does not overwrite newer player state when processing an out-of-order event', async () => {
        const newerLastSeen = new Date(Date.now() - 10_000);
        const olderEventTime = newerLastSeen.getTime() - 120_000;
        let capturedUpdate: Record<string, unknown> | undefined;
        let capturedEventId: string | null | undefined;

        const tx = {
            event: {
                findUnique: async () => null,
                create: async (args: { data: { eventId: string | null } }) => {
                    capturedEventId = args.data.eventId;
                    return { id: BigInt(10), eventType: 'player_quit' };
                },
            },
            player: {
                findUnique: async () => ({
                    id: 7,
                    riskScore: 0.1,
                    dirtyMoney: 500,
                    lastSeen: newerLastSeen,
                }),
                upsert: async (args: { update: Record<string, unknown> }) => {
                    capturedUpdate = args.update;
                    return { id: 7, riskScore: 0.1 };
                },
            },
            playerSession: {
                findFirst: async () => null,
            },
        };

        const fakePrisma = {
            $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
        } as unknown as PrismaService;
        const fakeRedis = { del: async () => undefined } as unknown as RedisService;
        const fakeGateway = { broadcastEvent: () => undefined } as unknown as AnalyticsGateway;
        const fakeDashboard = {
            getOnlinePlayersCount: async () => 5,
        } as unknown as DashboardAnalyticsService;
        const fakeRisk = { evaluateForEvent: async () => 0.1 } as unknown as RiskScoringService;

        const processor = new EventProcessor(
            fakePrisma,
            fakeRedis,
            fakeGateway,
            fakeDashboard,
            fakeRisk,
        );

        await processor.handleEvent(
            createJob({
                eventId: 'late-quit-1',
                eventType: 'player_quit',
                playerSerial: 'SER-7',
                playerName: 'OldName',
                timestamp: olderEventTime,
                data: { money: 0 },
            }),
        );

        assert.equal(capturedEventId, 'default:late-quit-1');
        assert.deepEqual(capturedUpdate, {});
    });

    it('does not close a newer open session or broadcast player:offline on a delayed player_quit', async () => {
        const newerLoginAt = new Date(Date.now() - 5_000);
        const delayedQuitTime = new Date(newerLoginAt.getTime() - 60_000);
        const openSession = {
            id: 42,
            playerId: 7,
            loginAt: newerLoginAt,
            logoutAt: null,
        };
        let sessionUpdated = false;
        let playerPlaytimeUpdated = false;
        let capturedWhere:
            | { playerId: number; logoutAt: null; loginAt?: { lte: Date } }
            | undefined;
        const broadcasts: Array<{ eventType: string; data: unknown }> = [];

        const tx = {
            event: {
                findUnique: async () => null,
                create: async () => ({ id: BigInt(20), eventType: 'player_quit' }),
            },
            player: {
                findUnique: async () => ({
                    id: 7,
                    riskScore: 0.1,
                    dirtyMoney: 0,
                    lastSeen: newerLoginAt,
                }),
                upsert: async () => ({ id: 7, riskScore: 0.1 }),
                update: async () => {
                    playerPlaytimeUpdated = true;
                    return {};
                },
            },
            playerSession: {
                findFirst: async (args: {
                    where: { playerId: number; logoutAt: null; loginAt?: { lte: Date } };
                }) => {
                    capturedWhere = args.where;
                    const cutoff = args.where.loginAt?.lte;
                    if (cutoff && openSession.loginAt.getTime() > cutoff.getTime()) {
                        return null;
                    }
                    return openSession;
                },
                update: async () => {
                    sessionUpdated = true;
                    return {};
                },
            },
        };

        const fakePrisma = {
            $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
        } as unknown as PrismaService;
        const fakeRedis = { del: async () => undefined } as unknown as RedisService;
        const fakeGateway = {
            broadcastEvent: (eventType: string, data: unknown) => {
                broadcasts.push({ eventType, data });
            },
        } as unknown as AnalyticsGateway;
        const fakeDashboard = {
            getOnlinePlayersCount: async () => 1,
        } as unknown as DashboardAnalyticsService;
        const fakeRisk = { evaluateForEvent: async () => 0.1 } as unknown as RiskScoringService;

        const processor = new EventProcessor(
            fakePrisma,
            fakeRedis,
            fakeGateway,
            fakeDashboard,
            fakeRisk,
        );

        await processor.handleEvent(
            createJob({
                eventId: 'delayed-quit-1',
                eventType: 'player_quit',
                playerSerial: 'SER-7',
                playerName: 'Driver',
                timestamp: delayedQuitTime.getTime(),
                data: {},
            }),
        );

        assert.equal(capturedWhere?.playerId, 7);
        assert.equal(capturedWhere?.logoutAt, null);
        assert.equal(capturedWhere?.loginAt?.lte.getTime(), delayedQuitTime.getTime());
        assert.equal(sessionUpdated, false);
        assert.equal(playerPlaytimeUpdated, false);
        assert.equal(
            broadcasts.some((b) => b.eventType === 'player:offline'),
            false,
        );
    });

    it('isolates post-commit Redis and WebSocket failures without failing the job', async () => {
        let txCommitted = false;

        const tx = {
            event: {
                findUnique: async () => null,
                create: async () => {
                    txCommitted = true;
                    return { id: BigInt(11), eventType: 'player_join' };
                },
            },
            player: {
                findUnique: async () => null,
                upsert: async () => ({ id: 8, riskScore: 0 }),
            },
            playerSession: {
                updateMany: async () => ({ count: 0 }),
                create: async () => ({ id: 1 }),
            },
        };

        const fakePrisma = {
            $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
        } as unknown as PrismaService;
        const fakeRedis = {
            del: async () => {
                throw new Error('Redis connection lost');
            },
        } as unknown as RedisService;
        const fakeGateway = {
            broadcastEvent: () => {
                throw new Error('Socket server unavailable');
            },
        } as unknown as AnalyticsGateway;
        const fakeDashboard = {
            getOnlinePlayersCount: async () => {
                throw new Error('Redis read failed');
            },
        } as unknown as DashboardAnalyticsService;
        const fakeRisk = { evaluateForEvent: async () => 0 } as unknown as RiskScoringService;

        const processor = new EventProcessor(
            fakePrisma,
            fakeRedis,
            fakeGateway,
            fakeDashboard,
            fakeRisk,
        );

        await processor.handleEvent(
            createJob({
                eventType: 'player_join',
                playerSerial: 'SER-8',
                playerName: 'Mechanic',
                timestamp: Date.now(),
                data: {},
            }),
        );

        assert.equal(txCommitted, true);
    });

    it('resolves social relationship target by targetSerial and ignores self-relationships', async () => {
        const relationshipsUpserted: Array<{ playerAId: number; playerBId: number; type: string }> =
            [];

        const tx = {
            event: {
                create: async () => ({ id: BigInt(12), eventType: 'player_trade' }),
            },
            player: {
                findUnique: async (args: { where: { serial?: string; id?: number } }) => {
                    if (args.where.serial === 'SER-A') {
                        return {
                            id: 10,
                            riskScore: 0,
                            dirtyMoney: 0,
                            lastSeen: new Date(),
                        };
                    }
                    if (args.where.serial === 'SER-B') {
                        return { id: 20 };
                    }
                    return null;
                },
                upsert: async () => ({ id: 10, riskScore: 0 }),
            },
            playerRelationship: {
                upsert: async (args: {
                    create: { playerAId: number; playerBId: number; type: string };
                }) => {
                    relationshipsUpserted.push({
                        playerAId: args.create.playerAId,
                        playerBId: args.create.playerBId,
                        type: args.create.type,
                    });
                    return {};
                },
            },
            transaction: {
                create: async () => ({ id: BigInt(1) }),
            },
        };

        const fakePrisma = {
            $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
        } as unknown as PrismaService;
        const fakeRedis = { del: async () => undefined } as unknown as RedisService;
        const fakeGateway = { broadcastEvent: () => undefined } as unknown as AnalyticsGateway;
        const fakeDashboard = {
            getOnlinePlayersCount: async () => 2,
        } as unknown as DashboardAnalyticsService;
        const fakeRisk = { evaluateForEvent: async () => 0 } as unknown as RiskScoringService;

        const processor = new EventProcessor(
            fakePrisma,
            fakeRedis,
            fakeGateway,
            fakeDashboard,
            fakeRisk,
        );

        await processor.handleEvent(
            createJob({
                eventType: 'player_trade',
                playerSerial: 'SER-A',
                playerName: 'Alice',
                data: { targetSerial: 'SER-B', amount: 5000 },
            }),
        );

        await processor.handleEvent(
            createJob({
                eventType: 'player_chat',
                playerSerial: 'SER-A',
                playerName: 'Alice',
                data: { targetSerial: 'SER-A' },
            }),
        );

        assert.deepEqual(relationshipsUpserted, [
            { playerAId: 10, playerBId: 20, type: 'TRADE_PARTNER' },
        ]);
    });
});
