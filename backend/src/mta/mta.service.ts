import { Injectable } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bull';
import { JobOptions, Queue } from 'bull';
import { RedisService } from '../database/redis.service';
import { PlayerEventPayload } from './dto/player-event.dto';
import { HeartbeatDto } from './dto/heartbeat.dto';

const EVENT_JOB_OPTIONS: JobOptions = {
    attempts: 3,
    backoff: {
        type: 'exponential',
        delay: 2000,
    },
    removeOnComplete: 500,
    removeOnFail: 200,
};

@Injectable()
export class MtaService {
    constructor(
        private readonly redis: RedisService,
        @InjectQueue('events') private readonly eventsQueue: Queue,
    ) {}

    async processEvent(event: PlayerEventPayload, serverId?: string): Promise<void> {
        const resolvedServerId = serverId ?? event.serverId;
        const enriched: PlayerEventPayload = {
            ...event,
            serverId: resolvedServerId,
        };

        await this.eventsQueue.add(
            'process-event',
            enriched,
            this.buildEventJobOptions(event, resolvedServerId),
        );
    }

    async processBatchEvents(events: PlayerEventPayload[], serverId?: string): Promise<void> {
        if (events.length === 0) {
            return;
        }

        const jobs = events.map((event) => {
            const resolvedServerId = serverId ?? event.serverId;
            return {
                name: 'process-event',
                data: {
                    ...event,
                    serverId: resolvedServerId,
                },
                opts: this.buildEventJobOptions(event, resolvedServerId),
            };
        });

        await this.eventsQueue.addBulk(jobs);
    }

    private buildEventJobOptions(event: PlayerEventPayload, serverId?: string): JobOptions {
        return {
            ...EVENT_JOB_OPTIONS,
            jobId: event.eventId
                ? `event:${serverId || 'default'}:${event.eventId}`
                : undefined,
        };
    }

    async updateServerStatus(data: HeartbeatDto, serverId?: string): Promise<void> {
        const statusPayload = JSON.stringify({
            ...data,
            serverId: serverId || 'default',
            updatedAt: Date.now(),
        });

        const pipeline = this.redis.pipeline();
        pipeline.setex('server:status', 90, statusPayload);
        if (serverId) {
            pipeline.setex(`server:status:${serverId}`, 90, statusPayload);
        }
        await pipeline.exec();
    }
}
