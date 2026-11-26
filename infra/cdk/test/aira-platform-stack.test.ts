import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { AiraPlatformStack } from '../lib/aira-platform-stack';

// A VPC é importada de uma VPC existente via env vars (NetworkConstruct).
// Definidas antes de instanciar o stack, senão o synth lança erro proposital.
process.env.AIRA_VPC_ID = 'vpc-05944af3b3a064db7';
process.env.AIRA_PRIVATE_SUBNET_1_ID = 'subnet-0d460c6b6a2e2a3b5';
process.env.AIRA_PRIVATE_SUBNET_2_ID = 'subnet-0f5d54dd7c3216183';
process.env.AIRA_PUBLIC_SUBNET_1_ID = 'subnet-009c029bab79ef8ae';
process.env.AIRA_PUBLIC_SUBNET_2_ID = 'subnet-0d7bfa700815eb92d';
process.env.AIRA_VPC_CIDR = '10.0.0.0/16';

describe('AiraPlatformStack', () => {
  const app = new App();
  const stack = new AiraPlatformStack(app, 'TestStack', {
    env: { account: '000000000000', region: 'us-east-1' },
    environment: 'staging',
    costCenter: 'platform-staging',
    enableCdkNag: false,
  });
  const template = Template.fromStack(stack);

  it('importa VPC existente (não cria VPC, subnets nem NAT)', () => {
    template.resourceCountIs('AWS::EC2::VPC', 0);
    template.resourceCountIs('AWS::EC2::Subnet', 0);
    template.resourceCountIs('AWS::EC2::NatGateway', 0);
  });

  it('aponta o Redis para as subnets privadas importadas', () => {
    template.hasResourceProperties('AWS::ElastiCache::SubnetGroup', {
      SubnetIds: ['subnet-0d460c6b6a2e2a3b5', 'subnet-0f5d54dd7c3216183'],
    });
  });

  it('provisiona RDS Postgres Multi-AZ com encryption', () => {
    template.hasResourceProperties('AWS::RDS::DBInstance', {
      Engine: 'postgres',
      MultiAZ: true,
      StorageEncrypted: true,
      BackupRetentionPeriod: 7,
      DeletionProtection: true,
    });
  });

  it('provisiona buckets S3 com BlockPublicAccess total', () => {
    // S3BucketsConstruct: access-logs, assets, exports, backups (4)
    // DocumentsBucketConstruct: documents (1)
    // Front migrado para ECS (sem bucket web/CloudFront)
    // PipelineConstruct: não instanciado (githubConnectionArn omitido no teste)
    template.resourceCountIs('AWS::S3::Bucket', 5);
    template.allResourcesProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    });
  });

  it('provisiona filas SQS + DLQs', () => {
    // SqsConstruct: events + ai (2 + 2 DLQs) · WsApiConstruct: dispatch (1 + 1 DLQ)
    template.resourceCountIs('AWS::SQS::Queue', 6);
  });

  it('provisiona repositórios ECR para todos os serviços', () => {
    // api-gateway, api-app, api-auth, api-personas, frontend
    template.resourceCountIs('AWS::ECR::Repository', 5);
    template.hasResourceProperties('AWS::ECR::Repository', {
      ImageScanningConfiguration: { ScanOnPush: true },
    });
  });

  it('provisiona a função Lambda aira_ai_document', () => {
    // Total inclui: ai-document, ws authorizer/dispatcher/disconnect, 3 RAG lambdas,
    // rotação do RDS, BucketNotificationsHandler (interna do CDK) e custom resources.
    template.resourceCountIs('AWS::Lambda::Function', 10);
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'aira_ai_document_staging',
    });
  });

  it('provisiona três state machines Step Functions', () => {
    template.resourceCountIs('AWS::StepFunctions::StateMachine', 3);
    template.hasResourceProperties('AWS::StepFunctions::StateMachine', {
      StateMachineName: 'aira-staging-vectorize-asset',
    });
  });

  it('não provisiona CloudFront (front migrado para ECS)', () => {
    template.resourceCountIs('AWS::CloudFront::Distribution', 0);
  });

  it('provisiona cluster ECS com 5 serviços Fargate', () => {
    template.resourceCountIs('AWS::ECS::Cluster', 1);
    template.resourceCountIs('AWS::ECS::Service', 5);
    template.resourceCountIs('AWS::ECS::TaskDefinition', 5);
    template.hasResourceProperties('AWS::ECS::TaskDefinition', {
      RequiresCompatibilities: ['FARGATE'],
      Cpu: '256',
      Memory: '512',
    });
  });

  it('provisiona 2 ALBs internet-facing (front + API)', () => {
    template.resourceCountIs('AWS::ElasticLoadBalancingV2::LoadBalancer', 2);
    template.allResourcesProperties('AWS::ElasticLoadBalancingV2::LoadBalancer', {
      Scheme: 'internet-facing',
    });
  });

  it('roteia /api/app* direto ao serviço (espelha a conta real)', () => {
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
      Conditions: [
        {
          Field: 'path-pattern',
          PathPatternConfig: { Values: ['/api/app', '/api/app/*'] },
        },
      ],
    });
  });

  it('provisiona WebSocket API Gateway', () => {
    template.hasResourceProperties('AWS::ApiGatewayV2::Api', {
      ProtocolType: 'WEBSOCKET',
      Name: 'aira-staging-ws-api',
    });
  });

  it('provisiona os secrets no Secrets Manager', () => {
    template.hasResourceProperties('AWS::SecretsManager::Secret', {
      Name: 'aira/staging/anthropic-api-key',
    });
    template.hasResourceProperties('AWS::SecretsManager::Secret', {
      Name: 'aira/staging/app/jwt-secret',
    });
  });

  it('provisiona ElastiCache Redis com encryption', () => {
    template.hasResourceProperties('AWS::ElastiCache::ReplicationGroup', {
      Engine: 'redis',
      AtRestEncryptionEnabled: true,
      TransitEncryptionEnabled: true,
    });
  });

  it('provisiona SES ConfigurationSet', () => {
    template.hasResourceProperties('AWS::SES::ConfigurationSet', {
      Name: 'aira-staging-ses',
    });
  });

  it('provisiona CloudWatch Dashboard', () => {
    template.hasResourceProperties('AWS::CloudWatch::Dashboard', {
      DashboardName: 'aira-staging-overview',
    });
  });

  it('aplica tags obrigatórias em recursos taggáveis', () => {
    const queues = template.findResources('AWS::SQS::Queue');
    const anyQueue = Object.values(queues)[0] as {
      Properties: { Tags: Array<{ Key: string; Value: string }> };
    };
    const tagMap = Object.fromEntries(anyQueue.Properties.Tags.map((t) => [t.Key, t.Value]));
    expect(tagMap).toMatchObject({
      Project: 'aira',
      Environment: 'staging',
      ManagedBy: 'cdk',
      CostCenter: 'platform-staging',
    });
  });
});
