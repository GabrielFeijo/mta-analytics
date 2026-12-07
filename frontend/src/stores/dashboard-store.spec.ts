import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { useDashboardStore } from './dashboard-store';
import { DashboardStats, EconomicSnapshot, RecentEvent } from '@/types/telemetry';

function createStats(overrides: Partial<DashboardStats> = {}): DashboardStats {
  return {
    totalPlayers: 100,
    onlinePlayers: 20,
    riskAlerts: 1,
    recentEvents: [],
    economicSnapshot: {
      totalMoney: 1000000,
      moneyInCirc: 400000,
      avgPlayerWealth: 10000,
      inflationRate: 1.2,
    },
    trends: {
      playerGrowth: '+5%',
      onlineTrend: '+10%',
    },
    timestamp: Date.now(),
    ...overrides,
  };
}

describe('useDashboardStore', () => {
  beforeEach(() => {
    useDashboardStore.getState().reset();
  });

  it('sets stats and deduplicates/sorts/caps recentEvents at 50', () => {
    const older: RecentEvent = {
      id: 'ev-1',
      eventType: 'player_join',
      timestamp: '2026-06-15T10:00:00.000Z',
    };
    const newer: RecentEvent = {
      id: 'ev-2',
      eventType: 'player_transaction',
      timestamp: '2026-06-15T12:00:00.000Z',
    };

    useDashboardStore.getState().addEvent(older);

    const extraEvents: RecentEvent[] = Array.from({ length: 52 }, (_, idx) => ({
      id: `bulk-${idx}`,
      eventType: 'player_position',
      timestamp: new Date(Date.UTC(2026, 5, 15, 11, idx, 0)).toISOString(),
    }));

    useDashboardStore.getState().setStats(
      createStats({
        recentEvents: [older, newer, ...extraEvents],
      }),
    );

    const state = useDashboardStore.getState();
    assert.ok(state.stats);
    assert.equal(state.recentEvents.length, 50);
    assert.equal(state.recentEvents[0].id, 'ev-2');
    assert.equal(state.stats.recentEvents.length, 50);
  });

  it('updates and clamps online player counts and economic snapshot', () => {
    useDashboardStore.getState().adjustPlayerCount(5);
    assert.equal(useDashboardStore.getState().stats, null);

    useDashboardStore.getState().setStats(createStats({ onlinePlayers: 12 }));
    useDashboardStore.getState().adjustPlayerCount(3);
    assert.equal(useDashboardStore.getState().stats?.onlinePlayers, 15);

    useDashboardStore.getState().adjustPlayerCount(-40);
    assert.equal(useDashboardStore.getState().stats?.onlinePlayers, 0);

    useDashboardStore.getState().updatePlayerCount(28);
    assert.equal(useDashboardStore.getState().stats?.onlinePlayers, 28);

    useDashboardStore.getState().updatePlayerCount(-5);
    assert.equal(useDashboardStore.getState().stats?.onlinePlayers, 0);

    const nextEcon: EconomicSnapshot = {
      totalMoney: 2500000,
      moneyInCirc: 900000,
      avgPlayerWealth: 25000,
      inflationRate: 2.1,
    };
    useDashboardStore.getState().updateEconomicSnapshot(nextEcon);
    assert.deepEqual(useDashboardStore.getState().stats?.economicSnapshot, nextEcon);

    useDashboardStore.getState().reset();
    assert.equal(useDashboardStore.getState().stats, null);
    assert.deepEqual(useDashboardStore.getState().recentEvents, []);
  });
});
