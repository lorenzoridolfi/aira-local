import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PipelineDispatcherService } from '../pipeline-dispatcher.service';
import { DocumentEventBus } from '../../../infrastructure/events/document-event-bus';
import type { ProcessDocumentPipelineUseCase } from '../process-document-pipeline.usecase';

vi.mock('../../../config/env', () => ({
  env: { MAX_CONCURRENT_INDEXING: 2 },
}));

function createMockPipeline(impl?: () => Promise<void>) {
  return { execute: vi.fn(impl ?? (() => Promise.resolve())) } as unknown as ProcessDocumentPipelineUseCase;
}

const mockLogger = { error: vi.fn(), info: vi.fn(), warn: vi.fn() } as any;

const input = {
  tenantId: 't1',
  workspaceId: 'ws1',
  documentId: 'doc1',
  s3Bucket: 'bucket',
  s3Key: 'key.pdf',
};

describe('PipelineDispatcherService', () => {
  let eventBus: DocumentEventBus;
  let pipeline: ReturnType<typeof createMockPipeline>;
  let dispatcher: PipelineDispatcherService;

  beforeEach(() => {
    vi.clearAllMocks();
    eventBus = new DocumentEventBus();
    pipeline = createMockPipeline();
    dispatcher = new PipelineDispatcherService(pipeline, eventBus, mockLogger);
  });

  it('dispatch returns void immediately (fire-and-forget)', () => {
    const result = dispatcher.dispatch(input);
    expect(result).toBeUndefined();
  });

  it('emits PROCESSING then INDEXED on success', async () => {
    const events: any[] = [];
    eventBus.on('status', (e) => events.push(e));

    dispatcher.dispatch(input);
    await new Promise((r) => setTimeout(r, 10));

    expect(events).toHaveLength(2);
    expect(events[0]).toEqual({ documentId: 'doc1', status: 'PROCESSING', workspaceId: 'ws1' });
    expect(events[1]).toEqual({ documentId: 'doc1', status: 'INDEXED', workspaceId: 'ws1' });
  });

  it('emits PROCESSING then FAILED on error', async () => {
    pipeline = createMockPipeline(() => Promise.reject(new Error('boom')));
    dispatcher = new PipelineDispatcherService(pipeline, eventBus, mockLogger);

    const events: any[] = [];
    eventBus.on('status', (e) => events.push(e));

    dispatcher.dispatch(input);
    await new Promise((r) => setTimeout(r, 10));

    expect(events).toHaveLength(2);
    expect(events[0].status).toBe('PROCESSING');
    expect(events[1].status).toBe('FAILED');
    expect(mockLogger.error).toHaveBeenCalled();
  });

  it('respects semaphore concurrency limit', async () => {
    let running = 0;
    let maxRunning = 0;
    pipeline = createMockPipeline(async () => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      await new Promise((r) => setTimeout(r, 50));
      running--;
    });
    dispatcher = new PipelineDispatcherService(pipeline, eventBus, mockLogger);

    dispatcher.dispatch({ ...input, documentId: 'd1' });
    dispatcher.dispatch({ ...input, documentId: 'd2' });
    dispatcher.dispatch({ ...input, documentId: 'd3' });

    await new Promise((r) => setTimeout(r, 200));

    expect(maxRunning).toBeLessThanOrEqual(2);
  });
});
