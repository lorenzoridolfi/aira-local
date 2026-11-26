import { UPLOAD_ALLOWED_MIME_TYPES, UPLOAD_MAX_FILE_SIZE_BYTES } from '../../config/constants';
import { UploadValidationError } from '../errors';
import { UploadStatus } from './upload-status.enum';

export interface UploadPartProps {
  partNumber: number;
  etag: string;
  size: number;
  uploadedAt: Date;
}

export interface UploadProps {
  id: string;
  tenantId: string;
  workspaceId: string | null;
  status: UploadStatus;
  fileName: string;
  mimeType: string;
  fileSize: number;
  s3UploadId: string;
  s3Bucket: string;
  s3Key: string;
  totalParts: number;
  parts: UploadPartProps[];
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
}

const VALID_TRANSITIONS: Record<UploadStatus, UploadStatus[]> = {
  [UploadStatus.INITIATED]: [UploadStatus.IN_PROGRESS, UploadStatus.ABORTED, UploadStatus.EXPIRED],
  [UploadStatus.IN_PROGRESS]: [UploadStatus.COMPLETED, UploadStatus.ABORTED, UploadStatus.EXPIRED],
  [UploadStatus.COMPLETED]: [],
  [UploadStatus.ABORTED]: [],
  [UploadStatus.EXPIRED]: [],
};

// S3 minimum part size (except last part)
const MIN_PART_SIZE_BYTES = 5 * 1024 * 1024;

export class Upload {
  private constructor(private readonly props: UploadProps) {}

  static create(input: {
    id: string;
    tenantId: string;
    workspaceId?: string;
    fileName: string;
    mimeType: string;
    fileSize: number;
    s3UploadId: string;
    s3Bucket: string;
    s3Key: string;
    chunkSizeBytes: number;
  }): Upload {
    const sanitized = sanitizeFileName(input.fileName);
    if (sanitized.length === 0) {
      throw new UploadValidationError('fileName inválido');
    }
    if (!UPLOAD_ALLOWED_MIME_TYPES.has(input.mimeType)) {
      throw new UploadValidationError(`mimeType não permitido: ${input.mimeType}`);
    }
    if (input.fileSize <= 0 || input.fileSize > UPLOAD_MAX_FILE_SIZE_BYTES) {
      throw new UploadValidationError('fileSize fora do intervalo permitido');
    }

    const totalParts = Math.ceil(input.fileSize / input.chunkSizeBytes);
    const now = new Date();

    return new Upload({
      id: input.id,
      tenantId: input.tenantId,
      workspaceId: input.workspaceId ?? null,
      status: UploadStatus.INITIATED,
      fileName: sanitized,
      mimeType: input.mimeType,
      fileSize: input.fileSize,
      s3UploadId: input.s3UploadId,
      s3Bucket: input.s3Bucket,
      s3Key: input.s3Key,
      totalParts,
      parts: [],
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    });
  }

  static reconstitute(props: UploadProps): Upload {
    return new Upload(props);
  }

  get id(): string { return this.props.id; }
  get tenantId(): string { return this.props.tenantId; }
  get workspaceId(): string | null { return this.props.workspaceId; }
  get status(): UploadStatus { return this.props.status; }
  get fileName(): string { return this.props.fileName; }
  get mimeType(): string { return this.props.mimeType; }
  get fileSize(): number { return this.props.fileSize; }
  get s3UploadId(): string { return this.props.s3UploadId; }
  get s3Bucket(): string { return this.props.s3Bucket; }
  get s3Key(): string { return this.props.s3Key; }
  get totalParts(): number { return this.props.totalParts; }
  get parts(): ReadonlyArray<UploadPartProps> { return this.props.parts; }
  get createdAt(): Date { return this.props.createdAt; }
  get updatedAt(): Date { return this.props.updatedAt; }
  get completedAt(): Date | null { return this.props.completedAt; }

  get uploadedPartNumbers(): number[] {
    return this.props.parts.map((p) => p.partNumber).sort((a, b) => a - b);
  }

  validatePartUpload(partNumber: number, size: number): void {
    if (this.props.status !== UploadStatus.INITIATED && this.props.status !== UploadStatus.IN_PROGRESS) {
      throw new UploadValidationError(`upload com status ${this.props.status} não aceita novas parts`);
    }
    if (partNumber < 1 || partNumber > this.props.totalParts) {
      throw new UploadValidationError(`partNumber ${partNumber} fora do range [1, ${this.props.totalParts}]`);
    }
    const isLastPart = partNumber === this.props.totalParts;
    if (!isLastPart && size < MIN_PART_SIZE_BYTES) {
      throw new UploadValidationError(`part ${partNumber} menor que 5 MB (exceto último part)`);
    }
  }

  registerPart(part: UploadPartProps): void {
    this.validatePartUpload(part.partNumber, part.size);
    const existing = this.props.parts.findIndex((p) => p.partNumber === part.partNumber);
    if (existing >= 0) {
      this.props.parts[existing] = part;
    } else {
      this.props.parts.push(part);
    }
    this.transitionTo(UploadStatus.IN_PROGRESS);
  }

  validateComplete(parts: Array<{ partNumber: number; etag: string }>): void {
    if (this.props.status !== UploadStatus.IN_PROGRESS) {
      throw new UploadValidationError(`upload com status ${this.props.status} não pode ser completado`);
    }
    if (parts.length !== this.props.totalParts) {
      throw new UploadValidationError(`esperado ${this.props.totalParts} parts, recebido ${parts.length}`);
    }
    for (const submitted of parts) {
      const stored = this.props.parts.find((p) => p.partNumber === submitted.partNumber);
      if (!stored) {
        throw new UploadValidationError(`part ${submitted.partNumber} não foi enviada`);
      }
      if (stored.etag !== submitted.etag) {
        throw new UploadValidationError(`etag da part ${submitted.partNumber} não confere`);
      }
    }
  }

  markCompleted(): void {
    this.transitionTo(UploadStatus.COMPLETED);
    this.props.completedAt = new Date();
  }

  markAborted(): void {
    if (this.props.status === UploadStatus.COMPLETED) {
      throw new UploadValidationError('upload já completado não pode ser abortado');
    }
    this.transitionTo(UploadStatus.ABORTED);
  }

  markExpired(): void {
    if (this.props.status === UploadStatus.COMPLETED || this.props.status === UploadStatus.ABORTED) {
      throw new UploadValidationError(`upload com status ${this.props.status} não pode expirar`);
    }
    this.transitionTo(UploadStatus.EXPIRED);
  }

  toProps(): UploadProps {
    return { ...this.props, parts: [...this.props.parts] };
  }

  private transitionTo(target: UploadStatus): void {
    if (this.props.status === target) return;
    if (!VALID_TRANSITIONS[this.props.status].includes(target)) {
      throw new UploadValidationError(
        `transição inválida: ${this.props.status} → ${target}`
      );
    }
    this.props.status = target;
    this.props.updatedAt = new Date();
  }
}

function sanitizeFileName(name: string): string {
  return name.replaceAll(/[^\w.\-() ]/g, '').trim();
}
