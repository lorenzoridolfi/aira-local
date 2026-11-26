import * as path from 'path';
import { Duration } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as iam from 'aws-cdk-lib/aws-iam';
import { NagSuppressions } from 'cdk-nag';

export interface RagLambdasProps {
  environment: string;
  dbSecretArn: string;
  embeddingModelId: string;
}

export class RagLambdasConstruct extends Construct {
  readonly extractText: lambda.Function;
  readonly chunkText: lambda.Function;
  readonly embedAndStore: lambda.Function;

  constructor(scope: Construct, id: string, props: RagLambdasProps) {
    super(scope, id);

    const lambdasRoot = path.join(__dirname, '..', '..', '..', 'infra', 'lambdas');

    this.extractText = new lambda.Function(this, 'ExtractText', {
      runtime: lambda.Runtime.PYTHON_3_12,
      architecture: lambda.Architecture.ARM_64,
      functionName: `aira_rag_extract_text_${props.environment}`,
      handler: 'handler.lambda_handler',
      code: lambda.Code.fromAsset(path.join(lambdasRoot, 'rag-pipeline-01-extract-text')),
      timeout: Duration.minutes(5),
      memorySize: 1024,
      description: 'Extrai texto bruto de documentos (PDF, DOCX) armazenados no S3.',
    });

    this.chunkText = new lambda.Function(this, 'ChunkText', {
      runtime: lambda.Runtime.PYTHON_3_12,
      architecture: lambda.Architecture.ARM_64,
      functionName: `aira_rag_chunk_text_${props.environment}`,
      handler: 'handler.lambda_handler',
      code: lambda.Code.fromAsset(path.join(lambdasRoot, 'rag-pipeline-02-chunk-text')),
      timeout: Duration.minutes(2),
      memorySize: 512,
      description: 'Divide texto extraído em chunks com overlap para embedding.',
    });

    this.embedAndStore = new lambda.Function(this, 'EmbedAndStore', {
      runtime: lambda.Runtime.PYTHON_3_12,
      architecture: lambda.Architecture.ARM_64,
      functionName: `aira_rag_embed_and_store_${props.environment}`,
      handler: 'handler.lambda_handler',
      code: lambda.Code.fromAsset(path.join(lambdasRoot, 'rag-pipeline-03-embed-and-store')),
      timeout: Duration.minutes(10),
      memorySize: 1024,
      description: 'Gera embeddings e persiste no pgvector.',
      environment: {
        DB_SECRET_ARN: props.dbSecretArn,
        BEDROCK_MODEL_ID: props.embeddingModelId,
      },
    });

    this.embedAndStore.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['secretsmanager:GetSecretValue'],
        resources: [props.dbSecretArn],
      }),
    );

    this.embedAndStore.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['bedrock:InvokeModel'],
        resources: ['*'],
      }),
    );

    for (const fn of [this.extractText, this.chunkText, this.embedAndStore]) {
      NagSuppressions.addResourceSuppressions(fn, [
        {
          id: 'AwsSolutions-L1',
          reason: 'PYTHON_3_12 é o runtime mais recente disponível; cdk-nag desta versão não o reconhece como latest.',
        },
      ]);

      NagSuppressions.addResourceSuppressions(
        fn.role!,
        [
          {
            id: 'AwsSolutions-IAM4',
            reason: 'AWSLambdaBasicExecutionRole é necessária para logs no CloudWatch.',
            appliesTo: ['Policy::arn:<AWS::Partition>:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole'],
          },
        ],
        true,
      );
    }

    NagSuppressions.addResourceSuppressions(
      this.embedAndStore.role!,
      [
        {
          id: 'AwsSolutions-IAM5',
          reason: 'bedrock:InvokeModel requer resource:* pois o model ARN varia por região e não pode ser restrito a priori.',
          appliesTo: ['Resource::*'],
        },
      ],
      true,
    );
  }
}
