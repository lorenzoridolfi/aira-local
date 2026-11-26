import { Construct } from 'constructs';
import { Duration, RemovalPolicy } from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as rds from 'aws-cdk-lib/aws-rds';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import { NagSuppressions } from 'cdk-nag';

export interface RdsProps {
  environment: string;
  vpc: ec2.IVpc;
  securityGroup: ec2.ISecurityGroup;
  instanceType?: ec2.InstanceType;
  multiAz?: boolean;
  deletionProtection?: boolean;
  allocatedStorage?: number;
}

/**
 * Postgres 16 Multi-AZ com secret gerado (rotação 30d), PI habilitado,
 * backup 7d, logs Postgres habilitados e extensões pgcrypto + uuid-ossp
 * aplicadas via migration (não aqui).
 */
export class RdsConstruct extends Construct {
  readonly instance: rds.DatabaseInstance;
  readonly secret: secretsmanager.ISecret;

  constructor(scope: Construct, id: string, props: RdsProps) {
    super(scope, id);

    const credentials = rds.Credentials.fromGeneratedSecret('aira_admin', {
      secretName: `aira/${props.environment}/rds/master`,
    });

    const multiAz = props.multiAz ?? true;

    this.instance = new rds.DatabaseInstance(this, 'Instance', {
      engine: rds.DatabaseInstanceEngine.postgres({ version: rds.PostgresEngineVersion.VER_16_12 }),
      instanceType:
        props.instanceType ?? ec2.InstanceType.of(ec2.InstanceClass.T4G, ec2.InstanceSize.MEDIUM),
      allocatedStorage: props.allocatedStorage ?? 100,
      maxAllocatedStorage: (props.allocatedStorage ?? 100) * 4,
      storageEncrypted: true,
      vpc: props.vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      securityGroups: [props.securityGroup],
      credentials,
      databaseName: 'aira',
      multiAz,
      backupRetention: Duration.days(7),
      preferredBackupWindow: '03:00-04:00',
      preferredMaintenanceWindow: 'mon:04:00-mon:05:00',
      deletionProtection: props.deletionProtection ?? true,
      autoMinorVersionUpgrade: true,
      enablePerformanceInsights: true,
      performanceInsightRetention: rds.PerformanceInsightRetention.DEFAULT,
      monitoringInterval: Duration.seconds(60),
      cloudwatchLogsExports: ['postgresql'],
      instanceIdentifier: `aira-${props.environment}`,
      removalPolicy: RemovalPolicy.SNAPSHOT,
    });

    if (this.instance.secret) {
      this.instance.secret.addRotationSchedule('Rotation', {
        automaticallyAfter: Duration.days(30),
        hostedRotation: secretsmanager.HostedRotation.postgreSqlSingleUser({
          // Nome explícito e curto: o auto-gerado pelo CDK estoura o limite de 64
          // chars do Lambda (path RdsInstanceSecretAttachmentRotation...-Lambda).
          functionName: `aira-${props.environment}-rds-rotation`,
          vpc: props.vpc,
          vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
        }),
      });
    }

    this.secret = this.instance.secret!;

    const suppressions = [
      {
        id: 'AwsSolutions-RDS11',
        reason:
          'Port default 5432 preservado — trocar porta não é defesa efetiva contra atacantes direcionados e complica connection strings em todos os apps.',
      },
    ];

    // Single-AZ é intencional quando multiAz=false (ex.: staging, para reduzir
    // custo). Prod usa Multi-AZ (multiAz=true) e a regra nem dispara. Sem esta
    // supressão, o cdk-nag trata RDS3 como Error e quebra o `synth`.
    if (!multiAz) {
      suppressions.push({
        id: 'AwsSolutions-RDS3',
        reason:
          'Single-AZ intencional neste ambiente (sem requisito de alta disponibilidade); ' +
          'Multi-AZ é habilitado em produção via multiAz=true.',
      });
    }

    NagSuppressions.addResourceSuppressions(this.instance, suppressions);

    // Enhanced Monitoring (monitoringInterval) faz o CDK criar uma IAM role anexando a
    // managed policy oficial da AWS AmazonRDSEnhancedMonitoringRole. O cdk-nag bloqueia
    // managed policies (IAM4) por padrão; aqui é a policy gerenciada pela AWS específica
    // para esse fim. Suprimimos apenas ela; applyToChildren alcança a role-filha da instância.
    NagSuppressions.addResourceSuppressions(
      this.instance,
      [
        {
          id: 'AwsSolutions-IAM4',
          reason:
            'Role de Enhanced Monitoring do RDS usa a managed policy oficial da AWS ' +
            '(AmazonRDSEnhancedMonitoringRole), exigida pelo serviço para esse recurso.',
          appliesTo: [
            'Policy::arn:<AWS::Partition>:iam::aws:policy/service-role/AmazonRDSEnhancedMonitoringRole',
          ],
        },
      ],
      true,
    );
  }
}
