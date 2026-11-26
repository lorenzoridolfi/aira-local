import * as path from 'path';
import { Construct } from 'constructs';
import { RemovalPolicy } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import { NagSuppressions } from 'cdk-nag';

export interface StepFunctionsProps {
  environment: string;
  vectorizeAssetSubstitutions?: Record<string, string>;
}

/**
 * Três state machines para processamento assíncrono:
 * - VectorizeAsset: RAG pipeline (parse → chunk → embed → upsert)
 * - GenerateSyntheticPersonas: geração em batch de personas sintéticas
 * - RunResearch: execução de pesquisas com fan-out de entrevistas
 * Todas as ASL são stubs carregadas de infra/stepfunctions/*.asl.json.
 */
export class StepFunctionsConstruct extends Construct {
  readonly vectorizeAsset: sfn.StateMachine;
  readonly generatePersonas: sfn.StateMachine;
  readonly runResearch: sfn.StateMachine;

  constructor(scope: Construct, id: string, props: StepFunctionsProps) {
    super(scope, id);

    const executionRole = new iam.Role(this, 'ExecutionRole', {
      roleName: `aira-${props.environment}-sfn-execution`,
      assumedBy: new iam.ServicePrincipal('states.amazonaws.com'),
    });

    // CloudWatch Logs delivery requer estas actions em resource:* por design da AWS
    executionRole.addToPolicy(
      new iam.PolicyStatement({
        actions: [
          'logs:CreateLogDelivery',
          'logs:CreateLogGroup',
          'logs:DescribeLogGroups',
          'logs:DescribeResourcePolicies',
          'logs:GetLogDelivery',
          'logs:ListLogDeliveries',
          'logs:PutLogEvents',
          'logs:PutResourcePolicy',
          'logs:UpdateLogDelivery',
          'logs:DeleteLogDelivery',
        ],
        resources: ['*'],
      })
    );

    // X-Ray tracing
    executionRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ['xray:PutTraceSegments', 'xray:PutTelemetryRecords', 'xray:GetSamplingRules', 'xray:GetSamplingTargets'],
        resources: ['*'],
      })
    );

    this.vectorizeAsset = this.createMachine(
      'VectorizeAsset',
      'vectorize-asset',
      props.environment,
      executionRole,
      props.vectorizeAssetSubstitutions,
    );
    this.generatePersonas = this.createMachine(
      'GeneratePersonas',
      'generate-synthetic-personas',
      props.environment,
      executionRole
    );
    this.runResearch = this.createMachine(
      'RunResearch',
      'run-research',
      props.environment,
      executionRole
    );

    NagSuppressions.addResourceSuppressions(
      executionRole,
      [
        {
          id: 'AwsSolutions-IAM5',
          reason: 'CloudWatch Logs e X-Ray delivery requerem resource:* conforme documentação AWS Step Functions.',
          appliesTo: ['Resource::*'],
        },
      ],
      true,
    );
  }

  private createMachine(
    constructId: string,
    machineName: string,
    environment: string,
    role: iam.IRole,
    substitutions?: Record<string, string>,
  ): sfn.StateMachine {
    const logGroup = new logs.LogGroup(this, `${constructId}Logs`, {
      logGroupName: `/aws/states/aira-${environment}/${machineName}`,
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    const aslPath = path.join(
      __dirname,
      '..',
      '..',
      'stepfunctions',
      `${machineName}.asl.json`
    );

    return new sfn.StateMachine(this, constructId, {
      stateMachineName: `aira-${environment}-${machineName}`,
      definitionBody: sfn.DefinitionBody.fromFile(aslPath),
      definitionSubstitutions: substitutions,
      role,
      logs: {
        destination: logGroup,
        level: sfn.LogLevel.ALL,
        includeExecutionData: false,
      },
      tracingEnabled: true,
    });
  }
}
