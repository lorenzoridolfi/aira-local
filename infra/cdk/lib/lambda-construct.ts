import * as path from 'path';
import { Construct } from 'constructs';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3Notifications from 'aws-cdk-lib/aws-s3-notifications';
import { NagSuppressions } from 'cdk-nag';

export interface LambdaProps {
  environment: string;
  assetsBucket: s3.IBucket;
}

/**
 * Lambda de suporte à plataforma: trigger de documentos S3 → Step Function VectorizeAsset.
 * Nome prefixado com `aira_` para identificação no console.
 */
export class LambdaConstruct extends Construct {
  readonly aiDocument: lambda.Function;

  constructor(scope: Construct, id: string, props: LambdaProps) {
    super(scope, id);

    this.aiDocument = new lambda.Function(this, 'AiDocument', {
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      functionName: `aira_ai_document_${props.environment}`,
      handler: 'index.handler',
      code: lambda.Code.fromAsset(
        path.join(__dirname, '..', '..', 'lambdas', 'ai-document')
      ),
      description: 'Trigger S3 inicia execucao de VectorizeAsset na Step Function.',
      environment: {
        // ARN injetado pelo stack após criação do StepFunctionsConstruct
        VECTORIZE_ASSET_STATE_MACHINE_ARN: '',
      },
    });

    props.assetsBucket.grantRead(this.aiDocument);
    props.assetsBucket.addEventNotification(
      s3.EventType.OBJECT_CREATED,
      new s3Notifications.LambdaDestination(this.aiDocument),
      { prefix: 'tenant/' }
    );

    NagSuppressions.addResourceSuppressions(this.aiDocument, [
      {
        id: 'AwsSolutions-L1',
        reason: 'NODEJS_22_X é o runtime mais recente disponível; cdk-nag desta versão não o reconhece como latest.',
      },
    ]);

    NagSuppressions.addResourceSuppressions(
      this.aiDocument.role!,
      [
        {
          id: 'AwsSolutions-IAM4',
          reason: 'AWSLambdaBasicExecutionRole é necessária para logs no CloudWatch.',
          appliesTo: ['Policy::arn:<AWS::Partition>:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole'],
        },
        {
          id: 'AwsSolutions-IAM5',
          reason: 'Wildcards gerados pelo CDK grantRead(); acesso restrito ao bucket de assets da plataforma.',
          appliesTo: [
            'Action::s3:GetBucket*',
            'Action::s3:GetObject*',
            'Action::s3:List*',
            { regex: '/^Resource::.+\\.Arn>\\/\\*/' },
          ],
        },
      ],
      true,
    );
  }
}
