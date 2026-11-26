import { Inject, Injectable } from '@nestjs/common';
import { DOCUMENT_REPOSITORY, type DocumentRepository, type DocumentProps } from '../../domain/document';
import { DOCUMENT_URL_PORT, type DocumentUrlPort } from './ports/document-url.port';

export interface ListDocumentsInput {
  tenantId: string;
  workspaceId: string;
  page: number;
  limit: number;
}

export interface DocumentWithUrl extends DocumentProps {
  signedUrl: string;
}

export interface ListDocumentsOutput {
  data: DocumentWithUrl[];
  total: number;
  page: number;
  limit: number;
}

@Injectable()
export class ListDocumentsUseCase {
  constructor(
    @Inject(DOCUMENT_REPOSITORY) private readonly repo: DocumentRepository,
    @Inject(DOCUMENT_URL_PORT) private readonly urlService: DocumentUrlPort,
  ) {}

  async execute(input: ListDocumentsInput): Promise<ListDocumentsOutput> {
    const result = await this.repo.findByWorkspace(
      input.workspaceId,
      input.tenantId,
      input.page,
      input.limit,
    );

    const data = await Promise.all(
      result.data.map(async (d) => {
        const props = d.toProps();
        const signedUrl = await this.urlService.generateSignedUrl(props.s3Bucket, props.s3Key);
        return { ...props, signedUrl };
      }),
    );

    return {
      data,
      total: result.total,
      page: input.page,
      limit: input.limit,
    };
  }
}
