import { Construct } from 'constructs';
import { CfnOutput } from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as elasticache from 'aws-cdk-lib/aws-elasticache';
import { NagSuppressions } from 'cdk-nag';

export interface ElastiCacheProps {
  environment: string;
  vpc: ec2.IVpc;
}

/**
 * Redis 7 para caching de sessão e dados temporários.
 * Staging: 1 nó t4g.micro. Prod: 2 nós t4g.small com Multi-AZ e failover.
 * Ingress 6379 aberto para a VPC inteira (tasks ECS Fargate nas subnets privadas).
 */
export class ElastiCacheConstruct extends Construct {
  readonly cluster: elasticache.CfnReplicationGroup;
  readonly securityGroup: ec2.SecurityGroup;

  constructor(scope: Construct, id: string, props: ElastiCacheProps) {
    super(scope, id);

    const isProd = props.environment === 'prod';

    this.securityGroup = new ec2.SecurityGroup(this, 'RedisSg', {
      vpc: props.vpc,
      description: `aira-${props.environment} Redis: ingresso 6379 da VPC`,
      allowAllOutbound: false,
    });
    // Tasks ECS Fargate rodam nas subnets privadas da VPC; permite ingresso pelo CIDR da VPC
    this.securityGroup.addIngressRule(
      ec2.Peer.ipv4(props.vpc.vpcCidrBlock),
      ec2.Port.tcp(6379),
      'ECS tasks to Redis'
    );

    const subnetGroup = new elasticache.CfnSubnetGroup(this, 'SubnetGroup', {
      description: `aira-${props.environment} Redis subnet group`,
      subnetIds: props.vpc.privateSubnets.map((s) => s.subnetId),
      cacheSubnetGroupName: `aira-${props.environment}-redis`,
    });

    this.cluster = new elasticache.CfnReplicationGroup(this, 'Redis', {
      replicationGroupDescription: `aira-${props.environment} Redis`,
      numCacheClusters: isProd ? 2 : 1,
      cacheNodeType: isProd ? 'cache.t4g.small' : 'cache.t4g.micro',
      engine: 'redis',
      engineVersion: '7.1',
      cacheSubnetGroupName: subnetGroup.cacheSubnetGroupName,
      securityGroupIds: [this.securityGroup.securityGroupId],
      automaticFailoverEnabled: isProd,
      multiAzEnabled: isProd,
      atRestEncryptionEnabled: true,
      transitEncryptionEnabled: true,
      autoMinorVersionUpgrade: true,
    });

    this.cluster.addDependency(subnetGroup);

    new CfnOutput(this, 'RedisEndpoint', {
      value: this.cluster.attrPrimaryEndPointAddress,
      description: 'Endpoint primário do Redis',
    });
    new CfnOutput(this, 'RedisPort', {
      value: this.cluster.attrPrimaryEndPointPort,
    });

    NagSuppressions.addResourceSuppressions(this.securityGroup, [
      {
        id: 'AwsSolutions-EC23',
        reason: 'Ingresso limitado ao CIDR da VPC; sem acesso público.',
      },
    ]);

    NagSuppressions.addResourceSuppressions(this.cluster, [
      {
        id: 'AwsSolutions-AEC4',
        reason: 'Staging usa nó único para reduzir custo; Multi-AZ é habilitado apenas em produção.',
      },
      {
        id: 'AwsSolutions-AEC5',
        reason: 'Porta padrão 6379 aceitável: acesso restrito ao CIDR da VPC, sem exposição pública, TLS habilitado.',
      },
      {
        id: 'AwsSolutions-AEC6',
        reason: 'Redis AUTH será adicionado no hardening de produção; TLS + restrição por CIDR de VPC mitiga o risco no MVP.',
      },
    ]);
  }
}
