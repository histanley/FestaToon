import { Redis } from 'ioredis';
import { WallEventSchema, type WallEvent } from '@festatoon/shared';

export type EventStreamListener = (event: WallEvent) => void;

/**
 * Barramento de eventos em tempo real escopado por evento para distribuição via SSE.
 */
export interface EventStreamBus {
  publish(event: WallEvent): Promise<void>;
  subscribe(eventId: string, listener: EventStreamListener): Promise<() => Promise<void>>;
  close(): Promise<void>;
}

/**
 * Implementação em memória para desenvolvimento local e testes determinísticos.
 */
export class InMemoryEventStreamBus implements EventStreamBus {
  private readonly listeners = new Map<string, Set<EventStreamListener>>();

  async publish(event: WallEvent): Promise<void> {
    const validated = WallEventSchema.parse(event);
    const eventListeners = this.listeners.get(validated.eventId);
    if (!eventListeners) {
      return;
    }

    for (const listener of Array.from(eventListeners)) {
      listener(validated);
    }
  }

  async subscribe(eventId: string, listener: EventStreamListener): Promise<() => Promise<void>> {
    let eventListeners = this.listeners.get(eventId);
    if (!eventListeners) {
      eventListeners = new Set();
      this.listeners.set(eventId, eventListeners);
    }
    eventListeners.add(listener);

    return async () => {
      const current = this.listeners.get(eventId);
      if (!current) {
        return;
      }
      current.delete(listener);
      if (current.size === 0) {
        this.listeners.delete(eventId);
      }
    };
  }

  async close(): Promise<void> {
    this.listeners.clear();
  }
}

/**
 * Barramento Redis Pub/Sub para distribuir eventos SSE entre múltiplas instâncias.
 */
export class RedisEventStreamBus implements EventStreamBus {
  private readonly publisher: Redis;
  private readonly subscriber: Redis;
  private readonly listeners = new Map<string, Set<EventStreamListener>>();
  private initialized = false;

  constructor(redisUrl: string) {
    this.publisher = new Redis(redisUrl, { maxRetriesPerRequest: null });
    this.subscriber = new Redis(redisUrl, { maxRetriesPerRequest: null });
  }

  async publish(event: WallEvent): Promise<void> {
    const validated = WallEventSchema.parse(event);
    await this.publisher.publish(channelForEvent(validated.eventId), JSON.stringify(validated));
  }

  async subscribe(eventId: string, listener: EventStreamListener): Promise<() => Promise<void>> {
    this.ensureListenerBound();

    const channel = channelForEvent(eventId);
    let channelListeners = this.listeners.get(channel);
    if (!channelListeners) {
      channelListeners = new Set();
      this.listeners.set(channel, channelListeners);
      await this.subscriber.subscribe(channel);
    }
    channelListeners.add(listener);

    return async () => {
      const current = this.listeners.get(channel);
      if (!current) {
        return;
      }
      current.delete(listener);
      if (current.size === 0) {
        this.listeners.delete(channel);
        await this.subscriber.unsubscribe(channel);
      }
    };
  }

  async close(): Promise<void> {
    this.listeners.clear();
    await Promise.all([this.subscriber.quit(), this.publisher.quit()]);
  }

  private ensureListenerBound(): void {
    if (this.initialized) {
      return;
    }
    this.initialized = true;
    this.subscriber.on('message', (channel, rawPayload) => {
      const channelListeners = this.listeners.get(channel);
      if (!channelListeners || channelListeners.size === 0) {
        return;
      }
      try {
        const parsed = WallEventSchema.parse(JSON.parse(rawPayload));
        for (const listener of Array.from(channelListeners)) {
          listener(parsed);
        }
      } catch {
        // Ignora mensagens malformadas no canal Pub/Sub
      }
    });
  }
}

function channelForEvent(eventId: string): string {
  return `festatoon:events:${eventId}`;
}
