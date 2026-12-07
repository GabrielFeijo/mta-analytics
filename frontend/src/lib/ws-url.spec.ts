import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveWebSocketBaseUrl } from './ws-url';

describe('resolveWebSocketBaseUrl', () => {
  it('returns trimmed envWsUrl without trailing slashes when provided', () => {
    assert.equal(
      resolveWebSocketBaseUrl('  https://ws.garagenight.rp///  ', true, 'https://app.example.com'),
      'https://ws.garagenight.rp',
    );
    assert.equal(
      resolveWebSocketBaseUrl('http://127.0.0.1:4000/', false, 'https://app.example.com'),
      'http://127.0.0.1:4000',
    );
  });

  it('returns trimmed origin without trailing slashes in production when envWsUrl is empty', () => {
    assert.equal(
      resolveWebSocketBaseUrl(undefined, false, 'https://panel.garagenight.rp/'),
      'https://panel.garagenight.rp',
    );
    assert.equal(
      resolveWebSocketBaseUrl('   ', false, '  https://panel.garagenight.rp/// '),
      'https://panel.garagenight.rp',
    );
  });

  it('falls back to localhost:3000 in development when envWsUrl is missing', () => {
    assert.equal(
      resolveWebSocketBaseUrl(undefined, true, 'http://localhost:5173'),
      'http://localhost:3000',
    );
    assert.equal(
      resolveWebSocketBaseUrl('', true, 'https://panel.garagenight.rp'),
      'http://localhost:3000',
    );
  });

  it('falls back to localhost:3000 in production when both envWsUrl and origin are missing', () => {
    assert.equal(resolveWebSocketBaseUrl(undefined, false, undefined), 'http://localhost:3000');
    assert.equal(resolveWebSocketBaseUrl('', false, '   '), 'http://localhost:3000');
  });
});
