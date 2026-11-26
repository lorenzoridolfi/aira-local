import { Readable } from 'node:stream';
import { mockClient } from 'aws-sdk-client-mock';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { Test } from '@nestjs/testing';
import { LoggerModule } from 'nestjs-pino';
import { S3UploadService } from './s3-upload.service';
import { S3_CLIENT } from './s3-client.provider';
import { S3MultipartError } from '../../domain/errors';

const s3Mock = mockClient(S3Client);

async function buildService(): Promise<S3UploadService> {
  const moduleRef = await Test.createTestingModule({
    imports: [LoggerModule.forRoot({ pinoHttp: { level: 'silent' } })],
    providers: [
      S3UploadService,
      { provide: S3_CLIENT, useValue: new S3Client({ region: 'us-east-1' }) },
    ],
  }).compile();
  return moduleRef.get(S3UploadService);
}

describe('S3UploadService', () => {
  beforeEach(() => {
    s3Mock.reset();
    process.env.CHUNK_SIZE_MB = '5';
    process.env.UPLOAD_PART_CONCURRENCY = '2';
    process.env.UPLOAD_PART_MAX_RETRIES = '1';
  });

  it('faz multipart upload completo com múltiplas partes', async () => {
    const service = await buildService();
    s3Mock.on(CreateMultipartUploadCommand).resolves({ UploadId: 'upload-1' });
    s3Mock.on(UploadPartCommand).resolves({ ETag: '"etag-x"' });
    s3Mock.on(CompleteMultipartUploadCommand).resolves({ ETag: '"final-etag"' });

    const payload = Buffer.alloc(11 * 1024 * 1024, 'a');
    const stream = Readable.from([payload]);

    const result = await service.streamUpload({
      stream,
      bucket: 'b',
      key: 'k',
      contentType: 'application/pdf',
      correlationId: 'cid',
    });

    expect(result).toEqual({ bucket: 'b', key: 'k', etag: 'final-etag', size: 11 * 1024 * 1024 });
    expect(s3Mock.commandCalls(UploadPartCommand)).toHaveLength(3);
    expect(s3Mock.commandCalls(CompleteMultipartUploadCommand)).toHaveLength(1);
    expect(s3Mock.commandCalls(AbortMultipartUploadCommand)).toHaveLength(0);
  });

  it('chama AbortMultipartUpload quando UploadPart falha em todas as tentativas', async () => {
    const service = await buildService();
    s3Mock.on(CreateMultipartUploadCommand).resolves({ UploadId: 'upload-2' });
    s3Mock.on(UploadPartCommand).rejects(new Error('S3 indisponível'));
    s3Mock.on(AbortMultipartUploadCommand).resolves({});

    const stream = Readable.from([Buffer.alloc(6 * 1024 * 1024, 'b')]);

    await expect(
      service.streamUpload({
        stream,
        bucket: 'b',
        key: 'k',
        contentType: 'application/pdf',
        correlationId: 'cid',
      })
    ).rejects.toBeInstanceOf(S3MultipartError);

    expect(s3Mock.commandCalls(AbortMultipartUploadCommand)).toHaveLength(1);
    expect(s3Mock.commandCalls(CompleteMultipartUploadCommand)).toHaveLength(0);
  });

  it('rejeita se CreateMultipartUpload não retornar UploadId', async () => {
    const service = await buildService();
    s3Mock.on(CreateMultipartUploadCommand).resolves({});

    const stream = Readable.from([Buffer.from('hi')]);
    await expect(
      service.streamUpload({
        stream,
        bucket: 'b',
        key: 'k',
        contentType: 'application/pdf',
        correlationId: 'cid',
      })
    ).rejects.toBeInstanceOf(S3MultipartError);
  });

  it('rejeita stream vazio sem chamar UploadPart, e aborta o upload criado', async () => {
    const service = await buildService();
    s3Mock.on(CreateMultipartUploadCommand).resolves({ UploadId: 'upload-vazio' });
    s3Mock.on(AbortMultipartUploadCommand).resolves({});

    await expect(
      service.streamUpload({
        stream: Readable.from([]),
        bucket: 'b',
        key: 'k',
        contentType: 'application/pdf',
        correlationId: 'cid',
      })
    ).rejects.toBeInstanceOf(S3MultipartError);

    expect(s3Mock.commandCalls(UploadPartCommand)).toHaveLength(0);
    expect(s3Mock.commandCalls(AbortMultipartUploadCommand)).toHaveLength(1);
  });

  it('reordena as partes por PartNumber antes de completar', async () => {
    const service = await buildService();
    s3Mock.on(CreateMultipartUploadCommand).resolves({ UploadId: 'upload-ord' });
    // A 1ª parte responde por último: sem o sort, `Parts` sairia fora de ordem e o S3
    // recusaria o Complete.
    let chamada = 0;
    s3Mock.on(UploadPartCommand).callsFake(async () => {
      chamada += 1;
      const atual = chamada;
      await new Promise((r) => setTimeout(r, atual === 1 ? 30 : 0));
      return { ETag: `"etag-${atual}"` };
    });
    s3Mock.on(CompleteMultipartUploadCommand).resolves({ ETag: '"final"' });

    const stream = Readable.from([Buffer.alloc(11 * 1024 * 1024, 'c')]);
    await service.streamUpload({
      stream,
      bucket: 'b',
      key: 'k',
      contentType: 'application/pdf',
      correlationId: 'cid',
    });

    const parts = s3Mock.commandCalls(CompleteMultipartUploadCommand)[0]!.args[0].input
      .MultipartUpload!.Parts!;
    expect(parts.map((p) => p.PartNumber)).toEqual([1, 2, 3]);
  });

  it('remove as aspas do ETag devolvido pelo S3', async () => {
    const service = await buildService();
    s3Mock.on(CreateMultipartUploadCommand).resolves({ UploadId: 'upload-etag' });
    s3Mock.on(UploadPartCommand).resolves({ ETag: '"p"' });
    s3Mock.on(CompleteMultipartUploadCommand).resolves({ ETag: '"abc123"' });

    const result = await service.streamUpload({
      stream: Readable.from([Buffer.from('hi')]),
      bucket: 'b',
      key: 'k',
      contentType: 'text/plain',
      correlationId: 'cid',
    });

    expect(result.etag).toBe('abc123');
    expect(result.size).toBe(2);
  });

  it('nao mascara a falha do upload quando o abort tambem falha', async () => {
    const service = await buildService();
    s3Mock.on(CreateMultipartUploadCommand).resolves({ UploadId: 'upload-3' });
    s3Mock.on(UploadPartCommand).rejects(new Error('S3 indisponivel'));
    s3Mock.on(AbortMultipartUploadCommand).rejects(new Error('abort tambem falhou'));

    // O erro que sobe tem de ser o do UPLOAD. Se o `safeAbort` deixasse a própria exceção
    // escapar, a causa real ficaria escondida atrás de um erro de limpeza.
    await expect(
      service.streamUpload({
        stream: Readable.from([Buffer.alloc(6 * 1024 * 1024, 'd')]),
        bucket: 'b',
        key: 'k',
        contentType: 'application/pdf',
        correlationId: 'cid',
      })
    ).rejects.toBeInstanceOf(S3MultipartError);
  });

  it('reenvia a parte apos falha e conclui na tentativa seguinte', async () => {
    const service = await buildService();
    s3Mock.on(CreateMultipartUploadCommand).resolves({ UploadId: 'upload-retry' });
    // ⚠️ O contador é chaveado pelo UploadId DESTE teste, e não é preciosismo: quando
    // `Promise.all` rejeita, as outras partes em voo continuam tentando em segundo plano e
    // caem no mock do teste SEGUINTE. O teste de abort acima sobe 6 MB (2 partes) com
    // UPLOAD_PART_MAX_RETRIES=3, então sobram retries vivos. Sem a chave, este teste passa
    // sozinho e falha no arquivo inteiro — foi exatamente o que aconteceu.
    //
    // ⚠️ E o retry real é 3, não o `process.env.UPLOAD_PART_MAX_RETRIES = '1'` do beforeEach:
    // `config/env` é parseado no import, então mexer em `process.env` depois não tem efeito.
    let tentativas = 0;
    s3Mock.on(UploadPartCommand).callsFake(async (input: { UploadId?: string }) => {
      if (input.UploadId !== 'upload-retry') return { ETag: '"de-outro-teste"' };
      tentativas += 1;
      if (tentativas === 1) throw new Error('falha transitoria');
      return { ETag: '"etag-ok"' };
    });
    s3Mock.on(CompleteMultipartUploadCommand).resolves({ ETag: '"final"' });

    const result = await service.streamUpload({
      stream: Readable.from([Buffer.from('hi')]),
      bucket: 'b',
      key: 'k',
      contentType: 'text/plain',
      correlationId: 'cid',
    });

    expect(result.etag).toBe('final');
    expect(tentativas).toBe(2);
  });

  it('trata parte sem ETag como falha', async () => {
    const service = await buildService();
    s3Mock.on(CreateMultipartUploadCommand).resolves({ UploadId: 'upload-sem-etag' });
    s3Mock.on(UploadPartCommand).resolves({});
    s3Mock.on(AbortMultipartUploadCommand).resolves({});

    await expect(
      service.streamUpload({
        stream: Readable.from([Buffer.from('hi')]),
        bucket: 'b',
        key: 'k',
        contentType: 'text/plain',
        correlationId: 'cid',
      })
    ).rejects.toBeInstanceOf(S3MultipartError);
  });

  describe('API de upload em partes (chunked)', () => {
    it('createMultipart devolve o UploadId', async () => {
      const service = await buildService();
      s3Mock.on(CreateMultipartUploadCommand).resolves({ UploadId: 'upload-9' });

      await expect(
        service.createMultipart({ bucket: 'b', key: 'k', contentType: 'application/pdf' })
      ).resolves.toBe('upload-9');
    });

    it('createMultipart rejeita quando o S3 nao devolve UploadId', async () => {
      const service = await buildService();
      s3Mock.on(CreateMultipartUploadCommand).resolves({});

      await expect(
        service.createMultipart({ bucket: 'b', key: 'k', contentType: 'application/pdf' })
      ).rejects.toBeInstanceOf(S3MultipartError);
    });

    it('uploadSinglePart devolve ETag e PartNumber', async () => {
      const service = await buildService();
      s3Mock.on(UploadPartCommand).resolves({ ETag: '"etag-7"' });

      await expect(
        service.uploadSinglePart({
          bucket: 'b',
          key: 'k',
          uploadId: 'u',
          partNumber: 7,
          body: Buffer.from('x'),
        })
      ).resolves.toEqual({ ETag: '"etag-7"', PartNumber: 7 });
    });

    it('completeMultipart ordena as partes sem mutar o array recebido', async () => {
      const service = await buildService();
      s3Mock.on(CompleteMultipartUploadCommand).resolves({ ETag: '"z"' });
      const parts = [
        { ETag: '"e2"', PartNumber: 2 },
        { ETag: '"e1"', PartNumber: 1 },
      ];

      const etag = await service.completeMultipart({
        bucket: 'b',
        key: 'k',
        uploadId: 'u',
        parts,
      });

      expect(etag).toBe('z');
      const enviadas = s3Mock.commandCalls(CompleteMultipartUploadCommand)[0]!.args[0].input
        .MultipartUpload!.Parts!;
      expect(enviadas.map((p) => p.PartNumber)).toEqual([1, 2]);
      expect(parts.map((p) => p.PartNumber)).toEqual([2, 1]);
    });

    it('completeMultipart devolve string vazia quando o S3 omite o ETag', async () => {
      const service = await buildService();
      s3Mock.on(CompleteMultipartUploadCommand).resolves({});

      await expect(
        service.completeMultipart({ bucket: 'b', key: 'k', uploadId: 'u', parts: [] })
      ).resolves.toBe('');
    });

    it('abortMultipart encaminha bucket, key e uploadId', async () => {
      const service = await buildService();
      s3Mock.on(AbortMultipartUploadCommand).resolves({});

      await service.abortMultipart({ bucket: 'b', key: 'k', uploadId: 'u' });

      const call = s3Mock.commandCalls(AbortMultipartUploadCommand)[0]!.args[0].input;
      expect(call).toMatchObject({ Bucket: 'b', Key: 'k', UploadId: 'u' });
    });
  });

  it('deleteObject remove o objeto do bucket', async () => {
    const service = await buildService();
    s3Mock.on(DeleteObjectCommand).resolves({});

    await service.deleteObject({ bucket: 'b', key: 'k' });

    const call = s3Mock.commandCalls(DeleteObjectCommand)[0]!.args[0].input;
    expect(call).toMatchObject({ Bucket: 'b', Key: 'k' });
  });
});
