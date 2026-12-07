import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { PrismaService } from '../../database/prisma.service';
import { EconomyMetricsService } from './economy-metrics.service';

describe('EconomyMetricsService', () => {
    it('computes totalMoney for non-banned players and avgPlayerWealth using active non-banned wealth', async () => {
        const aggregateWhereClauses: Array<Record<string, unknown>> = [];
        let createdMetricData: Record<string, unknown> | undefined;

        const fakePrisma = {
            player: {
                aggregate: async (args: { where?: Record<string, unknown> }) => {
                    aggregateWhereClauses.push(args.where ?? {});
                    if (args.where && 'lastSeen' in args.where) {
                        return {
                            _sum: { money: 20_000, bank: 40_000 },
                            _count: { _all: 3 },
                        };
                    }
                    return {
                        _sum: { money: 100_000, bank: 500_000, dirtyMoney: 25_000 },
                        _count: { _all: 10 },
                    };
                },
            },
            economicMetric: {
                findFirst: async () => ({
                    totalMoney: 500_000,
                    timestamp: new Date('2026-12-05T00:00:00.000Z'),
                }),
                create: async (args: { data: Record<string, unknown> }) => {
                    createdMetricData = args.data;
                    return {
                        ...args.data,
                        id: 1,
                    };
                },
            },
        } as unknown as PrismaService;

        const service = new EconomyMetricsService(fakePrisma);
        const snapshot = await service.generateEconomicMetrics();

        assert.equal(aggregateWhereClauses.length, 2);
        assert.deepEqual(aggregateWhereClauses[0], { isBanned: false });
        assert.equal(aggregateWhereClauses[1].isBanned, false);
        assert.ok('lastSeen' in aggregateWhereClauses[1]);

        assert.equal(snapshot.moneyInCirc, 100_000);
        assert.equal(snapshot.totalMoney, 600_000);
        assert.equal(snapshot.dirtyMoney, 25_000);
        assert.equal(snapshot.avgPlayerWealth, 20_000);
        assert.equal(snapshot.inflationRate, 20);
        assert.equal(createdMetricData?.avgPlayerWealth, 20_000);
    });

    it('falls back to non-banned total average when no players were active in last 30 days', async () => {
        const fakePrisma = {
            player: {
                aggregate: async (args: { where?: Record<string, unknown> }) => {
                    if (args.where && 'lastSeen' in args.where) {
                        return {
                            _sum: { money: 0, bank: 0 },
                            _count: { _all: 0 },
                        };
                    }
                    return {
                        _sum: { money: 40_000, bank: 60_000, dirtyMoney: 5_000 },
                        _count: { _all: 4 },
                    };
                },
            },
            economicMetric: {
                findFirst: async () => null,
                create: async (args: { data: Record<string, unknown> }) => ({
                    ...args.data,
                    id: 2,
                }),
            },
        } as unknown as PrismaService;

        const service = new EconomyMetricsService(fakePrisma);
        const snapshot = await service.generateEconomicMetrics();

        assert.equal(snapshot.totalMoney, 100_000);
        assert.equal(snapshot.avgPlayerWealth, 25_000);
        assert.equal(snapshot.inflationRate, 0);
    });
});
