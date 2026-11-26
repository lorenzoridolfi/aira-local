import { Construct } from 'constructs';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import { NagSuppressions } from 'cdk-nag';

export interface NetworkProps {
  environment: string;
}

/**
 * Importa uma VPC EXISTENTE (gerenciada fora deste stack) a partir de variáveis
 * de ambiente. NÃO cria VPC, subnets, NAT, Flow Logs nem VPC Endpoints —
 * esses recursos pertencem a quem gerencia a VPC.
 *
 * Cria apenas os Security Groups por tier (ALB, ECS, RDS), que são do nosso stack.
 *
 * Variáveis de ambiente obrigatórias (erro se ausentes):
 *   - AIRA_VPC_ID
 *   - AIRA_PRIVATE_SUBNET_1_ID  (AZ us-east-1a)
 *   - AIRA_PRIVATE_SUBNET_2_ID  (AZ us-east-1b)
 *   - AIRA_PUBLIC_SUBNET_1_ID   (AZ us-east-1a)
 *   - AIRA_PUBLIC_SUBNET_2_ID   (AZ us-east-1b)
 *   - AIRA_VPC_CIDR             (ex.: 10.0.0.0/16 — usado pelo ingresso do Redis)
 */
export class NetworkConstruct extends Construct {
  readonly vpc: ec2.IVpc;
  readonly albSecurityGroup: ec2.SecurityGroup;
  readonly ecsSecurityGroup: ec2.SecurityGroup;
  readonly rdsSecurityGroup: ec2.SecurityGroup;

  constructor(scope: Construct, id: string, props: NetworkProps) {
    super(scope, id);

    // AZs das subnets importadas, alinhadas por índice com os subnet IDs.
    const availabilityZones = ['us-east-1a', 'us-east-1b'];

    const vpcId = NetworkConstruct.requireEnv('AIRA_VPC_ID');
    const privateSubnet1Id = NetworkConstruct.requireEnv('AIRA_PRIVATE_SUBNET_1_ID');
    const privateSubnet2Id = NetworkConstruct.requireEnv('AIRA_PRIVATE_SUBNET_2_ID');
    const publicSubnet1Id = NetworkConstruct.requireEnv('AIRA_PUBLIC_SUBNET_1_ID');
    const publicSubnet2Id = NetworkConstruct.requireEnv('AIRA_PUBLIC_SUBNET_2_ID');
    const vpcCidrBlock = NetworkConstruct.requireEnv('AIRA_VPC_CIDR');

    this.vpc = ec2.Vpc.fromVpcAttributes(this, 'Vpc', {
      vpcId,
      vpcCidrBlock,
      availabilityZones,
      // Ordem alinhada por índice com availabilityZones: [us-east-1a, us-east-1b]
      privateSubnetIds: [privateSubnet1Id, privateSubnet2Id],
      publicSubnetIds: [publicSubnet1Id, publicSubnet2Id],
    });

    this.albSecurityGroup = new ec2.SecurityGroup(this, 'AlbSg', {
      vpc: this.vpc,
      description: `aira-${props.environment} ALB: permite HTTPS publico`,
      allowAllOutbound: true,
    });
    this.albSecurityGroup.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(443), 'HTTPS publico');

    this.ecsSecurityGroup = new ec2.SecurityGroup(this, 'EcsSg', {
      vpc: this.vpc,
      description: `aira-${props.environment} ECS tasks: recebem so do ALB`,
      allowAllOutbound: true,
    });
    this.ecsSecurityGroup.addIngressRule(this.albSecurityGroup, ec2.Port.allTcp(), 'ALB to ECS');

    this.rdsSecurityGroup = new ec2.SecurityGroup(this, 'RdsSg', {
      vpc: this.vpc,
      description: `aira-${props.environment} RDS: recebe 5432 das SGs das APIs`,
      allowAllOutbound: false,
    });
    this.rdsSecurityGroup.addIngressRule(this.ecsSecurityGroup, ec2.Port.tcp(5432), 'ECS to RDS');

    NagSuppressions.addResourceSuppressions(this.albSecurityGroup, [
      {
        id: 'AwsSolutions-EC23',
        reason: 'ALB precisa aceitar HTTPS 443 de qualquer IP (entrada pública da plataforma).',
      },
    ]);
  }

  /** Lê uma variável de ambiente obrigatória; lança erro claro se ausente/vazia. */
  private static requireEnv(name: string): string {
    const value = process.env[name];
    if (!value || value.trim() === '') {
      throw new Error(
        `Variável de ambiente obrigatória ausente: ${name}. ` +
          `A VPC deve ser importada de uma VPC existente — defina ${name} antes do synth/deploy.`
      );
    }
    return value.trim();
  }
}
