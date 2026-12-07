import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { JwtService } from '@nestjs/jwt';
import { Role } from '@prisma/client';
import { Namespace, Socket } from 'socket.io';
import { AuthService, TOKEN_REVOCATION_CHANNEL, hashToken } from '../auth/auth.service';
import { RedisService } from '../database/redis.service';
import { AnalyticsGateway } from './analytics.gateway';
import { AnalyticsService } from './analytics.service';

interface MockSocketRecord {
    socket: Socket;
    disconnected: boolean;
    joinedRooms: Set<string>;
    emitted: Array<{ event: string; payload: unknown }>;
}

function createMockSocket(id: string, token: string, exp?: number): MockSocketRecord {
    const joinedRooms = new Set<string>();
    const emitted: Array<{ event: string; payload: unknown }> = [];
    const record: MockSocketRecord = {
        socket: null as unknown as Socket,
        disconnected: false,
        joinedRooms,
        emitted,
    };

    record.socket = {
        id,
        handshake: {
            auth: { token },
            headers: {},
        },
        data: {
            auth: {
                userId: 1,
                username: 'Admin',
                role: Role.ADMIN,
                token,
                tokenHash: hashToken(token),
                exp,
            },
        },
        disconnect: () => {
            record.disconnected = true;
        },
        join: (room: string) => {
            joinedRooms.add(room);
        },
        leave: (room: string) => {
            joinedRooms.delete(room);
        },
        emit: (event: string, payload: unknown) => {
            emitted.push({ event, payload });
            return true;
        },
    } as unknown as Socket;

    return record;
}

describe('AnalyticsGateway', () => {
    it('disconnects active sockets on local and Redis pub/sub token revocation and cleans up on destroy', async () => {
        const handlers: {
            local?: (tokenHash: string) => void;
            redis?: (message: string) => void;
        } = {};
        let redisUnsubscribed = false;
        let localUnsubscribed = false;

        const fakeAnalytics = {
            getInitialDashboardData: async () => ({ ok: true }),
            getHeatmapData: async () => [],
            getOnlinePlayers: async () => [],
        } as unknown as AnalyticsService;

        const fakeJwt = {
            verifyAsync: async () => ({ sub: 1, username: 'Admin', role: Role.ADMIN }),
        } as unknown as JwtService;

        const fakeAuth = {
            onTokenRevoked: (listener: (tokenHash: string) => void) => {
                handlers.local = listener;
                return () => {
                    localUnsubscribed = true;
                };
            },
            resolveActiveSession: async () => ({
                userId: 1,
                username: 'Admin',
                role: Role.ADMIN,
                expiresAt: Date.now() + 60_000,
            }),
            isTokenRevoked: async () => false,
        } as unknown as AuthService;

        const fakeRedis = {
            subscribe: async (channel: string, handler: (message: string) => void) => {
                assert.equal(channel, TOKEN_REVOCATION_CHANNEL);
                handlers.redis = handler;
                return async () => {
                    redisUnsubscribed = true;
                };
            },
        } as unknown as RedisService;

        const gateway = new AnalyticsGateway(fakeAnalytics, fakeJwt, fakeAuth, fakeRedis);
        const fakeNamespace = { use: () => undefined } as unknown as Namespace;
        gateway.server = fakeNamespace;

        gateway.afterInit(fakeNamespace);
        await new Promise((resolve) => setTimeout(resolve, 0));

        const socketA = createMockSocket('sock-a', 'token-a', Math.floor(Date.now() / 1000) + 300);
        const socketB = createMockSocket('sock-b', 'token-b', Math.floor(Date.now() / 1000) + 300);
        const socketC = createMockSocket('sock-c', 'token-c', Math.floor(Date.now() / 1000) + 300);

        await gateway.handleConnection(socketA.socket);
        await gateway.handleConnection(socketB.socket);
        await gateway.handleConnection(socketC.socket);

        assert.ok(handlers.local);
        handlers.local(hashToken('token-a'));
        assert.equal(socketA.disconnected, true);
        assert.equal(socketB.disconnected, false);
        assert.equal(socketC.disconnected, false);

        assert.ok(handlers.redis);
        handlers.redis(hashToken('token-b'));
        assert.equal(socketB.disconnected, true);
        assert.equal(socketC.disconnected, false);

        gateway.onModuleDestroy();
        await new Promise((resolve) => setTimeout(resolve, 0));
        assert.equal(localUnsubscribed, true);
        assert.equal(redisUnsubscribed, true);
    });

    it('sweeps and disconnects sockets with expired JWTs while keeping active ones', async () => {
        const fakeAnalytics = {
            getInitialDashboardData: async () => ({ ok: true }),
        } as unknown as AnalyticsService;
        const fakeJwt = {} as unknown as JwtService;
        const fakeAuth = {
            onTokenRevoked: () => () => undefined,
        } as unknown as AuthService;

        const gateway = new AnalyticsGateway(fakeAnalytics, fakeJwt, fakeAuth);
        const nowSec = Math.floor(Date.now() / 1000);
        const expiredSocket = createMockSocket('sock-exp', 'token-exp', nowSec - 5);
        const validSocket = createMockSocket('sock-ok', 'token-ok', nowSec + 300);

        await gateway.handleConnection(expiredSocket.socket);
        await gateway.handleConnection(validSocket.socket);

        gateway.sweepExpiredSessions(nowSec * 1000);

        assert.equal(expiredSocket.disconnected, true);
        assert.equal(validSocket.disconnected, false);
    });

    it('supports room subscribe, unsubscribe, and broadcastToRoom', async () => {
        const roomEmissions: Array<{ room: string; event: string; payload: unknown }> = [];

        const fakeAnalytics = {
            getInitialDashboardData: async () => ({ ok: true }),
            getHeatmapData: async () => [{ x: 1, y: 2, intensity: 0.5, count: 3 }],
            getOnlinePlayers: async () => [{ id: 1, serial: 'S1' }],
        } as unknown as AnalyticsService;

        const fakeAuth = {
            onTokenRevoked: () => () => undefined,
            isTokenRevoked: async () => false,
        } as unknown as AuthService;

        const gateway = new AnalyticsGateway(fakeAnalytics, {} as JwtService, fakeAuth);
        gateway.server = {
            to: (room: string) => ({
                emit: (event: string, payload: unknown) => {
                    roomEmissions.push({ room, event, payload });
                },
            }),
            emit: () => undefined,
        } as unknown as Namespace;

        const client = createMockSocket('sock-room', 'tok-room', Math.floor(Date.now() / 1000) + 300);

        await gateway.handleSubscribeHeatmap(client.socket, {});
        assert.equal(client.joinedRooms.has('heatmap-updates'), true);
        assert.equal(client.emitted[0].event, 'heatmap:data');

        gateway.handleUnsubscribeHeatmap(client.socket);
        assert.equal(client.joinedRooms.has('heatmap-updates'), false);

        await gateway.handleSubscribePlayers(client.socket);
        assert.equal(client.joinedRooms.has('player-updates'), true);
        assert.equal(client.emitted[1].event, 'players:list');

        gateway.handleUnsubscribePlayers(client.socket);
        assert.equal(client.joinedRooms.has('player-updates'), false);

        gateway.broadcastToRoom('heatmap-updates', 'heatmap:refresh', { points: 5 });
        assert.equal(roomEmissions.length, 1);
        assert.equal(roomEmissions[0].room, 'heatmap-updates');
        assert.equal(roomEmissions[0].event, 'heatmap:refresh');
        assert.equal((roomEmissions[0].payload as Record<string, unknown>).points, 5);
        assert.equal(typeof (roomEmissions[0].payload as Record<string, unknown>).timestamp, 'number');
    });
});
