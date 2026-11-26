import { DocumentIndexingStatus } from './document-indexing-status.enum';

export interface DocumentProps {
  id: string;
  tenantId: string;
  workspaceId: string;
  uploadId: string | null;
  title: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  s3Bucket: string;
  s3Key: string;
  s3Etag: string | null;
  indexingStatus: DocumentIndexingStatus;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export class Document {
  private constructor(private readonly props: DocumentProps) {}

  static create(input: {
    id: string;
    tenantId: string;
    workspaceId: string;
    uploadId?: string;
    title: string;
    fileName: string;
    mimeType: string;
    fileSize: number;
    s3Bucket: string;
    s3Key: string;
    s3Etag?: string;
    metadata?: Record<string, unknown>;
  }): Document {
    const now = new Date();
    return new Document({
      id: input.id,
      tenantId: input.tenantId,
      workspaceId: input.workspaceId,
      uploadId: input.uploadId ?? null,
      title: input.title,
      fileName: input.fileName,
      mimeType: input.mimeType,
      fileSize: input.fileSize,
      s3Bucket: input.s3Bucket,
      s3Key: input.s3Key,
      s3Etag: input.s3Etag ?? null,
      indexingStatus: DocumentIndexingStatus.PENDING,
      metadata: input.metadata ?? null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
  }

  static reconstitute(props: DocumentProps): Document {
    return new Document(props);
  }

  get id(): string { return this.props.id; }
  get tenantId(): string { return this.props.tenantId; }
  get workspaceId(): string { return this.props.workspaceId; }
  get uploadId(): string | null { return this.props.uploadId; }
  get title(): string { return this.props.title; }
  get fileName(): string { return this.props.fileName; }
  get mimeType(): string { return this.props.mimeType; }
  get fileSize(): number { return this.props.fileSize; }
  get s3Bucket(): string { return this.props.s3Bucket; }
  get s3Key(): string { return this.props.s3Key; }
  get s3Etag(): string | null { return this.props.s3Etag; }
  get indexingStatus(): DocumentIndexingStatus { return this.props.indexingStatus; }
  get metadata(): Record<string, unknown> | null { return this.props.metadata; }
  get createdAt(): Date { return this.props.createdAt; }
  get updatedAt(): Date { return this.props.updatedAt; }
  get deletedAt(): Date | null { return this.props.deletedAt; }

  get isDeleted(): boolean { return this.props.deletedAt !== null; }

  rename(title: string): void {
    this.props.title = title;
    this.props.updatedAt = new Date();
  }

  markPending(): void {
    this.props.indexingStatus = DocumentIndexingStatus.PENDING;
    this.props.updatedAt = new Date();
  }

  markIndexing(): void {
    this.props.indexingStatus = DocumentIndexingStatus.PROCESSING;
    this.props.updatedAt = new Date();
  }

  markIndexed(): void {
    this.props.indexingStatus = DocumentIndexingStatus.INDEXED;
    this.props.updatedAt = new Date();
  }

  markIndexFailed(): void {
    this.props.indexingStatus = DocumentIndexingStatus.FAILED;
    this.props.updatedAt = new Date();
  }

  softDelete(): void {
    this.props.deletedAt = new Date();
    this.props.updatedAt = new Date();
  }

  toProps(): DocumentProps {
    return { ...this.props };
  }
}
