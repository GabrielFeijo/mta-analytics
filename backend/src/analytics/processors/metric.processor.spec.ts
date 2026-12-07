import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../database/prisma.service';
import { AnalyticsGateway } from '../analytics.gateway';
import { DashboardAnalyticsService } from '../services/dashboard-analytics.service';
import { EconomyMetricsService } from '../services/economy-metrics.service';
import { MetricProcessor } from './metric.processor';

describe('MetricProcessor', () => {
    it('marks stale players offline before querying and closing orphan sessions with clamped duration', async () => {
        const callOrder: string[] = [];
        const sessionUpdates: Array<{
            id: number;
            logoutAt: Date;
            duration: number;
        }> = [];

        const baseLogin = new Date('2026-12-01T10:00:00.000Z');
        const normalLastSeen = new Date(baseLogin.getTime() + 45 * 60_000);
        const earlierLastSeen = new Date(baseLogin.getTime() - 10 * 60_000);
        const marathonLastSeen = new Date(baseLogin.getTime() + 3 * 24 * 60 * 60_000);

        const fakePrisma = {
            $executeRaw: async () => {
                callOrder.push('pruneEvents');
                return 0;
            },
            session: {
                deleteMany: async () => {
                    callOrder.push('deleteSessions');
                    return { count: 2 };
                },
            },
            player: {
                updateMany: async () => {
                    callOrder.push('markOffline');
                    return { count: 3 };
                },
            },
            playerSession: {
                findMany: async () => {
                    callOrder.push('findOrphans');
                    return [
                        { id: 1, loginAt: baseLogin, player: { lastSeen: normalLastSeen } },
                        { id: 2, loginAt: baseLogin, player: { lastSeen: earlierLastSeen } },
                        { id: 3, loginAt: baseLogin, player: { lastSeen: marathonLastSeen } },
                    ];
                },
            },
            $transaction: async (
                fn: (tx: {
                    playerSession: {
                        update: (args: {
                            where: { id: number };
                            data: { logoutAt: Date; duration: number };
                        }) => Promise<unknown>;
                    };
                }) => Promise<unknown>,
            ) => {
                callOrder.push('closeOrphansTx');
                return fn({
                    playerSession: {
                        update: async (args) => {
                            sessionUpdates.push({
                                id: args.where.id,
                                logoutAt: args.data.logoutAt,
                                duration: args.data.duration,
                            });
                            return {};
                        },
                    },
                });
            },
        } as unknown as PrismaService;

        const fakeConfig = { get: () => '14' } as unknown as ConfigService;
        const fakeEconomy = {} as unknown as EconomyMetricsService;
        const fakeDashboard = {} as unknown as DashboardAnalyticsService;
        const fakeGateway = {} as unknown as AnalyticsGateway;

        const processor = new MetricProcessor(
            fakePrisma,
            fakeConfig,
            fakeEconomy,
            fakeDashboard,
            fakeGateway,
        );

        await processor.handlePruneOldData();

        const markOfflineIdx = callOrder.indexOf('markOffline');
        const findOrphansIdx = callOrder.indexOf('findOrphans');
        const closeTxIdx = callOrder.indexOf('closeOrphansTx');

        assert.ok(markOfflineIdx >= 0);
        assert.ok(findOrphansIdx > markOfflineIdx);
        assert.ok(closeTxIdx > findOrphansIdx);

        assert.deepEqual(
            sessionUpdates.map((u) => ({ id: u.id, duration: u.duration })),
            [
                { id: 1, duration: 45 },
                { id: 2, duration: 1 },
                { id: 3, duration: 1440 },
            ],
        );
        assert.equal(sessionUpdates[0].logoutAt.getTime(), normalLastSeen.getTime());
        assert.equal(sessionUpdates[1].logoutAt.getTime(), baseLogin.getTime());
        assert.equal(sessionUpdates[2].logoutAt.getTime(), marathonLastSeen.getTime());
    });

    it('skips transaction when no orphan sessions exist', async () => {
        let txCalled = false;

        const fakePrisma = {
            $executeRaw: async () => 0,
            session: { deleteMany: async () => ({ count: 0 }) },
            player: { updateMany: async () => ({ count: 0 }) },
            playerSession: { findMany: async () => [] },
            $transaction: async () => {
                txCalled = true;
            },
        } as unknown as PrismaService;

        const processor = new MetricProcessor(
            fakePrisma,
            { get: () => '14' } as unknown as ConfigService,
            {} as unknown as EconomyMetricsService,
            {} as unknown as DashboardAnalyticsService,
            {} as unknown as AnalyticsGateway,
        );

        await processor.handlePruneOldData();
        assert.equal(txCalled, false);
    });
});
