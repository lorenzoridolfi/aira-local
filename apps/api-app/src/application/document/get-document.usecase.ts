import { Inject, Injectable } from '@nestjs/common';
import { DOCUMENT_REPOSITORY, type DocumentRepository, type DocumentProps } from '../../domain/document';
import { DOCUMENT_URL_PORT, type DocumentUrlPort } from './ports/document-url.port';
import { DocumentNotFoundError } from '../../domain/errors';

export interface GetDocumentInput {
  tenantId: string;
  documentId: string;
}

export interface GetDocumentOutput extends DocumentProps {
  signedUrl: string;
}

@Injectable()
export class GetDocumentUseCase {
  constructor(
    @Inject(DOCUMENT_REPOSITORY) private readonly repo: DocumentRepository,
    @Inject(DOCUMENT_URL_PORT) private readonly urlService: DocumentUrlPort,
  ) {}

  async execute(input: GetDocumentInput): Promise<GetDocumentOutput> {
    const document = await this.repo.findByIdAndTenant(input.documentId, input.tenantId);
    if (!document) throw new DocumentNotFoundError('documento não encontrado');

    const props = document.toProps();
    const signedUrl = await this.urlService.generateSignedUrl(props.s3Bucket, props.s3Key);
    return { ...props, signedUrl };
  }
}
