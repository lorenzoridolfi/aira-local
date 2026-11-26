import type { Document, DocumentRepository, DocumentStorageInfo, PaginatedDocuments } from '../../../domain/document';

export class InMemoryDocumentRepository implements DocumentRepository {
  readonly documents: Document[] = [];

  async create(document: Document): Promise<void> {
    this.documents.push(document);
  }

  async findById(id: string): Promise<Document | null> {
    const found = this.documents.find(
      (d) => d.id === id && !d.isDeleted,
    );
    return found ?? null;
  }

  async findByIdAndTenant(id: string, tenantId: string): Promise<Document | null> {
    const found = this.documents.find(
      (d) => d.id === id && d.tenantId === tenantId && !d.isDeleted,
    );
    return found ?? null;
  }

  async findByWorkspace(workspaceId: string, tenantId: string, page: number, limit: number): Promise<PaginatedDocuments> {
    const filtered = this.documents.filter(
      (d) => d.workspaceId === workspaceId && d.tenantId === tenantId && !d.isDeleted,
    );
    const start = (page - 1) * limit;
    return {
      data: filtered.slice(start, start + limit),
      total: filtered.length,
    };
  }

  async update(document: Document): Promise<void> {
    const idx = this.documents.findIndex((d) => d.id === document.id);
    if (idx >= 0) {
      this.documents[idx] = document;
    }
  }

  async findAllByWorkspace(workspaceId: string, tenantId: string): Promise<DocumentStorageInfo[]> {
    return this.documents
      .filter((d) => d.workspaceId === workspaceId && d.tenantId === tenantId && !d.isDeleted)
      .map((d) => ({ id: d.id, s3Bucket: d.toProps().s3Bucket, s3Key: d.toProps().s3Key }));
  }

  async delete(id: string, tenantId: string): Promise<void> {
    const idx = this.documents.findIndex((d) => d.id === id && d.tenantId === tenantId);
    if (idx >= 0) {
      this.documents.splice(idx, 1);
    }
  }
}
