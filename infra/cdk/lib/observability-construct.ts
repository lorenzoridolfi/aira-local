import { Construct } from 'constructs';
import { Duration, RemovalPolicy } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cwActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as xray from 'aws-cdk-lib/aws-xray';

export interface ObservabilityProps {
  environment: string;
  services?: string[];
  retentionDays?: logs.RetentionDays;
  /** ARN externo do RDS para alarme de conexões. */
  rdsInstanceId?: string;
  /** IDs das state machines para alarme de falhas. */
  stateMachineArns?: string[];
}

/**
 * Log groups por serviço, X-Ray sampling, SNS ops topic,
 * CloudWatch Dashboard com métricas de API/RDS/SQS/Step Functions,
 * e alarmes de operação.
 */
export class ObservabilityConstruct extends Construct {
  readonly logGroups: Record<string, logs.LogGroup> = {};
  readonly opsTopic: sns.Topic;

  constructor(scope: Construct, id: string, props: ObservabilityProps) {
    super(scope, id);

    const services = props.services ?? ['api-gateway', 'api-app', 'api-ia', 'upload-api'];

    for (const svc of services) {
      this.logGroups[svc] = new logs.LogGroup(this, `LogGroup-${svc}`, {
        logGroupName: `/aws/aira/${props.environment}/${svc}`,
        retention: props.retentionDays ?? logs.RetentionDays.ONE_MONTH,
        removalPolicy: RemovalPolicy.DESTROY,
      });
    }

    new xray.CfnSamplingRule(this, 'XrayDefaultRule', {
      samplingRule: {
        ruleName: `aira-${props.environment}-default`,
        priority: 1000,
        version: 1,
        reservoirSize: 1,
        fixedRate: 0.1,
        host: '*',
        httpMethod: '*',
        urlPath: '*',
        serviceName: '*',
        serviceType: '*',
        resourceArn: '*',
      },
    });

    this.opsTopic = new sns.Topic(this, 'OpsTopic', {
      topicName: `aira-${props.environment}-ops-alerts`,
      displayName: `Aira ${props.environment} Ops Alerts`,
    });

    this.opsTopic.addToResourcePolicy(
      new iam.PolicyStatement({
        sid: 'EnforceTLS',
        effect: iam.Effect.DENY,
        principals: [new iam.AnyPrincipal()],
        actions: ['sns:Publish'],
        resources: [this.opsTopic.topicArn],
        conditions: { Bool: { 'aws:SecureTransport': 'false' } },
      })
    );

    this.createAlarms(props);
    this.createDashboard(props);
  }

  private createAlarms(props: ObservabilityProps): void {
    if (props.rdsInstanceId) {
      const rdsConnectionsAlarm = new cloudwatch.Alarm(this, 'RdsConnectionsAlarm', {
        alarmName: `aira-${props.environment}-rds-connections-high`,
        metric: new cloudwatch.Metric({
          namespace: 'AWS/RDS',
          metricName: 'DatabaseConnections',
          dimensionsMap: { DBInstanceIdentifier: props.rdsInstanceId },
          period: Duration.minutes(5),
          statistic: 'Average',
        }),
        threshold: 80,
        evaluationPeriods: 2,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
        alarmDescription: 'RDS connections acima de 80 (possível esgotamento de pool)',
      });
      rdsConnectionsAlarm.addAlarmAction(new cwActions.SnsAction(this.opsTopic));
    }

    if (props.stateMachineArns?.length) {
      for (const [i, arn] of props.stateMachineArns.entries()) {
        const sfnAlarm = new cloudwatch.Alarm(this, `SfnFailedAlarm-${i}`, {
          alarmName: `aira-${props.environment}-sfn-failed-${i}`,
          metric: new cloudwatch.Metric({
            namespace: 'AWS/States',
            metricName: 'ExecutionsFailed',
            dimensionsMap: { StateMachineArn: arn },
            period: Duration.minutes(5),
            statistic: 'Sum',
          }),
          threshold: 0,
          evaluationPeriods: 1,
          comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
          treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
          alarmDescription: 'Step Function com execuções com falha',
        });
        sfnAlarm.addAlarmAction(new cwActions.SnsAction(this.opsTopic));
      }
    }
  }

  private createDashboard(props: ObservabilityProps): void {
    const dashboard = new cloudwatch.Dashboard(this, 'Dashboard', {
      dashboardName: `aira-${props.environment}-overview`,
    });

    // Row 1: API Gateway HTTP
    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'HTTP API — Contagem de Requests',
        left: [
          new cloudwatch.Metric({
            namespace: 'AWS/ApiGateway',
            metricName: 'Count',
            dimensionsMap: { ApiName: `aira-${props.environment}-http-api` },
            period: Duration.minutes(5),
            statistic: 'Sum',
          }),
        ],
        width: 8,
      }),
      new cloudwatch.GraphWidget({
        title: 'HTTP API — Latência p50/p99',
        left: [
          new cloudwatch.Metric({
            namespace: 'AWS/ApiGateway',
            metricName: 'Latency',
            dimensionsMap: { ApiName: `aira-${props.environment}-http-api` },
            period: Duration.minutes(5),
            statistic: 'p50',
            label: 'p50',
          }),
        ],
        right: [
          new cloudwatch.Metric({
            namespace: 'AWS/ApiGateway',
            metricName: 'Latency',
            dimensionsMap: { ApiName: `aira-${props.environment}-http-api` },
            period: Duration.minutes(5),
            statistic: 'p99',
            label: 'p99',
          }),
        ],
        width: 8,
      }),
      new cloudwatch.GraphWidget({
        title: 'HTTP API — Erros 4xx/5xx',
        left: [
          new cloudwatch.Metric({
            namespace: 'AWS/ApiGateway',
            metricName: '4XXError',
            dimensionsMap: { ApiName: `aira-${props.environment}-http-api` },
            period: Duration.minutes(5),
            statistic: 'Sum',
            label: '4xx',
          }),
          new cloudwatch.Metric({
            namespace: 'AWS/ApiGateway',
            metricName: '5XXError',
            dimensionsMap: { ApiName: `aira-${props.environment}-http-api` },
            period: Duration.minutes(5),
            statistic: 'Sum',
            label: '5xx',
          }),
        ],
        width: 8,
      })
    );

    // Row 2: SQS queues
    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'SQS — Mensagens visíveis',
        left: [
          new cloudwatch.Metric({
            namespace: 'AWS/SQS',
            metricName: 'ApproximateNumberOfMessagesVisible',
            dimensionsMap: { QueueName: `sqs-events-${props.environment}` },
            period: Duration.minutes(5),
            statistic: 'Maximum',
            label: 'events',
          }),
          new cloudwatch.Metric({
            namespace: 'AWS/SQS',
            metricName: 'ApproximateNumberOfMessagesVisible',
            dimensionsMap: { QueueName: `sqs-ai-${props.environment}` },
            period: Duration.minutes(5),
            statistic: 'Maximum',
            label: 'ai',
          }),
        ],
        width: 8,
      }),
      new cloudwatch.GraphWidget({
        title: 'SQS DLQs — Mensagens em DLQ',
        left: [
          new cloudwatch.Metric({
            namespace: 'AWS/SQS',
            metricName: 'ApproximateNumberOfMessagesVisible',
            dimensionsMap: { QueueName: `sqs-events-${props.environment}-dlq` },
            period: Duration.minutes(5),
            statistic: 'Maximum',
            label: 'events-dlq',
          }),
          new cloudwatch.Metric({
            namespace: 'AWS/SQS',
            metricName: 'ApproximateNumberOfMessagesVisible',
            dimensionsMap: { QueueName: `sqs-ai-${props.environment}-dlq` },
            period: Duration.minutes(5),
            statistic: 'Maximum',
            label: 'ai-dlq',
          }),
        ],
        width: 8,
      }),
      new cloudwatch.GraphWidget({
        title: 'Step Functions — Execuções',
        left: [
          new cloudwatch.Metric({
            namespace: 'AWS/States',
            metricName: 'ExecutionsSucceeded',
            dimensionsMap: { StateMachineName: `aira-${props.environment}-vectorize-asset` },
            period: Duration.minutes(5),
            statistic: 'Sum',
            label: 'vectorize-ok',
          }),
          new cloudwatch.Metric({
            namespace: 'AWS/States',
            metricName: 'ExecutionsFailed',
            dimensionsMap: { StateMachineName: `aira-${props.environment}-vectorize-asset` },
            period: Duration.minutes(5),
            statistic: 'Sum',
            label: 'vectorize-fail',
          }),
        ],
        width: 8,
      })
    );

    // Row 3: Lambda invocations and errors
    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'Lambda — Invocações',
        left: [
          new cloudwatch.Metric({
            namespace: 'AWS/Lambda',
            metricName: 'Invocations',
            dimensionsMap: { FunctionName: `aira_websocket_dispatcher_${props.environment}` },
            period: Duration.minutes(5),
            statistic: 'Sum',
            label: 'ws-dispatcher',
          }),
          new cloudwatch.Metric({
            namespace: 'AWS/Lambda',
            metricName: 'Invocations',
            dimensionsMap: { FunctionName: `aira_ai_document_${props.environment}` },
            period: Duration.minutes(5),
            statistic: 'Sum',
            label: 'ai-document',
          }),
        ],
        width: 8,
      }),
      new cloudwatch.GraphWidget({
        title: 'Lambda — Erros',
        left: [
          new cloudwatch.Metric({
            namespace: 'AWS/Lambda',
            metricName: 'Errors',
            dimensionsMap: { FunctionName: `aira_websocket_dispatcher_${props.environment}` },
            period: Duration.minutes(5),
            statistic: 'Sum',
          }),
          new cloudwatch.Metric({
            namespace: 'AWS/Lambda',
            metricName: 'Errors',
            dimensionsMap: { FunctionName: `aira_ai_document_${props.environment}` },
            period: Duration.minutes(5),
            statistic: 'Sum',
          }),
        ],
        width: 8,
      }),
      new cloudwatch.GraphWidget({
        title: 'RDS — Conexões',
        left: [
          new cloudwatch.Metric({
            namespace: 'AWS/RDS',
            metricName: 'DatabaseConnections',
            dimensionsMap: { DBInstanceIdentifier: `aira-${props.environment}` },
            period: Duration.minutes(5),
            statistic: 'Average',
          }),
        ],
        width: 8,
      })
    );
  }
}
