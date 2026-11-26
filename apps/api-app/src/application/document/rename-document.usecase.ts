import { Inject, Injectable } from '@nestjs/common';
import { DOCUMENT_REPOSITORY, type DocumentRepository } from '../../domain/document';
import { DocumentNotFoundError } from '../../domain/errors';

export interface RenameDocumentInput {
  tenantId: string;
  documentId: string;
  title: string;
}

@Injectable()
export class RenameDocumentUseCase {
  constructor(
    @Inject(DOCUMENT_REPOSITORY) private readonly repo: DocumentRepository,
  ) {}

  async execute(input: RenameDocumentInput): Promise<void> {
    const document = await this.repo.findByIdAndTenant(input.documentId, input.tenantId);
    if (!document) throw new DocumentNotFoundError('documento não encontrado');

    document.rename(input.title);
    await this.repo.update(document);
  }
}
