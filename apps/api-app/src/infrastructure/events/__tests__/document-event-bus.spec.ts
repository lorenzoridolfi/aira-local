import { describe, it, expect, vi } from 'vitest';
import { DocumentEventBus, type DocumentStatusEvent } from '../document-event-bus';

describe('DocumentEventBus', () => {
  it('should deliver event to registered listener', () => {
    const bus = new DocumentEventBus();
    const listener = vi.fn();

    bus.on('status', listener);
    const payload: DocumentStatusEvent = {
      documentId: 'doc-1',
      status: 'INDEXED',
      workspaceId: 'ws-1',
    };
    bus.emit('status', payload);

    expect(listener).toHaveBeenCalledWith(payload);
  });

  it('should stop delivering after off()', () => {
    const bus = new DocumentEventBus();
    const listener = vi.fn();

    bus.on('status', listener);
    bus.off('status', listener);
    bus.emit('status', { documentId: 'd', status: 'FAILED', workspaceId: 'w' });

    expect(listener).not.toHaveBeenCalled();
  });

  it('should support multiple listeners', () => {
    const bus = new DocumentEventBus();
    const l1 = vi.fn();
    const l2 = vi.fn();

    bus.on('status', l1);
    bus.on('status', l2);
    bus.emit('status', { documentId: 'd', status: 'PROCESSING', workspaceId: 'w' });

    expect(l1).toHaveBeenCalledTimes(1);
    expect(l2).toHaveBeenCalledTimes(1);
  });
});
