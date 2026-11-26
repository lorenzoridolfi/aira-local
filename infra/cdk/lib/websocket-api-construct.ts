import * as path from 'path';
import { Construct } from 'constructs';
import { CfnOutput, Duration, RemovalPolicy, Stack } from 'aws-cdk-lib';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as lambdaEvents from 'aws-cdk-lib/aws-lambda-event-sources';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import { NagSuppressions } from 'cdk-nag';

export interface WebSocketApiProps {
  environment: string;
}

/**
 * WebSocket real-time infrastructure: API Gateway, DynamoDB connections table,
 * SQS dispatch queue, and Lambda handlers (authorizer, disconnect, dispatcher).
 */
export class WebSocketApiConstruct extends Construct {
  readonly api: apigwv2.CfnApi;
  readonly stage: apigwv2.CfnStage;
  readonly connectionsTable: dynamodb.Table;
  readonly dispatchQueue: sqs.Queue;
  readonly dispatchDlq: sqs.Queue;

  constructor(scope: Construct, id: string, props: WebSocketApiProps) {
    super(scope, id);

    const { region } = Stack.of(this);
    const lambdasDir = path.join(__dirname, '..', '..', 'lambdas');

    // ── DynamoDB: connections table ──────────────────────────────────────────

    this.connectionsTable = new dynamodb.Table(this, 'ConnectionsTable', {
      tableName: `aira-ws-connections-${props.environment}`,
      partitionKey: { name: 'connection_id', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'ttl',
      removalPolicy: RemovalPolicy.DESTROY,
      pointInTimeRecovery: false,
    });

    this.connectionsTable.addGlobalSecondaryIndex({
      indexName: 'tenant-user-index',
      partitionKey: { name: 'tenant_id', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'user_id', type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // ── SQS: dispatch queue ──────────────────────────────────────────────────

    this.dispatchDlq = new sqs.Queue(this, 'DispatchDlq', {
      queueName: `sqs-websocket-dispatch-${props.environment}-dlq`,
      retentionPeriod: Duration.days(14),
    });

    this.dispatchQueue = new sqs.Queue(this, 'DispatchQueue', {
      queueName: `sqs-websocket-dispatch-${props.environment}`,
      visibilityTimeout: Duration.seconds(30),
      retentionPeriod: Duration.days(4),
      deadLetterQueue: { queue: this.dispatchDlq, maxReceiveCount: 3 },
    });

    for (const queue of [this.dispatchQueue, this.dispatchDlq]) {
      queue.addToResourcePolicy(
        new iam.PolicyStatement({
          effect: iam.Effect.DENY,
          principals: [new iam.AnyPrincipal()],
          actions: ['sqs:*'],
          resources: [queue.queueArn],
          conditions: { Bool: { 'aws:SecureTransport': 'false' } },
        }),
      );
    }

    // ── API Gateway WebSocket ────────────────────────────────────────────────

    this.api = new apigwv2.CfnApi(this, 'Api', {
      name: `aira-${props.environment}-ws-api`,
      protocolType: 'WEBSOCKET',
      routeSelectionExpression: '$request.body.action',
    });

    // ── Lambda: Authorizer ───────────────────────────────────────────────────

    const authorizerFn = new lambda.Function(this, 'AuthorizerFn', {
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      functionName: `aira_websocket_authorizer_${props.environment}`,
      handler: 'index.handler',
      code: lambda.Code.fromAsset(path.join(lambdasDir, 'websocket-authorizer')),
      timeout: Duration.seconds(10),
      environment: {
        WEBSOCKET_CONNECTIONS_TABLE: this.connectionsTable.tableName,
      },
    });

    this.connectionsTable.grantWriteData(authorizerFn);

    const authorizerIntegration = new apigwv2.CfnIntegration(this, 'AuthorizerIntegration', {
      apiId: this.api.ref,
      integrationType: 'AWS_PROXY',
      integrationUri: `arn:aws:apigateway:${region}:lambda:path/2015-03-31/functions/${authorizerFn.functionArn}/invocations`,
    });

    const authorizer = new apigwv2.CfnAuthorizer(this, 'Authorizer', {
      apiId: this.api.ref,
      name: 'JwtAuthorizer',
      authorizerType: 'REQUEST',
      authorizerUri: `arn:aws:apigateway:${region}:lambda:path/2015-03-31/functions/${authorizerFn.functionArn}/invocations`,
      identitySource: ['route.request.querystring.token'],
    });

    authorizerFn.addPermission('ApiGwInvoke', {
      principal: new iam.ServicePrincipal('apigateway.amazonaws.com'),
      sourceArn: `arn:aws:execute-api:${region}:${Stack.of(this).account}:${this.api.ref}/*`,
    });

    // ── Lambda: Disconnect ───────────────────────────────────────────────────

    const disconnectFn = new lambda.Function(this, 'DisconnectFn', {
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      functionName: `aira_websocket_disconnect_${props.environment}`,
      handler: 'index.handler',
      code: lambda.Code.fromAsset(path.join(lambdasDir, 'websocket-disconnect')),
      timeout: Duration.seconds(5),
      environment: {
        WEBSOCKET_CONNECTIONS_TABLE: this.connectionsTable.tableName,
      },
    });

    this.connectionsTable.grantWriteData(disconnectFn);

    disconnectFn.addPermission('ApiGwInvoke', {
      principal: new iam.ServicePrincipal('apigateway.amazonaws.com'),
      sourceArn: `arn:aws:execute-api:${region}:${Stack.of(this).account}:${this.api.ref}/*`,
    });

    const disconnectIntegration = new apigwv2.CfnIntegration(this, 'DisconnectIntegration', {
      apiId: this.api.ref,
      integrationType: 'AWS_PROXY',
      integrationUri: `arn:aws:apigateway:${region}:lambda:path/2015-03-31/functions/${disconnectFn.functionArn}/invocations`,
    });

    // ── Lambda: Dispatcher ───────────────────────────────────────────────────

    const wsEndpoint = `https://${this.api.ref}.execute-api.${region}.amazonaws.com/ws`;

    const dispatcherFn = new lambda.Function(this, 'DispatcherFn', {
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      functionName: `aira_websocket_dispatcher_${props.environment}`,
      handler: 'index.handler',
      code: lambda.Code.fromAsset(path.join(lambdasDir, 'websocket-dispatcher')),
      timeout: Duration.seconds(30),
      environment: {
        WEBSOCKET_CONNECTIONS_TABLE: this.connectionsTable.tableName,
        WEBSOCKET_API_ENDPOINT: wsEndpoint,
      },
    });

    this.connectionsTable.grantReadWriteData(dispatcherFn);

    dispatcherFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['execute-api:ManageConnections'],
        resources: [`arn:aws:execute-api:${region}:${Stack.of(this).account}:${this.api.ref}/ws/*`],
      }),
    );

    dispatcherFn.addEventSource(
      new lambdaEvents.SqsEventSource(this.dispatchQueue, { batchSize: 10 }),
    );

    // ── Routes ───────────────────────────────────────────────────────────────

    new apigwv2.CfnRoute(this, 'ConnectRoute', {
      apiId: this.api.ref,
      routeKey: '$connect',
      authorizationType: 'CUSTOM',
      authorizerId: authorizer.ref,
      target: `integrations/${authorizerIntegration.ref}`,
    });

    new apigwv2.CfnRoute(this, 'DisconnectRoute', {
      apiId: this.api.ref,
      routeKey: '$disconnect',
      authorizationType: 'NONE',
      target: `integrations/${disconnectIntegration.ref}`,
    });

    const defaultIntegration = new apigwv2.CfnIntegration(this, 'DefaultMock', {
      apiId: this.api.ref,
      integrationType: 'MOCK',
      requestTemplates: { '200': '{"statusCode":200}' },
      templateSelectionExpression: '200',
    });

    new apigwv2.CfnRoute(this, 'DefaultRoute', {
      apiId: this.api.ref,
      routeKey: '$default',
      authorizationType: 'NONE',
      target: `integrations/${defaultIntegration.ref}`,
    });

    // ── Stage + Logging ──────────────────────────────────────────────────────

    const accessLogs = new logs.LogGroup(this, 'AccessLogs', {
      logGroupName: `/aws/aira/${props.environment}/ws-api-access`,
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    this.stage = new apigwv2.CfnStage(this, 'Stage', {
      apiId: this.api.ref,
      stageName: 'ws',
      autoDeploy: true,
      defaultRouteSettings: {
        loggingLevel: 'INFO',
        dataTraceEnabled: false,
        detailedMetricsEnabled: true,
      },
      accessLogSettings: {
        destinationArn: accessLogs.logGroupArn,
        // format é obrigatório junto do destinationArn (a API rejeita só com o ARN).
        format: JSON.stringify({
          requestId: '$context.requestId',
          ip: '$context.identity.sourceIp',
          requestTime: '$context.requestTime',
          routeKey: '$context.routeKey',
          status: '$context.status',
        }),
      },
    });

    // ── Nag Suppressions ─────────────────────────────────────────────────────

    NagSuppressions.addResourceSuppressions(this.node.findChild('DefaultRoute'), [
      {
        id: 'AwsSolutions-APIG4',
        reason: 'Default route is a noop MOCK — no data exposed without prior $connect auth.',
      },
    ]);

    NagSuppressions.addResourceSuppressions(this.node.findChild('DisconnectRoute'), [
      {
        id: 'AwsSolutions-APIG4',
        reason: 'Disconnect only removes connection record; client already authenticated on $connect.',
      },
    ]);

    NagSuppressions.addResourceSuppressions(this.stage, [
      {
        id: 'AwsSolutions-APIG1',
        reason: 'False positive: accessLogSettings configured on CfnStage (L1); cdk-nag does not detect L1 config.',
      },
    ]);

    for (const fn of [authorizerFn, disconnectFn, dispatcherFn]) {
      NagSuppressions.addResourceSuppressions(fn, [
        {
          id: 'AwsSolutions-L1',
          reason: 'NODEJS_22_X is the latest runtime; cdk-nag does not recognize it yet.',
        },
      ]);

      NagSuppressions.addResourceSuppressions(
        fn.role!,
        [
          {
            id: 'AwsSolutions-IAM4',
            reason: 'AWSLambdaBasicExecutionRole is required for CloudWatch Logs.',
            appliesTo: ['Policy::arn:<AWS::Partition>:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole'],
          },
          {
            id: 'AwsSolutions-IAM5',
            reason: 'Wildcards generated by CDK grantReadWriteData/grantWriteData; scoped to connections table.',
            appliesTo: [{ regex: '/^Resource::.+\\.Arn>\\/\\*/' }],
          },
        ],
        true,
      );
    }

    // ── Outputs ──────────────────────────────────────────────────────────────

    new CfnOutput(this, 'WebSocketUrl', {
      value: `wss://${this.api.ref}.execute-api.${region}.amazonaws.com/ws`,
      description: 'WebSocket URL for real-time events',
    });

    new CfnOutput(this, 'WebSocketApiId', {
      value: this.api.ref,
    });

    new CfnOutput(this, 'DispatchQueueUrl', {
      value: this.dispatchQueue.queueUrl,
      description: 'SQS queue URL for dispatching WebSocket events',
    });
  }

  get apiId(): string {
    return this.api.ref;
  }
}
