import { Construct } from 'constructs';
import { Duration, RemovalPolicy } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as s3 from 'aws-cdk-lib/aws-s3';

export interface DocumentsBucketProps {
  environment: string;
  /**
   * Bucket de access logs centralizado (criado em S3BucketsConstruct).
   * Recebido por dependência para evitar criar bucket de logs novo.
   */
  accessLogsBucket: s3.IBucket;
}

/**
 * Bucket dedicado para upload de documentos (PDF / DOC(X) / XLS(X)) feito via
 * multipart upload pela api-app. Usa criptografia S3-managed conforme brief
 * (não compartilha a KMS key dos demais buckets para isolar blast radius).
 *
 * Lifecycle: aborta multipart uploads incompletos depois de 1 dia, evitando
 * acúmulo de partes órfãs (cobrança silenciosa).
 */
export class DocumentsBucketConstruct extends Construct {
  readonly bucket: s3.Bucket;

  constructor(scope: Construct, id: string, props: DocumentsBucketProps) {
    super(scope, id);

    this.bucket = new s3.Bucket(this, 'Bucket', {
      bucketName: `aira-documents-${props.environment}`,
      versioned: true,
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.RETAIN,
      serverAccessLogsBucket: props.accessLogsBucket,
      serverAccessLogsPrefix: 'documents/',
      lifecycleRules: [
        {
          id: 'abort-incomplete-multipart-uploads',
          enabled: true,
          abortIncompleteMultipartUploadAfter: Duration.days(1),
        },
      ],
    });
  }

  /**
   * Concede policy mínima para a api-app fazer multipart upload no bucket.
   * Inclui ListBucketMultipartUploads no nível do bucket e os demais no
   * nível do objeto (`bucket/*`).
   */
  grantMultipartUpload(grantee: iam.IGrantable): iam.Grant | undefined {
    return iam.Grant.addToPrincipalOrResource({
      grantee,
      actions: [
        's3:PutObject',
        's3:AbortMultipartUpload',
        's3:ListMultipartUploadParts',
      ],
      resourceArns: [`${this.bucket.bucketArn}/*`],
      resource: this.bucket,
    });
  }

  /** Permissão de bucket-level necessária para listar uploads em andamento. */
  grantListMultipartUploads(grantee: iam.IGrantable): iam.Grant | undefined {
    return iam.Grant.addToPrincipalOrResource({
      grantee,
      actions: ['s3:ListBucketMultipartUploads'],
      resourceArns: [this.bucket.bucketArn],
      resource: this.bucket,
    });
  }
}
