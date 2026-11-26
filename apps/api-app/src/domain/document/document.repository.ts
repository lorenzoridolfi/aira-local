import type { Document } from './document.entity';

export interface PaginatedDocuments {
  data: Document[];
  total: number;
}

export interface DocumentStorageInfo {
  id: string;
  s3Bucket: string;
  s3Key: string | null;
}

export interface DocumentRepository {
  create(document: Document): Promise<void>;
  findById(id: string): Promise<Document | null>;
  findByIdAndTenant(id: string, tenantId: string): Promise<Document | null>;
  findByWorkspace(workspaceId: string, tenantId: string, page: number, limit: number): Promise<PaginatedDocuments>;
  findAllByWorkspace(workspaceId: string, tenantId: string): Promise<DocumentStorageInfo[]>;
  update(document: Document): Promise<void>;
  delete(id: string, tenantId: string): Promise<void>;
}

export const DOCUMENT_REPOSITORY = Symbol('DocumentRepository');
