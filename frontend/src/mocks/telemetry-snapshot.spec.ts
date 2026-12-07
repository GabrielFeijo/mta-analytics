import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getMockDashboardStats,
  getMockEconomyTimeSeries,
  getMockFinesStats,
  getMockHeatmapData,
  getMockPlayerActivity,
  getMockResourcesStats,
  MOCK_OPERATORS,
  MOCK_PLAYERS,
} from './telemetry-snapshot';

describe('telemetry-snapshot', () => {
  it('provides rich mock players with sessions and transactions', () => {
    assert.ok(MOCK_OPERATORS.length >= 3);
    assert.ok(MOCK_PLAYERS.length >= 5);

    for (const player of MOCK_PLAYERS) {
      assert.ok(Array.isArray(player.sessions) && player.sessions.length > 0);
      assert.ok(Array.isArray(player.transactions) && player.transactions.length > 0);
      for (const session of player.sessions) {
        assert.ok(typeof session.ip === 'string' && session.ip.length > 0);
      }
    }
  });

  it('scales heatmap points by event type and time window', () => {
    const shortWindow = getMockHeatmapData('player_position', 6);
    const dayWindow = getMockHeatmapData('player_position', 24);
    const weekWindow = getMockHeatmapData('player_position', 168);

    assert.ok(shortWindow.length > 0);
    assert.ok(weekWindow[0].count > dayWindow[0].count);
    assert.ok(dayWindow[0].count > shortWindow[0].count);

    for (const point of dayWindow) {
      assert.ok(point.intensity > 0 && point.intensity <= 1);
    }

    const fines = getMockHeatmapData('fine_issued', 24);
    assert.ok(fines.length > 0);
  });

  it('returns coherent dashboard, economy, activity, resources and fines snapshots', () => {
    const dashboard = getMockDashboardStats();
    assert.ok(dashboard.onlinePlayers > 0);
    assert.ok(dashboard.recentEvents.length > 0);
    assert.equal(dashboard.serverStatus?.online, true);

    const activity = getMockPlayerActivity();
    assert.ok(activity.length >= 3);

    assert.equal(getMockEconomyTimeSeries('totalMoney', '24h').length, 8);
    assert.equal(getMockEconomyTimeSeries('moneyInCirc', '7d').length, 14);
    assert.equal(getMockEconomyTimeSeries('inflationRate', '30d').length, 24);

    const resources = getMockResourcesStats(24);
    assert.equal(
      resources.stats.raceVolume,
      (resources.stats.raceEarn || 0) + (resources.stats.raceSpend || 0),
    );
    assert.equal(
      resources.stats.totalRevenue,
      resources.stats.vehicleRevenue + resources.stats.shopRevenue + resources.stats.raceVolume,
    );

    const fines = getMockFinesStats(24);
    assert.ok(fines.summary.totalFines > 0);
    assert.ok(fines.summary.totalAmount > 0);
    assert.ok(fines.topPlayers.length > 0);
  });
});
