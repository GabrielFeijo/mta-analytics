import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { PlayersService } from './players.service';

describe('PlayersService', () => {
    it('redacts session IP addresses for VIEWER role and exposes them for MODERATOR and ADMIN', async () => {
        const capturedIpSelects: Array<{ role: Role; ipSelected: boolean }> = [];

        const fakePrisma = {
            player: {
                findUnique: async (args: {
                    where: { id: number };
                    include: { sessions: { select: { ip: boolean } } };
                }) => ({
                    id: args.where.id,
                    serial: 'SER-1',
                    lastUsername: 'Racer',
                    sessions: [
                        {
                            id: 1,
                            playerId: args.where.id,
                            loginAt: new Date(),
                            logoutAt: null,
                            duration: null,
                            ...(args.include.sessions.select.ip ? { ip: '192.168.1.50' } : {}),
                        },
                    ],
                }),
            },
        } as unknown as PrismaService;

        const service = new PlayersService(fakePrisma);

        for (const role of [Role.VIEWER, Role.MODERATOR, Role.ADMIN]) {
            const player = await service.getPlayer(15, role);
            const session = player.sessions[0] as { ip?: string };
            const hasIp = 'ip' in session;
            capturedIpSelects.push({ role, ipSelected: hasIp });
        }

        assert.deepEqual(capturedIpSelects, [
            { role: Role.VIEWER, ipSelected: false },
            { role: Role.MODERATOR, ipSelected: true },
            { role: Role.ADMIN, ipSelected: true },
        ]);
    });

    it('throws NotFoundException when requested player does not exist', async () => {
        const fakePrisma = {
            player: {
                findUnique: async () => null,
            },
        } as unknown as PrismaService;

        const service = new PlayersService(fakePrisma);
        await assert.rejects(() => service.getPlayer(999, Role.ADMIN), NotFoundException);
    });
});
