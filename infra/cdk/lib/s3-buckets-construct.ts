import { Construct } from 'constructs';
import { Duration, RemovalPolicy } from 'aws-cdk-lib';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as s3 from 'aws-cdk-lib/aws-s3';
import { NagSuppressions } from 'cdk-nag';

export interface S3BucketsProps {
  environment: string;
}

/**
 * Buckets assets/exports/backups com KMS próprio, versioning nos dois primeiros,
 * public access block em todos, lifecycle para Glacier em assets antigos.
 * Server access logs centralizados em um bucket dedicado (`access-logs`).
 */
export class S3BucketsConstruct extends Construct {
  readonly assets: s3.Bucket;
  readonly exports: s3.Bucket;
  readonly backups: s3.Bucket;
  readonly accessLogs: s3.Bucket;
  readonly kmsKey: kms.Key;

  constructor(scope: Construct, id: string, props: S3BucketsProps) {
    super(scope, id);

    this.kmsKey = new kms.Key(this, 'Key', {
      description: `KMS para buckets aira-${props.environment}`,
      enableKeyRotation: true,
      alias: `alias/aira-${props.environment}-s3`,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    this.accessLogs = new s3.Bucket(this, 'AccessLogs', {
      bucketName: `aira-access-logs-${props.environment}`,
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.RETAIN,
      // CloudFront (logging legado) entrega logs via ACL; exige ObjectOwnership
      // != BucketOwnerEnforced. BUCKET_OWNER_PREFERRED habilita ACLs mantendo a
      // posse do owner. Sem isso o CloudFront rejeita o bucket de logs.
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_PREFERRED,
      lifecycleRules: [{ expiration: Duration.days(90) }],
    });
    NagSuppressions.addResourceSuppressions(this.accessLogs, [
      { id: 'AwsSolutions-S1', reason: 'Bucket de access logs não loga para ele mesmo (loop).' },
    ]);

    const common = {
      encryption: s3.BucketEncryption.KMS,
      encryptionKey: this.kmsKey,
      bucketKeyEnabled: true,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.RETAIN,
      serverAccessLogsBucket: this.accessLogs,
    } as const;

    this.assets = new s3.Bucket(this, 'Assets', {
      bucketName: `aira-assets-${props.environment}`,
      versioned: true,
      serverAccessLogsPrefix: 'assets/',
      lifecycleRules: [
        {
          id: 'glacier-old-versions',
          enabled: true,
          noncurrentVersionTransitions: [
            { storageClass: s3.StorageClass.DEEP_ARCHIVE, transitionAfter: Duration.days(180) },
          ],
        },
      ],
      ...common,
    });

    this.exports = new s3.Bucket(this, 'Exports', {
      bucketName: `aira-exports-${props.environment}`,
      versioned: true,
      serverAccessLogsPrefix: 'exports/',
      ...common,
    });

    this.backups = new s3.Bucket(this, 'Backups', {
      bucketName: `aira-backups-${props.environment}`,
      versioned: false,
      serverAccessLogsPrefix: 'backups/',
      ...common,
    });
  }
}
