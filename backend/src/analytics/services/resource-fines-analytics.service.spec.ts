import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { PrismaService } from '../../database/prisma.service';
import { ResourceFinesAnalyticsService } from './resource-fines-analytics.service';

describe('ResourceFinesAnalyticsService', () => {
    it('executes a single unified query and maps summary and item rows into resource stats', async () => {
        let queryCount = 0;
        const ts1 = new Date('2026-12-06T12:00:00.000Z');
        const ts2 = new Date('2026-12-06T11:30:00.000Z');
        const ts3 = new Date('2026-12-06T11:00:00.000Z');
        const ts4 = new Date('2026-12-06T10:30:00.000Z');

        const fakePrisma = {
            $queryRaw: async () => {
                queryCount += 1;
                return [
                    {
                        rowKind: 'summary',
                        category: 'vehicle',
                        type: 'SPEND',
                        total: 150_000,
                        count: BigInt(2),
                        id: null,
                        amount: null,
                        source: null,
                        metadata: null,
                        timestamp: null,
                        playerName: null,
                    },
                    {
                        rowKind: 'summary',
                        category: 'shop',
                        type: 'SPEND',
                        total: 4_500,
                        count: 3,
                        id: null,
                        amount: null,
                        source: null,
                        metadata: null,
                        timestamp: null,
                        playerName: null,
                    },
                    {
                        rowKind: 'summary',
                        category: 'race',
                        type: 'EARN',
                        total: 80_000,
                        count: 4,
                        id: null,
                        amount: null,
                        source: null,
                        metadata: null,
                        timestamp: null,
                        playerName: null,
                    },
                    {
                        rowKind: 'summary',
                        category: 'race',
                        type: 'SPEND',
                        total: 20_000,
                        count: 2,
                        id: null,
                        amount: null,
                        source: null,
                        metadata: null,
                        timestamp: null,
                        playerName: null,
                    },
                    {
                        rowKind: 'item',
                        category: 'race',
                        type: 'EARN',
                        total: null,
                        count: null,
                        id: BigInt(101),
                        amount: 50_000,
                        source: 'mta_racing',
                        metadata: { type: 'race_dirty_earn', description: 'Night Sprint' },
                        timestamp: ts1,
                        playerName: 'DriftKing',
                    },
                    {
                        rowKind: 'item',
                        category: 'race',
                        type: 'SPEND',
                        total: null,
                        count: null,
                        id: BigInt(102),
                        amount: 10_000,
                        source: 'mta_racing',
                        metadata: { type: 'race_clean_spend' },
                        timestamp: ts2,
                        playerName: null,
                    },
                    {
                        rowKind: 'item',
                        category: 'vehicle',
                        type: 'SPEND',
                        total: null,
                        count: null,
                        id: BigInt(103),
                        amount: 120_000,
                        source: 'carshop',
                        metadata: { vehicleName: 'Elegy RH8' },
                        timestamp: ts3,
                        playerName: 'Tuner',
                    },
                    {
                        rowKind: 'item',
                        category: 'shop',
                        type: 'SPEND',
                        total: null,
                        count: null,
                        id: BigInt(104),
                        amount: 1_500,
                        source: 'shop_purchase',
                        metadata: { description: 'Repair Kit' },
                        timestamp: ts4,
                        playerName: 'Mech',
                    },
                ];
            },
        } as unknown as PrismaService;

        const service = new ResourceFinesAnalyticsService(fakePrisma);
        const result = await service.getResourceStats(24);

        assert.equal(queryCount, 1);
        assert.deepEqual(result.stats, {
            totalRevenue: 254_500,
            vehicleRevenue: 150_000,
            shopRevenue: 4_500,
            raceVolume: 100_000,
            raceEarn: 80_000,
            raceSpend: 20_000,
            totalTransactions: 11,
            vehicleCount: 2,
            shopCount: 3,
            raceCount: 6,
        });

        assert.deepEqual(result.raceActivity, [
            {
                id: '101',
                player: 'DriftKing',
                type: 'EARN',
                amount: 50_000,
                currency: 'dirty',
                description: 'Night Sprint',
                timestamp: ts1,
            },
            {
                id: '102',
                player: 'Desconhecido',
                type: 'SPEND',
                amount: 10_000,
                currency: 'clean',
                description: 'Bateria Clandestina (mta_racing)',
                timestamp: ts2,
            },
        ]);

        assert.deepEqual(result.vehicleSales, [
            {
                id: '103',
                player: 'Tuner',
                amount: 120_000,
                source: 'carshop',
                vehicleName: 'Elegy RH8',
                timestamp: ts3,
            },
        ]);

        assert.deepEqual(result.shopSales, [
            {
                id: '104',
                player: 'Mech',
                amount: 1_500,
                source: 'shop_purchase',
                itemName: 'Repair Kit',
                timestamp: ts4,
            },
        ]);
    });
});
