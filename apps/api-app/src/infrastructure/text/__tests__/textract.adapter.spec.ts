import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StartDocumentTextDetectionCommand, type Block } from '@aws-sdk/client-textract';
import type { GetDocumentTextDetectionCommand } from '@aws-sdk/client-textract';
import { TextractAdapter } from '../textract.adapter';

function linha(text: string): Block {
  return { BlockType: 'LINE', Text: text } as Block;
}

function makeClient() {
  return { send: vi.fn() };
}

/**
 * O adapter dorme 1s entre cada poll. Com timer falso, `extract` só progride se alguém
 * avançar o relógio — daí o laço que alterna "avança" e "deixa as promises resolverem".
 */
async function resolverPolls(n: number) {
  for (let i = 0; i < n; i++) {
    await vi.advanceTimersByTimeAsync(1000);
  }
}

describe('TextractAdapter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });

  afterEach(() => vi.useRealTimers());

  it('extrai só os blocos LINE, na ordem, unidos por quebra de linha', async () => {
    const client = makeClient();
    client.send.mockImplementation(async (cmd: unknown) => {
      if (cmd instanceof StartDocumentTextDetectionCommand) return { JobId: 'job-1' };
      return {
        JobStatus: 'SUCCEEDED',
        Blocks: [
          linha('primeira'),
          { BlockType: 'WORD', Text: 'ignorado' } as Block,
          { BlockType: 'LINE' } as Block, // LINE sem Text também é descartado
          linha('segunda'),
        ],
      };
    });
    const adapter = new TextractAdapter(client as never);

    const p = adapter.extract('bucket', 'doc.pdf');
    await resolverPolls(1);

    await expect(p).resolves.toBe('primeira\nsegunda');
  });

  it('aponta o job para o objeto certo do S3', async () => {
    const client = makeClient();
    client.send.mockImplementation(async (cmd: unknown) =>
      cmd instanceof StartDocumentTextDetectionCommand
        ? { JobId: 'job-1' }
        : { JobStatus: 'SUCCEEDED', Blocks: [] }
    );
    const adapter = new TextractAdapter(client as never);

    const p = adapter.extract('meu-bucket', 'tenants/t1/doc.pdf');
    await resolverPolls(1);
    await p;

    const start = client.send.mock.calls[0]![0] as StartDocumentTextDetectionCommand;
    expect(start.input.DocumentLocation).toEqual({
      S3Object: { Bucket: 'meu-bucket', Name: 'tenants/t1/doc.pdf' },
    });
  });

  it('sem JobId na resposta do start: falha alto, sem entrar no polling', async () => {
    const client = makeClient();
    client.send.mockResolvedValue({});
    const adapter = new TextractAdapter(client as never);

    await expect(adapter.extract('bucket', 'doc.pdf')).rejects.toThrow(
      'Textract did not return a JobId'
    );
    expect(client.send).toHaveBeenCalledTimes(1);
  });

  it('continua consultando enquanto o job está IN_PROGRESS', async () => {
    const client = makeClient();
    let polls = 0;
    client.send.mockImplementation(async (cmd: unknown) => {
      if (cmd instanceof StartDocumentTextDetectionCommand) return { JobId: 'job-1' };
      polls++;
      return polls < 3
        ? { JobStatus: 'IN_PROGRESS' }
        : { JobStatus: 'SUCCEEDED', Blocks: [linha('pronto')] };
    });
    const adapter = new TextractAdapter(client as never);

    const p = adapter.extract('bucket', 'doc.pdf');
    await resolverPolls(3);

    await expect(p).resolves.toBe('pronto');
    expect(polls).toBe(3);
  });

  it('⚠️ pagina com NextToken e concatena as páginas na ordem', async () => {
    const client = makeClient();
    let pagina = 0;
    client.send.mockImplementation(async (cmd: unknown) => {
      if (cmd instanceof StartDocumentTextDetectionCommand) return { JobId: 'job-1' };
      pagina++;
      // A 1ª página vem com NextToken; sem tratar isso, metade do documento se perderia.
      return pagina === 1
        ? { JobStatus: 'SUCCEEDED', Blocks: [linha('pagina 1')], NextToken: 'tok-2' }
        : { JobStatus: 'SUCCEEDED', Blocks: [linha('pagina 2')] };
    });
    const adapter = new TextractAdapter(client as never);

    const p = adapter.extract('bucket', 'doc.pdf');
    await resolverPolls(2);

    await expect(p).resolves.toBe('pagina 1\npagina 2');
    const segundoGet = client.send.mock.calls[2]![0] as GetDocumentTextDetectionCommand;
    expect(segundoGet.input.NextToken).toBe('tok-2');
  });

  it('job FAILED vira erro com o id do job na mensagem', async () => {
    const client = makeClient();
    client.send.mockImplementation(async (cmd: unknown) =>
      cmd instanceof StartDocumentTextDetectionCommand
        ? { JobId: 'job-42' }
        : { JobStatus: 'FAILED' }
    );
    const adapter = new TextractAdapter(client as never);

    const p = adapter.extract('bucket', 'doc.pdf');
    const veredito = expect(p).rejects.toThrow('Textract job job-42 failed');
    await resolverPolls(1);
    await veredito;
  });

  it('⚠️ resposta sem JobStatus é tratada como FAILED, não como sucesso vazio', async () => {
    const client = makeClient();
    client.send.mockImplementation(async (cmd: unknown) =>
      cmd instanceof StartDocumentTextDetectionCommand ? { JobId: 'job-9' } : {}
    );
    const adapter = new TextractAdapter(client as never);

    const p = adapter.extract('bucket', 'doc.pdf');
    const veredito = expect(p).rejects.toThrow('Textract job job-9 failed');
    await resolverPolls(1);
    await veredito;
  });

  it('documento sem nenhuma linha devolve string vazia, não erro', async () => {
    const client = makeClient();
    client.send.mockImplementation(async (cmd: unknown) =>
      cmd instanceof StartDocumentTextDetectionCommand
        ? { JobId: 'job-1' }
        : { JobStatus: 'SUCCEEDED', Blocks: [] }
    );
    const adapter = new TextractAdapter(client as never);

    const p = adapter.extract('bucket', 'vazio.pdf');
    await resolverPolls(1);

    await expect(p).resolves.toBe('');
  });
});
