import { Inject, Injectable } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import {
  DOCUMENT_REPOSITORY,
  type DocumentRepository,
} from '../../domain/document';
import { DocumentNotFoundError } from '../../domain/errors';
import {
  TEXT_EXTRACTOR_PORT,
  type TextExtractorPort,
} from '../ports/text-extractor.port';
import { TextChunker } from '../../infrastructure/text/text-chunker';
import { IndexDocumentUseCase } from '../vectors/index-document.usecase';

export interface ProcessDocumentPipelineInput {
  tenantId: string;
  workspaceId: string;
  documentId: string;
  s3Bucket: string;
  s3Key: string;
}

@Injectable()
export class ProcessDocumentPipelineUseCase {
  constructor(
    @Inject(DOCUMENT_REPOSITORY) private readonly documents: DocumentRepository,
    @Inject(TEXT_EXTRACTOR_PORT) private readonly extractor: TextExtractorPort,
    private readonly chunker: TextChunker,
    private readonly indexDocument: IndexDocumentUseCase,
    @InjectPinoLogger(ProcessDocumentPipelineUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: ProcessDocumentPipelineInput): Promise<void> {
    const document = await this.documents.findByIdAndTenant(
      input.documentId,
      input.tenantId,
    );
    if (!document) throw new DocumentNotFoundError('documento não encontrado');

    document.markIndexing();
    await this.documents.update(document);
    this.logger.info({ documentId: input.documentId }, 'pipeline step: markIndexing');

    try {
      this.logger.info({ documentId: input.documentId, bucket: input.s3Bucket, key: input.s3Key }, 'pipeline step: extracting text');
      const text = await this.extractor.extract(input.s3Bucket, input.s3Key);
      this.logger.info({ documentId: input.documentId, textLength: text.length }, 'pipeline step: text extracted');

      const chunks = this.chunker.chunk(text).filter((c) => c.trim().length > 0);
      this.logger.info({ documentId: input.documentId, chunks: chunks.length }, 'pipeline step: chunking complete');

      if (chunks.length === 0) {
        document.markIndexFailed();
        await this.documents.update(document);
        this.logger.warn({ documentId: input.documentId }, 'no text extracted from document');
        return;
      }

      this.logger.info({ documentId: input.documentId, chunks: chunks.length }, 'pipeline step: indexing vectors');
      await this.indexDocument.execute({
        tenantId: input.tenantId,
        workspaceId: input.workspaceId,
        assetId: input.documentId,
        chunks,
        fileName: document.fileName,
      });

      document.markIndexed();
      await this.documents.update(document);

      this.logger.info(
        { documentId: input.documentId, chunks: chunks.length },
        'pipeline step: COMPLETE — document indexed successfully',
      );
    } catch (error) {
      document.markIndexFailed();
      await this.documents.update(document);
      this.logger.error(
        { documentId: input.documentId, error },
        'document indexing failed',
      );
      throw error;
    }
  }
}
