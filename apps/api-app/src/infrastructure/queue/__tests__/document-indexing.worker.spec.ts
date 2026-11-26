import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReceiveMessageCommand, DeleteMessageCommand } from '@aws-sdk/client-sqs';

// O worker lê a env no momento da chamada, não no import — então o mock precisa ser um
// objeto mutável para que cada teste escolha o cenário (fila configurada, Step Function
// ligada ou desligada).
// ⚠️ `vi.hoisted` é obrigatório: a fábrica do `vi.mock` é içada para o topo do arquivo e
// não enxergaria um `const` declarado abaixo dela.
const envMock = vi.hoisted(() => ({
  SQS_AI_QUEUE_URL: 'https://sqs.us-east-1.amazonaws.com/123/ai-queue',
  STEP_FUNCTION_VECTORIZE_ARN: '',
}));
vi.mock('../../../config/env', () => ({ env: envMock }));

import { DocumentIndexingWorker } from '../document-indexing.worker';
import { EVENT_NAMES } from '../../../config/constants';

// Test double: o `any` é deliberado. Tipar a fábrica com a interface real obrigaria a
// implementar métodos que o teste não usa, e o `vi.fn()` inferiria assinatura vazia —
// que é de onde vinham os erros de `mock.calls[0][0]` e `mockResolvedValue(null)`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeDeps(): any {
  const sqs = { send: vi.fn(async () => ({ Messages: [] })) };
  const sfn = { startExecution: vi.fn(async () => 'exec-arn') };
  const pipeline = { execute: vi.fn(async () => undefined) };
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  return { sqs, sfn, pipeline, logger };
}

function makeWorker(deps = makeDeps()) {
  const worker = new DocumentIndexingWorker(
    deps.sqs as never,
    deps.sfn as never,
    deps.pipeline as never,
    deps.logger as never
  );
  return { worker, ...deps };
}

function uploadedMessage(overrides: Record<string, unknown> = {}) {
  return {
    MessageId: 'msg-1',
    ReceiptHandle: 'receipt-1',
    Body: JSON.stringify({
      type: EVENT_NAMES.DOCUMENT_UPLOADED,
      payload: {
        tenantId: 'tenant-1',
        workspaceId: 'ws-1',
        documentId: 'doc-1',
        s3Bucket: 'bucket',
        s3Key: 'key.pdf',
        ...overrides,
      },
    }),
  };
}

/** Dá ao loop de polling a chance de rodar N ciclos de 1s. */
async function avancarPolls(n: number) {
  for (let i = 0; i < n; i++) {
    await vi.advanceTimersByTimeAsync(1000);
  }
}

describe('DocumentIndexingWorker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    envMock.SQS_AI_QUEUE_URL = 'https://sqs.us-east-1.amazonaws.com/123/ai-queue';
    envMock.STEP_FUNCTION_VECTORIZE_ARN = '';
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('notifyWork', () => {
    it('sem SQS_AI_QUEUE_URL: avisa e não começa a consumir', () => {
      envMock.SQS_AI_QUEUE_URL = '';
      const { worker, sqs, logger } = makeWorker();

      worker.notifyWork();

      expect(sqs.send).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalled();
      worker.onModuleDestroy();
    });

    it('chamada repetida enquanto já está consumindo não abre um segundo loop', async () => {
      const deps = makeDeps();
      const { worker, sqs } = makeWorker(deps);

      worker.notifyWork();
      worker.notifyWork();
      worker.notifyWork();
      await vi.advanceTimersByTimeAsync(0);

      // Um único ReceiveMessage: os avisos extras foram ignorados pelo guard `if (polling)`.
      expect(sqs.send).toHaveBeenCalledTimes(1);
      worker.onModuleDestroy();
    });
  });

  describe('processamento de mensagem', () => {
    it('DOCUMENT_UPLOADED sem Step Function: executa o pipeline e apaga a mensagem', async () => {
      const deps = makeDeps();
      deps.sqs.send.mockImplementation(async (cmd: unknown) =>
        cmd instanceof ReceiveMessageCommand ? { Messages: [uploadedMessage()] } : {}
      );
      const { worker, pipeline, sfn, sqs } = makeWorker(deps);

      worker.notifyWork();
      await vi.advanceTimersByTimeAsync(0);

      expect(pipeline.execute).toHaveBeenCalledWith({
        tenantId: 'tenant-1',
        workspaceId: 'ws-1',
        documentId: 'doc-1',
        s3Bucket: 'bucket',
        s3Key: 'key.pdf',
      });
      expect(sfn.startExecution).not.toHaveBeenCalled();
      expect(sqs.send.mock.calls.some(([c]: unknown[]) => c instanceof DeleteMessageCommand)).toBe(
        true
      );
      worker.onModuleDestroy();
    });

    it('com STEP_FUNCTION_VECTORIZE_ARN: dispara a máquina de estados em vez do pipeline', async () => {
      envMock.STEP_FUNCTION_VECTORIZE_ARN = 'arn:aws:states:us-east-1:123:stateMachine:vectorize';
      const deps = makeDeps();
      deps.sqs.send.mockImplementation(async (cmd: unknown) =>
        cmd instanceof ReceiveMessageCommand ? { Messages: [uploadedMessage()] } : {}
      );
      const { worker, sfn, pipeline } = makeWorker(deps);

      worker.notifyWork();
      await vi.advanceTimersByTimeAsync(0);

      expect(sfn.startExecution).toHaveBeenCalledWith(
        'arn:aws:states:us-east-1:123:stateMachine:vectorize',
        expect.objectContaining({ documentId: 'doc-1', assetId: 'doc-1' })
      );
      expect(pipeline.execute).not.toHaveBeenCalled();
      worker.onModuleDestroy();
    });

    it('evento de outro tipo é ignorado, mas a mensagem é apagada da fila', async () => {
      const deps = makeDeps();
      const outro = {
        MessageId: 'msg-2',
        ReceiptHandle: 'receipt-2',
        Body: JSON.stringify({ type: 'algo.diferente', payload: {} }),
      };
      deps.sqs.send.mockImplementation(async (cmd: unknown) =>
        cmd instanceof ReceiveMessageCommand ? { Messages: [outro] } : {}
      );
      const { worker, pipeline, sqs } = makeWorker(deps);

      worker.notifyWork();
      await vi.advanceTimersByTimeAsync(0);

      expect(pipeline.execute).not.toHaveBeenCalled();
      // Apagar é o certo: reprocessar um evento que não interessa só ocuparia a fila.
      expect(sqs.send.mock.calls.some(([c]: unknown[]) => c instanceof DeleteMessageCommand)).toBe(
        true
      );
      worker.onModuleDestroy();
    });

    it('falha ao processar NÃO apaga a mensagem — ela volta para a fila', async () => {
      const deps = makeDeps();
      deps.sqs.send.mockImplementation(async (cmd: unknown) =>
        cmd instanceof ReceiveMessageCommand ? { Messages: [uploadedMessage()] } : {}
      );
      deps.pipeline.execute.mockRejectedValue(new Error('textract fora do ar'));
      const { worker, sqs, logger } = makeWorker(deps);

      worker.notifyWork();
      await vi.advanceTimersByTimeAsync(0);

      expect(sqs.send.mock.calls.some(([c]: unknown[]) => c instanceof DeleteMessageCommand)).toBe(
        false
      );
      expect(logger.error).toHaveBeenCalled();
      worker.onModuleDestroy();
    });

    it('uma mensagem ruim não impede as seguintes de serem processadas', async () => {
      const deps = makeDeps();
      const ruim = { MessageId: 'msg-ruim', ReceiptHandle: 'r-ruim', Body: 'isto não é json' };
      deps.sqs.send.mockImplementation(async (cmd: unknown) =>
        cmd instanceof ReceiveMessageCommand ? { Messages: [ruim, uploadedMessage()] } : {}
      );
      const { worker, pipeline } = makeWorker(deps);

      worker.notifyWork();
      await vi.advanceTimersByTimeAsync(0);

      expect(pipeline.execute).toHaveBeenCalledTimes(1);
      worker.onModuleDestroy();
    });
  });

  describe('parada por ociosidade', () => {
    it('para depois de 3 respostas vazias e volta a consumir num novo notifyWork', async () => {
      const deps = makeDeps();
      const { worker, sqs } = makeWorker(deps);

      worker.notifyWork();
      await avancarPolls(4);
      const aposParar = sqs.send.mock.calls.length;

      // Já parou: mais tempo não gera chamada nova.
      await avancarPolls(3);
      expect(sqs.send.mock.calls.length).toBe(aposParar);
      expect(aposParar).toBe(3);

      // E um novo aviso religa o consumo.
      worker.notifyWork();
      await vi.advanceTimersByTimeAsync(0);
      expect(sqs.send.mock.calls.length).toBe(aposParar + 1);
      worker.onModuleDestroy();
    });

    it('mensagem no meio zera o contador de ociosidade', async () => {
      const deps = makeDeps();
      let chamada = 0;
      deps.sqs.send.mockImplementation(async (cmd: unknown) => {
        if (!(cmd instanceof ReceiveMessageCommand)) return {};
        chamada++;
        // vazio, vazio, COM mensagem, vazio, vazio…
        return chamada === 3 ? { Messages: [uploadedMessage()] } : { Messages: [] };
      });
      const { worker, sqs } = makeWorker(deps);

      worker.notifyWork();
      await avancarPolls(5);

      // Sem o reset, teria parado no 3º poll. Com o reset, segue além dele.
      expect(
        sqs.send.mock.calls.filter(([c]: unknown[]) => c instanceof ReceiveMessageCommand).length
      ).toBeGreaterThan(3);
      worker.onModuleDestroy();
    });

    it('erro no polling é logado e o loop continua', async () => {
      const deps = makeDeps();
      deps.sqs.send.mockRejectedValueOnce(new Error('SQS indisponível'));
      const { worker, logger, sqs } = makeWorker(deps);

      worker.notifyWork();
      await avancarPolls(2);

      expect(logger.error).toHaveBeenCalled();
      expect(sqs.send.mock.calls.length).toBeGreaterThan(1);
      worker.onModuleDestroy();
    });
  });

  describe('onModuleDestroy', () => {
    it('interrompe o loop e limpa o timer pendente', async () => {
      const deps = makeDeps();
      const { worker, sqs } = makeWorker(deps);

      worker.notifyWork();
      await vi.advanceTimersByTimeAsync(0);
      const antes = sqs.send.mock.calls.length;

      worker.onModuleDestroy();
      await avancarPolls(5);

      expect(sqs.send.mock.calls.length).toBe(antes);
    });
  });
});
