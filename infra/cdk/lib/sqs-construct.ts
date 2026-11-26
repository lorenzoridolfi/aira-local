import { Construct } from 'constructs';
import { Duration } from 'aws-cdk-lib';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cwActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as iam from 'aws-cdk-lib/aws-iam';
import type * as sns from 'aws-cdk-lib/aws-sns';
import * as sqs from 'aws-cdk-lib/aws-sqs';

export interface SqsProps {
  environment: string;
  alarmTopic?: sns.ITopic;
}

/**
 * Duas filas com DLQ dedicada: eventos de domínio e IA (visibility 120s).
 * Cada DLQ dispara alarme CloudWatch no primeiro item.
 * Todas as filas exigem SecureTransport (TLS) via resource policy.
 */
export class SqsConstruct extends Construct {
  readonly events: sqs.Queue;
  readonly ai: sqs.Queue;
  readonly dlqs: Record<'events' | 'ai', sqs.Queue>;

  constructor(scope: Construct, id: string, props: SqsProps) {
    super(scope, id);

    this.dlqs = {
      events: this.createQueue('EventsDlq', `sqs-events-${props.environment}-dlq`, {
        retentionPeriod: Duration.days(14),
      }),
      ai: this.createQueue('AiDlq', `sqs-ai-${props.environment}-dlq`, {
        retentionPeriod: Duration.days(14),
      }),
    };

    this.events = this.createQueue('Events', `sqs-events-${props.environment}`, {
      visibilityTimeout: Duration.seconds(30),
      retentionPeriod: Duration.days(4),
      deadLetterQueue: { queue: this.dlqs.events, maxReceiveCount: 3 },
    });

    this.ai = this.createQueue('Ai', `sqs-ai-${props.environment}`, {
      visibilityTimeout: Duration.seconds(120),
      retentionPeriod: Duration.days(4),
      deadLetterQueue: { queue: this.dlqs.ai, maxReceiveCount: 3 },
    });

    if (props.alarmTopic) {
      for (const [name, dlq] of Object.entries(this.dlqs)) {
        const alarm = new cloudwatch.Alarm(this, `${name}DlqAlarm`, {
          alarmName: `aira-${props.environment}-sqs-${name}-dlq`,
          metric: dlq.metricApproximateNumberOfMessagesVisible(),
          threshold: 0,
          comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
          evaluationPeriods: 1,
        });
        alarm.addAlarmAction(new cwActions.SnsAction(props.alarmTopic));
      }
    }
  }

  private createQueue(id: string, queueName: string, props: sqs.QueueProps): sqs.Queue {
    const queue = new sqs.Queue(this, id, { queueName, ...props });

    queue.addToResourcePolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.DENY,
        principals: [new iam.AnyPrincipal()],
        actions: ['sqs:*'],
        resources: [queue.queueArn],
        conditions: { Bool: { 'aws:SecureTransport': 'false' } },
      })
    );

    return queue;
  }
}
