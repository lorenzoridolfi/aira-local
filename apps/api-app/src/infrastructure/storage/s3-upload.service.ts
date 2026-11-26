import { Inject, Injectable } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  S3Client,
  UploadPartCommand,
  type CompletedPart,
} from '@aws-sdk/client-s3';
import type { Readable } from 'node:stream';
import { randomInt } from 'node:crypto';
import { env } from '../../config/env';
import { S3MultipartError } from '../../domain/errors';
import { S3_CLIENT } from './s3-client.provider';
import { Semaphore } from './semaphore';

export interface StreamUploadInput {
  stream: Readable;
  bucket: string;
  key: string;
  contentType: string;
  metadata?: Record<string, string>;
  correlationId: string;
}

export interface StreamUploadResult {
  bucket: string;
  key: string;
  etag: string;
  size: number;
}

export interface CreateMultipartInput {
  bucket: string;
  key: string;
  contentType: string;
  metadata?: Record<string, string>;
}

export interface UploadSinglePartInput {
  bucket: string;
  key: string;
  uploadId: string;
  partNumber: number;
  body: Buffer;
}

export interface CompleteMultipartInput {
  bucket: string;
  key: string;
  uploadId: string;
  parts: CompletedPart[];
}

export interface AbortMultipartInput {
  bucket: string;
  key: string;
  uploadId: string;
}

const MIN_PART_SIZE_BYTES = 5 * 1024 * 1024;

@Injectable()
export class S3UploadService {
  private readonly chunkSize: number;
  private readonly concurrency: number;
  private readonly maxRetries: number;

  constructor(
    @Inject(S3_CLIENT) private readonly s3: S3Client,
    @InjectPinoLogger(S3UploadService.name) private readonly logger: PinoLogger
  ) {
    this.chunkSize = Math.max(env.CHUNK_SIZE_MB * 1024 * 1024, MIN_PART_SIZE_BYTES);
    this.concurrency = env.UPLOAD_PART_CONCURRENCY;
    this.maxRetries = env.UPLOAD_PART_MAX_RETRIES;
  }

  async streamUpload(input: StreamUploadInput): Promise<StreamUploadResult> {
    const create = await this.s3.send(
      new CreateMultipartUploadCommand({
        Bucket: input.bucket,
        Key: input.key,
        ContentType: input.contentType,
        Metadata: input.metadata,
      })
    );
    const uploadId = create.UploadId;
    if (!uploadId) {
      throw new S3MultipartError('S3 não retornou UploadId');
    }

    this.logger.info(
      { upload_id: uploadId, key: input.key, correlation_id: input.correlationId },
      'upload.created'
    );

    const sem = new Semaphore(this.concurrency);
    const inflight: Array<Promise<CompletedPart>> = [];
    let totalBytes = 0;
    let partNumber = 0;

    try {
      for await (const chunk of chunkStream(input.stream, this.chunkSize)) {
        partNumber += 1;
        totalBytes += chunk.byteLength;
        const currentPart = partNumber;

        await sem.acquire();
        const promise = this.uploadPartWithRetry(
          input.bucket,
          input.key,
          uploadId,
          currentPart,
          chunk,
          input.correlationId
        ).finally(() => sem.release());
        inflight.push(promise);
      }

      if (partNumber === 0) {
        throw new S3MultipartError('stream vazio — nada para enviar');
      }

      const completed = await Promise.all(inflight);
      completed.sort((a, b) => (a.PartNumber ?? 0) - (b.PartNumber ?? 0));

      const complete = await this.s3.send(
        new CompleteMultipartUploadCommand({
          Bucket: input.bucket,
          Key: input.key,
          UploadId: uploadId,
          MultipartUpload: { Parts: completed },
        })
      );

      const etag = (complete.ETag ?? '').replaceAll('"', '');
      this.logger.info(
        {
          upload_id: uploadId,
          key: input.key,
          parts: completed.length,
          size: totalBytes,
          correlation_id: input.correlationId,
        },
        'upload.completed'
      );

      return { bucket: input.bucket, key: input.key, etag, size: totalBytes };
    } catch (err) {
      this.logger.error(
        { err, upload_id: uploadId, key: input.key, correlation_id: input.correlationId },
        'upload.failed'
      );
      await this.safeAbort(input.bucket, input.key, uploadId, input.correlationId);
      if (err instanceof S3MultipartError) throw err;
      throw new S3MultipartError(`falha no multipart upload: ${stringifyError(err)}`);
    }
  }

  private async uploadPartWithRetry(
    bucket: string,
    key: string,
    uploadId: string,
    partNumber: number,
    body: Buffer,
    correlationId: string
  ): Promise<CompletedPart> {
    let attempt = 0;
    let lastErr: unknown;
    while (attempt <= this.maxRetries) {
      try {
        const res = await this.s3.send(
          new UploadPartCommand({
            Bucket: bucket,
            Key: key,
            UploadId: uploadId,
            PartNumber: partNumber,
            Body: body,
          })
        );
        if (!res.ETag) throw new S3MultipartError(`parte ${partNumber} sem ETag`);
        this.logger.debug(
          { part: partNumber, attempt, correlation_id: correlationId },
          'upload.part.uploaded'
        );
        return { ETag: res.ETag, PartNumber: partNumber };
      } catch (err) {
        lastErr = err;
        attempt += 1;
        if (attempt > this.maxRetries) break;
        // `randomInt` no lugar de `Math.random()`: o jitter não alimenta segredo,
        // token nem identificador, mas a fonte criptográfica remove o
        // `typescript:S2245` sem custo — o intervalo do backoff é o mesmo de antes
        // (base exponencial + 0..99 ms).
        const backoff = 2 ** (attempt - 1) * 200 + randomInt(100);
        this.logger.warn(
          { err, part: partNumber, attempt, backoff_ms: backoff, correlation_id: correlationId },
          'upload.part.retry'
        );
        await sleep(backoff);
      }
    }
    throw new S3MultipartError(
      `parte ${partNumber} falhou após ${this.maxRetries + 1} tentativas: ${stringifyError(lastErr)}`
    );
  }

  async createMultipart(input: CreateMultipartInput): Promise<string> {
    const result = await this.s3.send(
      new CreateMultipartUploadCommand({
        Bucket: input.bucket,
        Key: input.key,
        ContentType: input.contentType,
        Metadata: input.metadata,
      })
    );
    if (!result.UploadId) {
      throw new S3MultipartError('S3 não retornou UploadId');
    }
    return result.UploadId;
  }

  async uploadSinglePart(input: UploadSinglePartInput): Promise<CompletedPart> {
    return this.uploadPartWithRetry(
      input.bucket,
      input.key,
      input.uploadId,
      input.partNumber,
      input.body,
      'chunked-upload'
    );
  }

  async completeMultipart(input: CompleteMultipartInput): Promise<string> {
    const sorted = [...input.parts].sort((a, b) => (a.PartNumber ?? 0) - (b.PartNumber ?? 0));
    const result = await this.s3.send(
      new CompleteMultipartUploadCommand({
        Bucket: input.bucket,
        Key: input.key,
        UploadId: input.uploadId,
        MultipartUpload: { Parts: sorted },
      })
    );
    return (result.ETag ?? '').replaceAll('"', '');
  }

  async abortMultipart(input: AbortMultipartInput): Promise<void> {
    await this.s3.send(
      new AbortMultipartUploadCommand({
        Bucket: input.bucket,
        Key: input.key,
        UploadId: input.uploadId,
      })
    );
  }

  async deleteObject(input: { bucket: string; key: string }): Promise<void> {
    await this.s3.send(new DeleteObjectCommand({ Bucket: input.bucket, Key: input.key }));
    this.logger.info({ bucket: input.bucket, key: input.key }, 'object.deleted');
  }

  private async safeAbort(
    bucket: string,
    key: string,
    uploadId: string,
    correlationId: string
  ): Promise<void> {
    try {
      await this.s3.send(
        new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId })
      );
      this.logger.warn(
        { upload_id: uploadId, key, correlation_id: correlationId },
        'upload.aborted'
      );
    } catch (err) {
      this.logger.error(
        { err, upload_id: uploadId, key, correlation_id: correlationId },
        'upload.abort.failed'
      );
    }
  }
}

/**
 * Re-fragmenta um stream em buffers de tamanho fixo (exceto o último).
 * `for await` aplica backpressure naturalmente: enquanto o consumidor não
 * processa o yield atual, o stream-fonte fica pausado.
 */
async function* chunkStream(source: Readable, size: number): AsyncIterable<Buffer> {
  let buffered: Buffer = Buffer.alloc(0);
  for await (const piece of source) {
    const slice = piece instanceof Buffer ? piece : Buffer.from(piece as Uint8Array);
    buffered = buffered.length === 0 ? slice : Buffer.concat([buffered, slice]);
    while (buffered.length >= size) {
      yield buffered.subarray(0, size);
      buffered = buffered.subarray(size);
    }
  }
  if (buffered.length > 0) yield buffered;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stringifyError(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err) ?? 'Erro desconhecido';
  } catch {
    return 'Erro desconhecido';
  }
}
