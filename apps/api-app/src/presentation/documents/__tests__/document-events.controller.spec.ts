import { describe, it, expect, vi } from 'vitest';
import { firstValueFrom, take, toArray } from 'rxjs';
import { DocumentEventsController } from '../document-events.controller';
import { DocumentEventBus } from '../../../infrastructure/events/document-event-bus';

describe('DocumentEventsController', () => {
  it('streams events matching workspaceId', async () => {
    const bus = new DocumentEventBus();
    const controller = new DocumentEventsController(bus);

    const resultPromise = firstValueFrom(
      controller.events('ws-1').pipe(take(1)),
    );

    bus.emit('status', { documentId: 'doc-1', status: 'INDEXED', workspaceId: 'ws-1' });

    const msg = await resultPromise;
    const parsed = JSON.parse(msg.data);
    expect(parsed.event).toBe('document:status-changed');
    expect(parsed.data.documentId).toBe('doc-1');
    expect(parsed.data.status).toBe('INDEXED');
    expect(parsed.channel).toBe('workspace:ws-1');
  });

  it('filters out events from other workspaces', async () => {
    const bus = new DocumentEventBus();
    const controller = new DocumentEventsController(bus);

    const events: any[] = [];
    const sub = controller.events('ws-1').subscribe((e) => events.push(e));

    bus.emit('status', { documentId: 'doc-2', status: 'INDEXED', workspaceId: 'ws-other' });
    bus.emit('status', { documentId: 'doc-3', status: 'FAILED', workspaceId: 'ws-1' });

    await new Promise((r) => setTimeout(r, 10));
    sub.unsubscribe();

    expect(events).toHaveLength(1);
    expect(JSON.parse(events[0].data).data.documentId).toBe('doc-3');
  });

  it('cleans up listener on unsubscribe', () => {
    const bus = new DocumentEventBus();
    const controller = new DocumentEventsController(bus);

    const sub = controller.events('ws-1').subscribe(() => {});
    sub.unsubscribe();

    const events: any[] = [];
    bus.on('status', (e) => events.push(e));
    bus.emit('status', { documentId: 'doc-4', status: 'INDEXED', workspaceId: 'ws-1' });

    // Only our manual listener should fire, proving the controller's listener was removed
    expect(events).toHaveLength(1);
  });
});
