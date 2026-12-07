import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canvasToWorld,
  HOT_INTENSITY_THRESHOLD,
  resolveRegionLabel,
  worldToCanvas,
} from './san-andreas-map';

describe('san-andreas-map', () => {
  it('resolves San Andreas region labels from world coordinates', () => {
    assert.equal(resolveRegionLabel(1910, -1932), 'El Corona / Docas LS');
    assert.equal(resolveRegionLabel(1480, -1740), 'Los Santos (Centro / Leste)');
    assert.equal(resolveRegionLabel(965, -1572), 'Los Santos Oeste / Rodeo');
    assert.equal(resolveRegionLabel(-500, -1200), 'Flint / Whetstone');
    assert.equal(resolveRegionLabel(-2075, 730), 'San Fierro');
    assert.equal(resolveRegionLabel(-1200, 1800), 'Tierra Robada / Bayside');
    assert.equal(resolveRegionLabel(1200, 100), 'Red County / Palomino');
    assert.equal(resolveRegionLabel(2503, 1072), 'Las Venturas');
    assert.equal(resolveRegionLabel(-80, 1424), 'Bone County / Deserto');
    assert.equal(resolveRegionLabel(0, 0), 'Interior de San Andreas');
  });

  it('converts world coordinates to canvas pixels and back', () => {
    assert.deepEqual(worldToCanvas(0, 0, 600), { px: 300, py: 300 });
    assert.deepEqual(worldToCanvas(-3000, 3000, 600), { px: 0, py: 0 });
    assert.deepEqual(worldToCanvas(3000, -3000, 600), { px: 600, py: 600 });

    const center = canvasToWorld(0.5, 0.5);
    assert.deepEqual(center, { x: 0, y: 0, zone: 'Interior de San Andreas' });

    const elCorona = canvasToWorld((1910 + 3000) / 6000, (3000 - -1932) / 6000);
    assert.equal(elCorona.x, 1910);
    assert.equal(elCorona.y, -1932);
    assert.equal(elCorona.zone, 'El Corona / Docas LS');
    assert.equal(HOT_INTENSITY_THRESHOLD, 0.65);
  });
});
