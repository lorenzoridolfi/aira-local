import { Construct } from 'constructs';
import { CfnOutput, Duration, RemovalPolicy, Stack } from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import type * as ecr from 'aws-cdk-lib/aws-ecr';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import type * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import { NagSuppressions } from 'cdk-nag';

export interface EcsProps {
  environment: 'staging' | 'prod';
  vpc: ec2.IVpc;
  /** SG dos ALBs internet-facing (de NetworkConstruct). */
  albSecurityGroup: ec2.ISecurityGroup;
  /** SG das tasks ECS — recebe do ALB e tem acesso ao RDS (de NetworkConstruct). */
  serviceSecurityGroup: ec2.ISecurityGroup;
  /** Repositórios ECR por serviço (api-gateway, api-app, api-auth, api-personas, frontend). */
  repositories: Record<string, ecr.IRepository>;
  /** Secret consolidado de config (AWS_SECRET_NAME); task role recebe leitura. */
  appConfigSecret: secretsmanager.ISecret;
  /** Task role compartilhada pelos 5 serviços (S3 docs + SQS + Secrets). */
  taskRole: iam.IRole;
  /** Cert ACM para listener :443. Sem ele, os ALBs usam :80 (ex.: ministack/staging). */
  certificateArn?: string;
  /**
   * Modo local (ministack): a CloudFormation da ministack não suporta
   * AWS::ElasticLoadBalancingV2::*; pula a criação dos ALBs/listeners/target groups.
   * Os serviços Fargate são criados sem load balancer (validação de control-plane).
   */
  localMode?: boolean;
}

/** Definição de cada serviço, espelhando o trace dev (porta/repo). */
interface ServiceDef {
  key: string;
  repo: string;
  port: number;
  health: string;
  /** Path patterns no ALB de API; ausente = front (ALB próprio). */
  apiPaths?: string[];
  priority?: number;
}

const SERVICES: ServiceDef[] = [
  { key: 'front', repo: 'frontend', port: 80, health: '/' },
  { key: 'api-app', repo: 'api-app', port: 3001, health: '/health', apiPaths: ['/api/app', '/api/app/*'], priority: 10 },
  { key: 'api-personas', repo: 'api-personas', port: 5802, health: '/health', apiPaths: ['/api/personas', '/api/personas/*'], priority: 20 },
  { key: 'api-auth', repo: 'api-auth', port: 3002, health: '/health', apiPaths: ['/api/auth', '/api/auth/*'], priority: 30 },
  { key: 'api-gateway', repo: 'api-gateway', port: 3000, health: '/health', apiPaths: ['/api', '/api/*'], priority: 40 },
];

/**
 * Computação em ECS Fargate, espelhando a conta aira-* (trace §3.1/3.2):
 * cluster com 5 serviços (front + 4 APIs), task role + execution role
 * compartilhadas, e DOIS ALBs internet-facing — um para o front e um para a API
 * com roteamento por path (`/api/app*`,`/api/personas*`,`/api/auth*`,`/api/*`).
 *
 * ⚠️ O roteamento direto a app/auth/personas reproduz o desenho atual do dev
 * (gateway contornável — ver trace §6.6). Decisão consciente: espelhar o real.
 */
export class EcsConstruct extends Construct {
  readonly cluster: ecs.Cluster;
  readonly executionRole: iam.Role;
  readonly albFrontDnsName: string;
  readonly albApiDnsName: string;
  /** Nome lógico → nome do ECS Service (para o pipeline fazer update-service). */
  readonly serviceNames: Record<string, string>;

  constructor(scope: Construct, id: string, props: EcsProps) {
    super(scope, id);

    const env = props.environment;

    this.cluster = new ecs.Cluster(this, 'Cluster', {
      clusterName: `aira-${env}`,
      vpc: props.vpc,
      containerInsights: true,
    });

    // Execution role única compartilhada (equivalente ao AiraExecutionRoleMVP):
    // pull de ECR + logs + injeção de secrets no boot. Grants de pull/secret
    // acumulam nesta role conforme cada task def é montada.
    this.executionRole = new iam.Role(this, 'ExecutionRole', {
      roleName: `aira-ecs-exec-${env}`,
      assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AmazonECSTaskExecutionRolePolicy'),
      ],
    });
    props.appConfigSecret.grantRead(this.executionRole);

    // ── ALBs (reusam o albSecurityGroup; :80 por padrão, :443 com cert) ─────────
    // Em localMode (ministack) os ALBs são pulados — a CFN do emulador não suporta
    // AWS::ElasticLoadBalancingV2::*. Os serviços são criados sem load balancer.
    const localMode = props.localMode ?? false;
    const httpsEnabled = Boolean(props.certificateArn);
    const albLB: elbv2.ApplicationLoadBalancer[] = [];
    let frontListener: elbv2.ApplicationListener | undefined;
    let apiListener: elbv2.ApplicationListener | undefined;

    if (localMode) {
      this.albFrontDnsName = 'ministack-local (ALB nao emulado)';
      this.albApiDnsName = 'ministack-local (ALB nao emulado)';
    } else {
      const albFront = new elbv2.ApplicationLoadBalancer(this, 'AlbFront', {
        loadBalancerName: `aira-${env}-front`,
        vpc: props.vpc,
        internetFacing: true,
        securityGroup: props.albSecurityGroup,
        vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
      });
      const albApi = new elbv2.ApplicationLoadBalancer(this, 'AlbApi', {
        loadBalancerName: `aira-${env}-api`,
        vpc: props.vpc,
        internetFacing: true,
        securityGroup: props.albSecurityGroup,
        vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
      });
      albLB.push(albFront, albApi);
      this.albFrontDnsName = albFront.loadBalancerDnsName;
      this.albApiDnsName = albApi.loadBalancerDnsName;

      // O albSecurityGroup (NetworkConstruct) já libera 443; adiciona 80 para o
      // caminho sem cert (staging).
      if (!httpsEnabled) {
        props.albSecurityGroup.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(80), 'HTTP publico (sem cert)');
      }

      const listenerProps = httpsEnabled
        ? { port: 443, certificates: [elbv2.ListenerCertificate.fromArn(props.certificateArn!)] }
        : { port: 80 };

      frontListener = albFront.addListener('FrontListener', listenerProps);
      apiListener = albApi.addListener('ApiListener', {
        ...listenerProps,
        defaultAction: elbv2.ListenerAction.fixedResponse(404, {
          contentType: 'text/plain',
          messageBody: 'Not Found',
        }),
      });
    }

    this.serviceNames = {};

    // ── Serviços ────────────────────────────────────────────────────────────────
    for (const def of SERVICES) {
      const repo = props.repositories[def.repo];
      if (!repo) {
        throw new Error(`EcsConstruct: repositório ECR ausente para "${def.repo}"`);
      }

      const logGroup = new logs.LogGroup(this, `Logs-${def.key}`, {
        logGroupName: `/aira/${env}/${def.key}`,
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: RemovalPolicy.DESTROY,
      });

      const taskDef = new ecs.FargateTaskDefinition(this, `TaskDef-${def.key}`, {
        family: `aira-${env}-${def.key}`,
        cpu: 256,
        memoryLimitMiB: 512,
        taskRole: props.taskRole,
        executionRole: this.executionRole,
      });

      // api-auth recebe estes campos via ECS secrets (como no dev real); os demais
      // leem tudo do secret em runtime via AWS_SECRET_NAME.
      const secrets: Record<string, ecs.Secret> =
        def.key === 'api-auth'
          ? {
              GOOGLE_CLIENT_ID: ecs.Secret.fromSecretsManager(props.appConfigSecret, 'GOOGLE_CLIENT_ID'),
              SES_SMTP_USER: ecs.Secret.fromSecretsManager(props.appConfigSecret, 'SES_SMTP_USER'),
              SES_SMTP_PASS: ecs.Secret.fromSecretsManager(props.appConfigSecret, 'SES_SMTP_PASS'),
            }
          : {};

      taskDef.addContainer(def.key, {
        containerName: def.key,
        image: ecs.ContainerImage.fromEcrRepository(repo, 'latest'),
        logging: ecs.LogDrivers.awsLogs({ streamPrefix: def.key, logGroup }),
        environment: {
          AWS_SECRET_NAME: props.appConfigSecret.secretName,
          AWS_REGION: Stack.of(this).region,
          NODE_ENV: env === 'prod' ? 'production' : 'staging',
        },
        secrets,
        portMappings: [{ containerPort: def.port }],
      });

      NagSuppressions.addResourceSuppressions(taskDef, [
        {
          id: 'AwsSolutions-ECS2',
          reason:
            'Apenas configuração não-sensível por env (AWS_SECRET_NAME, AWS_REGION, NODE_ENV). ' +
            'Todo segredo é carregado em runtime do Secrets Manager (AWS_SECRET_NAME) ou injetado ' +
            'via ECS secrets (api-auth). Espelha o padrão da conta real.',
        },
      ]);

      const service = new ecs.FargateService(this, `Service-${def.key}`, {
        serviceName: `aira-${env}-${def.key}`,
        cluster: this.cluster,
        taskDefinition: taskDef,
        desiredCount: 1,
        assignPublicIp: false,
        securityGroups: [props.serviceSecurityGroup],
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
        minHealthyPercent: 100,
        maxHealthyPercent: 200,
        circuitBreaker: { rollback: true },
      });
      this.serviceNames[def.key] = service.serviceName;

      // Sem ALB em localMode (ministack): serviços ficam sem load balancer.
      if (localMode) continue;

      const target = service.loadBalancerTarget({ containerName: def.key, containerPort: def.port });

      if (def.apiPaths) {
        apiListener!.addTargets(`Tg-${def.key}`, {
          targetGroupName: `aira-${env}-${def.key}`.slice(0, 32),
          port: def.port,
          protocol: elbv2.ApplicationProtocol.HTTP,
          targets: [target],
          priority: def.priority,
          conditions: [elbv2.ListenerCondition.pathPatterns(def.apiPaths)],
          healthCheck: { path: def.health, healthyHttpCodes: '200-399' },
          deregistrationDelay: Duration.seconds(30),
        });
      } else {
        // front → ALB de front (default)
        frontListener!.addTargets(`Tg-${def.key}`, {
          targetGroupName: `aira-${env}-front`.slice(0, 32),
          port: def.port,
          protocol: elbv2.ApplicationProtocol.HTTP,
          targets: [target],
          healthCheck: { path: def.health, healthyHttpCodes: '200-399' },
          deregistrationDelay: Duration.seconds(30),
        });
      }
    }

    // ── Outputs ──────────────────────────────────────────────────────────────
    new CfnOutput(this, 'ClusterName', { value: this.cluster.clusterName });
    new CfnOutput(this, 'AlbFrontDns', { value: this.albFrontDnsName, description: 'DNS do ALB do front' });
    new CfnOutput(this, 'AlbApiDns', { value: this.albApiDnsName, description: 'DNS do ALB da API (gateway/app/auth/personas)' });

    // ── cdk-nag ────────────────────────────────────────────────────────────────
    NagSuppressions.addResourceSuppressions(
      this.executionRole,
      [
        {
          id: 'AwsSolutions-IAM4',
          reason: 'Execution role usa a managed policy oficial AmazonECSTaskExecutionRolePolicy (pull ECR + logs).',
          appliesTo: ['Policy::arn:<AWS::Partition>:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy'],
        },
        {
          id: 'AwsSolutions-IAM5',
          reason: 'Grants de pull de ECR e leitura de secret geram wildcards de objeto/versão escopados ao recurso.',
        },
      ],
      true,
    );
    if (albLB.length > 0) {
      NagSuppressions.addResourceSuppressions(albLB, [
        {
          id: 'AwsSolutions-ELB2',
          reason: 'Access logs do ALB não habilitados em staging/local; serão ativados em produção com bucket dedicado.',
        },
      ]);
    }
  }
}
