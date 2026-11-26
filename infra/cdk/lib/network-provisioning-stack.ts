import type { Construct } from 'constructs';
import { Aspects, CfnOutput, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as logs from 'aws-cdk-lib/aws-logs';
import { AwsSolutionsChecks, NagSuppressions } from 'cdk-nag';
import { applyCommonTags } from './common-tags';

export interface NetworkProvisioningStackProps extends StackProps {
  environment: 'staging' | 'prod';
  costCenter: string;
  /** CIDR da VPC. Default: 172.18.32.0/24 (valor de AIRA_VPC_CIDR). */
  vpcCidr?: string;
  /** Quantidade de NAT Gateways. Staging usa 1 (custo); prod pode usar 2. */
  natGateways?: number;
  /**
   * Modo local (ministack/cdklocal): pula recursos não emulados pelo emulador —
   * VPC Endpoints (gateway+interface) e Flow Logs. A VPC/subnets/route tables são
   * criadas normalmente para o deploy da plataforma localmente.
   */
  localMode?: boolean;
  enableCdkNag?: boolean;
}

/**
 * Stack que PROVISIONA os recursos de rede do §6 do procedimento
 * (docs/procedimento-rede-vpc.md): VPC, 2 subnets públicas + 2 privadas /26,
 * Internet Gateway, NAT Gateway, route tables, VPC Endpoints e Flow Logs.
 *
 * É INDEPENDENTE da AiraPlatformStack — esta cria a VPC; aquela apenas a importa
 * por ID (via .env). Fluxo: deploy desta stack → copiar os outputs para
 * infra/cdk/.env → deploy da AiraPlatformStack.
 *
 * Não altera nenhum construct existente. Rodar com:
 *   cdk --app "npx ts-node --prefer-ts-exts bin/network.ts" synth|deploy
 */
export class NetworkProvisioningStack extends Stack {
  readonly vpc: ec2.Vpc;

  /**
   * AZs fixas e alinhadas por índice com o NetworkConstruct
   * (availabilityZones = ['us-east-1a', 'us-east-1b']). Sobrescrever aqui torna a
   * síntese determinística (sem lookup de contexto) e garante o alinhamento das
   * subnets _1→us-east-1a / _2→us-east-1b exigido pela importação.
   */
  override get availabilityZones(): string[] {
    return ['us-east-1a', 'us-east-1b'];
  }

  constructor(scope: Construct, id: string, props: NetworkProvisioningStackProps) {
    super(scope, id, props);

    applyCommonTags(this, { environment: props.environment, costCenter: props.costCenter });

    const localMode = props.localMode ?? false;

    // §6.1–§6.5: VPC + DNS, Internet Gateway, subnets, NAT Gateway e route tables.
    // O L2 ec2.Vpc cria todos esses recursos. A ordem [public, private] no
    // subnetConfiguration faz o NetworkBuilder alocar os /26 exatamente como no §5:
    //   public  us-east-1a → 172.18.32.0/26    public  us-east-1b → 172.18.32.64/26
    //   private us-east-1a → 172.18.32.128/26  private us-east-1b → 172.18.32.192/26
    // DNS support + DNS hostnames vêm habilitados por default no L2 Vpc.
    // Em localMode a ministack não emula NAT/EIP; usa subnets isoladas (sem NAT).
    // O import na AiraPlatformStack é por ID, então o tipo de criação é indiferente.
    const privateSubnetType = localMode
      ? ec2.SubnetType.PRIVATE_ISOLATED
      : ec2.SubnetType.PRIVATE_WITH_EGRESS;

    this.vpc = new ec2.Vpc(this, 'AiraVpc', {
      vpcName: `aira-${props.environment}`,
      ipAddresses: ec2.IpAddresses.cidr(props.vpcCidr ?? '172.18.32.0/24'),
      maxAzs: 2,
      natGateways: localMode ? 0 : (props.natGateways ?? 1),
      subnetConfiguration: [
        { name: 'public', subnetType: ec2.SubnetType.PUBLIC, cidrMask: 26 },
        { name: 'private', subnetType: privateSubnetType, cidrMask: 26 },
      ],
      // §6.6: Gateway Endpoint do S3 (gratuito), associado às route tables.
      // Pulado em localMode (ministack não emula AWS::EC2::VPCEndpoint).
      gatewayEndpoints: localMode
        ? undefined
        : { S3: { service: ec2.GatewayVpcEndpointAwsService.S3 } },
    });

    // §6.6: Interface Endpoints. secretsmanager é o crítico — habilita a rotação do
    // secret do RDS (hosted rotation Lambda roda nas subnets privadas). ECR/Logs/STS
    // cobrem os pipelines e o egress de serviços AWS sem depender só do NAT.
    // Pulados em localMode (ministack não emula AWS::EC2::VPCEndpoint).
    if (!localMode) {
      const interfaceEndpoints: Record<string, ec2.InterfaceVpcEndpointAwsService> = {
        SecretsManager: ec2.InterfaceVpcEndpointAwsService.SECRETS_MANAGER,
        EcrApi: ec2.InterfaceVpcEndpointAwsService.ECR,
        EcrDocker: ec2.InterfaceVpcEndpointAwsService.ECR_DOCKER,
        CloudWatchLogs: ec2.InterfaceVpcEndpointAwsService.CLOUDWATCH_LOGS,
        Sts: ec2.InterfaceVpcEndpointAwsService.STS,
      };
      for (const [name, service] of Object.entries(interfaceEndpoints)) {
        this.vpc.addInterfaceEndpoint(name, { service, privateDnsEnabled: true });
      }

      // §6.7: VPC Flow Logs → CloudWatch (retenção 1 mês, alinhado à plataforma).
      const flowLogGroup = new logs.LogGroup(this, 'FlowLogGroup', {
        logGroupName: `/aws/aira/${props.environment}/vpc/flowlogs`,
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: RemovalPolicy.DESTROY,
      });
      this.vpc.addFlowLog('FlowLog', {
        destination: ec2.FlowLogDestination.toCloudWatchLogs(flowLogGroup),
        trafficType: ec2.FlowLogTrafficType.ALL,
      });
    }

    // §7: Outputs prontos para preencher o infra/cdk/.env (respeitando AZ↔índice).
    // publicSubnets/privateSubnets vêm ordenados por AZ: [0]=us-east-1a, [1]=us-east-1b.
    const [publicAz1, publicAz2] = this.vpc.publicSubnets;
    const [privateAz1, privateAz2] = localMode ? this.vpc.isolatedSubnets : this.vpc.privateSubnets;
    if (!publicAz1 || !publicAz2 || !privateAz1 || !privateAz2) {
      throw new Error('Esperadas 2 subnets públicas e 2 privadas (1 por AZ).');
    }

    new CfnOutput(this, 'AIRA_VPC_ID', { value: this.vpc.vpcId });
    new CfnOutput(this, 'AIRA_VPC_CIDR', { value: this.vpc.vpcCidrBlock });
    new CfnOutput(this, 'AIRA_PUBLIC_SUBNET_1_ID', {
      value: publicAz1.subnetId,
      description: 'Subnet pública us-east-1a',
    });
    new CfnOutput(this, 'AIRA_PUBLIC_SUBNET_2_ID', {
      value: publicAz2.subnetId,
      description: 'Subnet pública us-east-1b',
    });
    new CfnOutput(this, 'AIRA_PRIVATE_SUBNET_1_ID', {
      value: privateAz1.subnetId,
      description: 'Subnet privada us-east-1a',
    });
    new CfnOutput(this, 'AIRA_PRIVATE_SUBNET_2_ID', {
      value: privateAz2.subnetId,
      description: 'Subnet privada us-east-1b',
    });

    // A role de Flow Logs criada pelo CDK usa recurso log-stream com sufixo ':*'
    // (necessário: streams são filhos do log group). É escopo restrito ao nosso
    // log group, não wildcard global.
    NagSuppressions.addResourceSuppressions(
      this.vpc,
      [
        {
          id: 'AwsSolutions-IAM5',
          reason:
            'Role de Flow Logs do CDK escreve em log streams sob o nosso log group ' +
            '(arn:.../log-group:NAME:*); o wildcard cobre apenas os streams desse grupo.',
        },
        {
          id: 'AwsSolutions-EC23',
          reason:
            'SGs dos Interface Endpoints aceitam 443 apenas do CIDR da VPC (sem exposição pública).',
        },
        {
          id: 'CdkNagValidationFailure',
          reason:
            'EC23 não consegue avaliar o ingresso porque o CIDR da VPC é um Fn::GetAtt; ' +
            'o acesso é restrito ao CIDR da VPC, validado por inspeção.',
        },
      ],
      true,
    );

    if (props.enableCdkNag ?? true) {
      Aspects.of(this).add(new AwsSolutionsChecks({ verbose: true }));
    }
  }
}
