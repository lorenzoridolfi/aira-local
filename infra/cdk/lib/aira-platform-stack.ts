import type { Construct } from 'constructs';
import { Aspects, CfnOutput, Stack, type StackProps } from 'aws-cdk-lib';
import type * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import { AwsSolutionsChecks, NagSuppressions } from 'cdk-nag';
import { applyCommonTags } from './common-tags';
import { DocumentsBucketConstruct } from './documents-bucket-construct';
import { EcrConstruct } from './ecr-construct';
import { EcsConstruct } from './ecs-construct';
import { ElastiCacheConstruct } from './elasticache-construct';
import { LambdaConstruct } from './lambda-construct';
import { NetworkConstruct } from './network-construct';
import { ObservabilityConstruct } from './observability-construct';
import { PipelineConstruct } from './pipeline-construct';
import { RdsConstruct } from './rds-construct';
import { S3BucketsConstruct } from './s3-buckets-construct';
import { SecretsConstruct } from './secrets-construct';
import { SesConstruct } from './ses-construct';
import { SqsConstruct } from './sqs-construct';
import { RagLambdasConstruct } from './rag-lambdas-construct';
import { StepFunctionsConstruct } from './step-functions-construct';
import { WebSocketApiConstruct } from './websocket-api-construct';

export interface AiraPlatformStackProps extends StackProps {
  environment: 'staging' | 'prod';
  costCenter: string;
  rdsInstanceType?: ec2.InstanceType;
  rdsMultiAz?: boolean;
  enableCdkNag?: boolean;
  /** ARN da CodeStar connection para o GitHub (necessário para criar os pipelines). */
  githubConnectionArn?: string;
  githubOwner?: string;
  githubRepo?: string;
  /** Domínio do e-mail verificado no SES (opcional). */
  sesEmailDomain?: string;
  /** ARN de certificado ACM (us-east-1) para os ALBs (opcional; sem ele, :80). */
  webCertificateArn?: string;
  /** URL base da API interna (api-app) usada pela Step Function para callbacks de status. */
  apiBaseUrl?: string;
  /** Model ID para embedding nas lambdas RAG (default: Application Inference Profile Titan v2). */
  embeddingModelId?: string;
  /**
   * Modo local (ministack via cdklocal): pula recursos cujo tipo a CloudFormation
   * da ministack não emula — ALBs (ELBv2), StepFunctions, WebSocket (ApiGatewayV2) e
   * Observability (dashboards). Permite o deploy do control-plane ECS/RDS/Redis/SQS
   * localmente para validar a migração. NÃO usar em conta real.
   */
  localMode?: boolean;
}

/**
 * Stack completa da plataforma Aira.
 * Fundação (rede, dados, mensageria) + camadas de aplicação (ECS Fargate, Lambda,
 * Step Functions, API Gateway WebSocket, CI/CD, observabilidade).
 * Containers (front + 4 APIs) rodam em ECS Fargate (EcsConstruct), espelhando a
 * conta aira-* (2 ALBs internet-facing, task role compartilhada).
 */
export class AiraPlatformStack extends Stack {
  readonly network: NetworkConstruct;
  readonly rds: RdsConstruct;
  readonly buckets: S3BucketsConstruct;
  readonly documents: DocumentsBucketConstruct;
  readonly queues: SqsConstruct;
  readonly ecr: EcrConstruct;
  readonly secrets: SecretsConstruct;
  readonly redis: ElastiCacheConstruct;
  readonly ecs: EcsConstruct;
  readonly lambdas: LambdaConstruct;
  readonly ragLambdas: RagLambdasConstruct;
  // Opcionais: pulados em localMode (ministack não emula StepFunctions/ApiGatewayV2/CloudWatch dashboards).
  readonly stepFunctions?: StepFunctionsConstruct;
  readonly wsApi?: WebSocketApiConstruct;
  readonly ses: SesConstruct;
  readonly observability?: ObservabilityConstruct;
  readonly apiAppRole: iam.Role;

  constructor(scope: Construct, id: string, props: AiraPlatformStackProps) {
    super(scope, id, props);

    applyCommonTags(this, { environment: props.environment, costCenter: props.costCenter });

    // Deploy local na ministack: pula recursos não emulados pela CFN do emulador.
    const localMode = props.localMode ?? false;

    // ── Fundação ───────────────────────────────────────────────────────────────

    this.network = new NetworkConstruct(this, 'Network', { environment: props.environment });

    this.rds = new RdsConstruct(this, 'Rds', {
      environment: props.environment,
      vpc: this.network.vpc,
      securityGroup: this.network.rdsSecurityGroup,
      instanceType: props.rdsInstanceType,
      multiAz: props.rdsMultiAz,
    });

    this.buckets = new S3BucketsConstruct(this, 'S3', { environment: props.environment });

    this.documents = new DocumentsBucketConstruct(this, 'Documents', {
      environment: props.environment,
      accessLogsBucket: this.buckets.accessLogs,
    });

    this.queues = new SqsConstruct(this, 'Sqs', { environment: props.environment });

    this.ecr = new EcrConstruct(this, 'Ecr', { environment: props.environment });

    this.secrets = new SecretsConstruct(this, 'Secrets', { environment: props.environment });

    this.redis = new ElastiCacheConstruct(this, 'Redis', {
      environment: props.environment,
      vpc: this.network.vpc,
    });

    // ── Camada de Aplicação ────────────────────────────────────────────────────

    this.lambdas = new LambdaConstruct(this, 'Lambda', {
      environment: props.environment,
      assetsBucket: this.buckets.assets,
    });

    this.ragLambdas = new RagLambdasConstruct(this, 'RagLambdas', {
      environment: props.environment,
      dbSecretArn: this.rds.secret.secretArn,
      embeddingModelId: props.embeddingModelId ?? 'arn:aws:bedrock:us-east-1:546494700342:application-inference-profile/x3yz1z2sgvkk',
    });

    this.documents.bucket.grantRead(this.ragLambdas.extractText);

    // StepFunctions: a CFN da ministack não emula AWS::StepFunctions::StateMachine.
    if (!localMode) {
      this.stepFunctions = new StepFunctionsConstruct(this, 'StepFunctions', {
        environment: props.environment,
        vectorizeAssetSubstitutions: {
          ExtractTextLambdaArn: this.ragLambdas.extractText.functionArn,
          ChunkTextLambdaArn: this.ragLambdas.chunkText.functionArn,
          EmbedAndStoreLambdaArn: this.ragLambdas.embedAndStore.functionArn,
          ApiBaseUrl: props.apiBaseUrl ?? `https://api.aira.${props.environment}.mjvinnovation.com`,
          InternalToken: '{{resolve:secretsmanager:aira-internal-token}}',
        },
      });

      // Injeta ARN da state machine no Lambda ai-document (dependência invertida)
      this.lambdas.aiDocument.addEnvironment(
        'VECTORIZE_ASSET_STATE_MACHINE_ARN',
        this.stepFunctions.vectorizeAsset.stateMachineArn
      );
      this.stepFunctions.vectorizeAsset.grantStartExecution(this.lambdas.aiDocument);

      // Step Function precisa invocar as lambdas RAG
      this.ragLambdas.extractText.grantInvoke(this.stepFunctions.vectorizeAsset);
      this.ragLambdas.chunkText.grantInvoke(this.stepFunctions.vectorizeAsset);
      this.ragLambdas.embedAndStore.grantInvoke(this.stepFunctions.vectorizeAsset);
    }

    // WebSocket API: a CFN da ministack não emula AWS::ApiGatewayV2::*.
    if (!localMode) {
      this.wsApi = new WebSocketApiConstruct(this, 'WsApi', {
        environment: props.environment,
      });
    }

    this.ses = new SesConstruct(this, 'Ses', {
      environment: props.environment,
      emailDomain: props.sesEmailDomain,
    });

    // ── Compute (ECS Fargate) ───────────────────────────────────────────────────

    // Task role compartilhada pelos 5 serviços ECS (front + 4 APIs): S3 documents
    // (multipart) + SQS + Secrets. Espelha a AiraTaskRole da conta real.
    this.apiAppRole = new iam.Role(this, 'ApiAppRole', {
      roleName: `aira-task-${props.environment}`,
      assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
      description: 'Task role compartilhada dos serviços ECS: S3 documents (multipart) + SQS + Secrets',
    });
    this.documents.grantMultipartUpload(this.apiAppRole);
    this.documents.grantListMultipartUploads(this.apiAppRole);
    this.queues.events.grantSendMessages(this.apiAppRole);
    this.queues.ai.grantSendMessages(this.apiAppRole);
    if (this.wsApi) this.wsApi.dispatchQueue.grantSendMessages(this.apiAppRole);
    this.secrets.anthropicApiKey.grantRead(this.apiAppRole);
    this.secrets.appConfig.grantRead(this.apiAppRole);
    this.rds.secret.grantRead(this.apiAppRole);

    NagSuppressions.addResourceSuppressions(
      this.apiAppRole,
      [
        {
          id: 'AwsSolutions-IAM5',
          reason: 'Wildcard resource:bucket/* obrigatório para operações de objeto S3 (multipart upload PutObject/AbortMultipartUpload).',
          appliesTo: [{ regex: '/^Resource::.+\\.Arn>\\/\\*/' }],
        },
      ],
      true,
    );

    this.ecs = new EcsConstruct(this, 'Ecs', {
      environment: props.environment,
      vpc: this.network.vpc,
      albSecurityGroup: this.network.albSecurityGroup,
      serviceSecurityGroup: this.network.ecsSecurityGroup,
      repositories: this.ecr.repositories,
      appConfigSecret: this.secrets.appConfig,
      taskRole: this.apiAppRole,
      certificateArn: props.webCertificateArn,
      localMode,
    });

    // ── CI/CD ─────────────────────────────────────────────────────────────────

    if (props.githubConnectionArn && props.githubOwner && props.githubRepo) {
      new PipelineConstruct(this, 'Pipeline', {
        environment: props.environment,
        githubConnectionArn: props.githubConnectionArn,
        githubOwner: props.githubOwner,
        githubRepo: props.githubRepo,
        repositories: this.ecr.repositories,
        clusterName: this.ecs.cluster.clusterName,
        serviceNames: this.ecs.serviceNames,
        passRoleArns: [this.apiAppRole.roleArn, this.ecs.executionRole.roleArn],
      });
    }

    // BucketNotificationsHandler é uma Lambda CDK-interna criada por addEventNotification
    NagSuppressions.addResourceSuppressionsByPath(
      this,
      `/${id}/BucketNotificationsHandler050a0587b7544547bf325f094a3db834/Role/Resource`,
      [
        {
          id: 'AwsSolutions-IAM4',
          reason: 'Lambda interna do CDK para notificações S3; uso de AWSLambdaBasicExecutionRole fora do nosso controle.',
          appliesTo: ['Policy::arn:<AWS::Partition>:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole'],
        },
      ],
    );

    // ── Observabilidade ────────────────────────────────────────────────────────
    // Pulada em localMode (depende de StepFunctions e de dashboards/alarmes que a
    // ministack não emula).
    if (!localMode) {
      this.observability = new ObservabilityConstruct(this, 'Observability', {
        environment: props.environment,
        rdsInstanceId: `aira-${props.environment}`,
        stateMachineArns: this.stepFunctions
          ? [
              this.stepFunctions.vectorizeAsset.stateMachineArn,
              this.stepFunctions.generatePersonas.stateMachineArn,
              this.stepFunctions.runResearch.stateMachineArn,
            ]
          : [],
      });
    }

    // ── Outputs ────────────────────────────────────────────────────────────────

    new CfnOutput(this, 'VpcId', { value: this.network.vpc.vpcId });
    new CfnOutput(this, 'RdsEndpoint', { value: this.rds.instance.dbInstanceEndpointAddress });
    new CfnOutput(this, 'AssetsBucket', { value: this.buckets.assets.bucketName });
    new CfnOutput(this, 'DocumentsBucket', { value: this.documents.bucket.bucketName });
    new CfnOutput(this, 'ApiAppRoleArn', { value: this.apiAppRole.roleArn });
    new CfnOutput(this, 'EventsQueueUrl', { value: this.queues.events.queueUrl });
    if (this.wsApi) {
      new CfnOutput(this, 'WebSocketApiId', { value: this.wsApi.api.ref });
      new CfnOutput(this, 'WsDispatchQueueUrl', { value: this.wsApi.dispatchQueue.queueUrl });
    }
    new CfnOutput(this, 'AnthropicSecretArn', { value: this.secrets.anthropicApiKey.secretArn });
    new CfnOutput(this, 'EcsClusterName', { value: this.ecs.cluster.clusterName });
    new CfnOutput(this, 'AlbFrontDnsName', { value: this.ecs.albFrontDnsName });
    new CfnOutput(this, 'AlbApiDnsName', { value: this.ecs.albApiDnsName });

    if (props.enableCdkNag ?? true) {
      Aspects.of(this).add(new AwsSolutionsChecks({ verbose: true }));
    }
  }
}
