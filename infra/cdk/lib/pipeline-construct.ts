import { Construct } from 'constructs';
import { RemovalPolicy, Stack } from 'aws-cdk-lib';
import * as codebuild from 'aws-cdk-lib/aws-codebuild';
import * as codepipeline from 'aws-cdk-lib/aws-codepipeline';
import * as actions from 'aws-cdk-lib/aws-codepipeline-actions';
import type * as ecr from 'aws-cdk-lib/aws-ecr';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as s3 from 'aws-cdk-lib/aws-s3';
import { NagSuppressions } from 'cdk-nag';

export interface PipelineProps {
  environment: string;
  /** ARN da CodeStar connection criada no console AWS para autenticar no GitHub. */
  githubConnectionArn: string;
  /** Organização/usuário GitHub do repositório. */
  githubOwner: string;
  /** Nome do repositório GitHub. */
  githubRepo: string;
  /** Branch fonte (padrão: main). */
  githubBranch?: string;
  /** Repositórios ECR por serviço (chave = nome do repo: api-*, frontend). */
  repositories: Record<string, ecr.IRepository>;
  /** Nome do cluster ECS alvo do deploy. */
  clusterName: string;
  /** Nome lógico → nome do ECS Service (de EcsConstruct.serviceNames). */
  serviceNames: Record<string, string>;
  /** ARNs das roles de task/execution para iam:PassRole no register/update. */
  passRoleArns: string[];
}

/** Definição de build por serviço containerizado. */
interface BuildService {
  /** Nome do pipeline/projeto. */
  name: string;
  /** Caminho do app (contém o Dockerfile). */
  appPath: string;
  /** Chave do repositório ECR. */
  repoKey: string;
  /** Nome lógico do serviço em serviceNames. */
  serviceKey: string;
}

/**
 * Um CodePipeline por serviço containerizado (front + 4 APIs) + lambdas.
 * Source: GitHub via CodeStar connection.
 * Build: Docker build + push ao ECR.
 * Deploy: `aws ecs update-service --force-new-deployment` + wait services-stable.
 */
export class PipelineConstruct extends Construct {
  readonly pipelines: Record<string, codepipeline.Pipeline>;

  constructor(scope: Construct, id: string, props: PipelineProps) {
    super(scope, id);

    const { account, region } = Stack.of(this);
    const branch = props.githubBranch ?? 'main';

    const artifactBucket = new s3.Bucket(this, 'ArtifactBucket', {
      bucketName: `aira-pipeline-artifacts-${props.environment}`,
      enforceSSL: true,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    const codebuildRole = this.createCodeBuildRole(props, account, region, artifactBucket);

    this.pipelines = {};

    const buildServices: BuildService[] = [
      { name: 'api-gateway', appPath: 'apps/api-gateway', repoKey: 'api-gateway', serviceKey: 'api-gateway' },
      { name: 'api-app', appPath: 'apps/api-app', repoKey: 'api-app', serviceKey: 'api-app' },
      { name: 'api-auth', appPath: 'apps/api-auth', repoKey: 'api-auth', serviceKey: 'api-auth' },
      { name: 'api-personas', appPath: 'apps/api-personas-sinteticas-quali-legacy', repoKey: 'api-personas', serviceKey: 'api-personas' },
      { name: 'front', appPath: 'apps/web', repoKey: 'frontend', serviceKey: 'front' },
    ];

    for (const svc of buildServices) {
      this.pipelines[svc.name] = this.createServicePipeline(
        svc,
        props,
        branch,
        artifactBucket,
        codebuildRole,
        region
      );
    }

    this.pipelines['lambdas'] = this.createLambdasPipeline(
      props,
      branch,
      artifactBucket,
      codebuildRole,
      region
    );

    NagSuppressions.addResourceSuppressions(artifactBucket, [
      {
        id: 'AwsSolutions-S1',
        reason: 'Bucket de artefatos de pipeline; logs de acesso não são críticos.',
      },
    ]);
  }

  private createCodeBuildRole(
    props: PipelineProps,
    account: string,
    region: string,
    artifactBucket: s3.IBucket
  ): iam.Role {
    const role = new iam.Role(this, 'CodeBuildRole', {
      roleName: `aira-codebuild-${props.environment}`,
      assumedBy: new iam.ServicePrincipal('codebuild.amazonaws.com'),
    });

    // Autenticação no ECR
    role.addToPolicy(
      new iam.PolicyStatement({
        actions: ['ecr:GetAuthorizationToken'],
        resources: ['*'],
      })
    );

    for (const repo of Object.values(props.repositories)) {
      repo.grantPullPush(role);
    }

    // Deploy no ECS: força novo deployment e aguarda estabilizar.
    role.addToPolicy(
      new iam.PolicyStatement({
        actions: ['ecs:UpdateService', 'ecs:DescribeServices'],
        resources: [`arn:aws:ecs:${region}:${account}:service/${props.clusterName}/*`],
      })
    );

    // iam:PassRole das roles de task/execution (exigido pelo ECS no deploy).
    role.addToPolicy(
      new iam.PolicyStatement({
        actions: ['iam:PassRole'],
        resources: props.passRoleArns,
        conditions: { StringEquals: { 'iam:PassedToService': 'ecs-tasks.amazonaws.com' } },
      })
    );

    // Deploy das lambdas
    role.addToPolicy(
      new iam.PolicyStatement({
        actions: ['lambda:UpdateFunctionCode'],
        resources: [`arn:aws:lambda:${region}:${account}:function:aira_*`],
      })
    );

    // Acesso ao bucket de artefatos
    artifactBucket.grantReadWrite(role);

    NagSuppressions.addResourceSuppressions(role, [
      {
        id: 'AwsSolutions-IAM5',
        reason: 'ECR GetAuthorizationToken (resource:*), ECS service/<cluster>/* e Lambda aira_* requerem wildcard por design.',
        appliesTo: [
          'Resource::*',
          `Resource::arn:aws:ecs:${region}:${account}:service/${props.clusterName}/*`,
          `Resource::arn:aws:lambda:${region}:${account}:function:aira_*`,
        ],
      },
    ]);

    return role;
  }

  private createServicePipeline(
    svc: BuildService,
    props: PipelineProps,
    branch: string,
    artifactBucket: s3.IBucket,
    codebuildRole: iam.IRole,
    region: string
  ): codepipeline.Pipeline {
    const ecrUri = props.repositories[svc.repoKey]?.repositoryUri ?? `MISSING_ECR_FOR_${svc.repoKey}`;
    const ecsService = props.serviceNames[svc.serviceKey] ?? `MISSING_SERVICE_FOR_${svc.serviceKey}`;
    const sourceArtifact = new codepipeline.Artifact('Source');

    const buildProject = new codebuild.PipelineProject(this, `Build-${svc.name}`, {
      projectName: `aira-${props.environment}-build-${svc.name}`,
      role: codebuildRole,
      environment: {
        buildImage: codebuild.LinuxArmBuildImage.AMAZON_LINUX_2_STANDARD_3_0,
        privileged: true, // necessário para Docker build
      },
      buildSpec: codebuild.BuildSpec.fromObject({
        version: '0.2',
        phases: {
          pre_build: {
            commands: [
              `aws ecr get-login-password --region ${region} | docker login --username AWS --password-stdin ${ecrUri}`,
              'COMMIT=$(echo $CODEBUILD_RESOLVED_SOURCE_VERSION | head -c 8)',
            ],
          },
          build: {
            commands: [
              `docker build -t ${ecrUri}:$COMMIT -f ${svc.appPath}/Dockerfile .`,
              `docker tag ${ecrUri}:$COMMIT ${ecrUri}:latest`,
            ],
          },
          post_build: {
            commands: [
              `docker push ${ecrUri}:$COMMIT`,
              `docker push ${ecrUri}:latest`,
              `aws ecs update-service --cluster ${props.clusterName} --service ${ecsService} --force-new-deployment --region ${region}`,
              `aws ecs wait services-stable --cluster ${props.clusterName} --services ${ecsService} --region ${region}`,
            ],
          },
        },
      }),
    });

    return new codepipeline.Pipeline(this, `Pipeline-${svc.name}`, {
      pipelineName: `aira-${props.environment}-${svc.name}`,
      artifactBucket,
      stages: [
        {
          stageName: 'Source',
          actions: [
            new actions.CodeStarConnectionsSourceAction({
              actionName: 'GitHub',
              connectionArn: props.githubConnectionArn,
              owner: props.githubOwner,
              repo: props.githubRepo,
              branch,
              output: sourceArtifact,
              triggerOnPush: true,
            }),
          ],
        },
        {
          stageName: 'BuildAndDeploy',
          actions: [
            new actions.CodeBuildAction({
              actionName: 'Build',
              project: buildProject,
              input: sourceArtifact,
            }),
          ],
        },
      ],
    });
  }

  private createLambdasPipeline(
    props: PipelineProps,
    branch: string,
    artifactBucket: s3.IBucket,
    codebuildRole: iam.IRole,
    region: string
  ): codepipeline.Pipeline {
    const sourceArtifact = new codepipeline.Artifact('Source');

    const buildProject = new codebuild.PipelineProject(this, 'Build-lambdas', {
      projectName: `aira-${props.environment}-build-lambdas`,
      role: codebuildRole,
      environment: {
        buildImage: codebuild.LinuxArmBuildImage.AMAZON_LINUX_2_STANDARD_3_0,
      },
      buildSpec: codebuild.BuildSpec.fromObject({
        version: '0.2',
        phases: {
          install: {
            'runtime-versions': { nodejs: '20' },
          },
          post_build: {
            commands: [
              // Empacota e faz deploy de cada lambda individualmente
              ...['websocket-dispatcher', 'ai-document', 'websocket-authorizer', 'websocket-disconnect'].flatMap(
                (name) => {
                  const fnName = `aira_${name.replace(/-/g, '_')}_${props.environment}`;
                  return [
                    `cd infra/lambdas/${name} && zip -r /tmp/${name}.zip . && cd -`,
                    `aws lambda update-function-code --function-name ${fnName} --zip-file fileb:///tmp/${name}.zip --region ${region}`,
                  ];
                }
              ),
            ],
          },
        },
      }),
    });

    return new codepipeline.Pipeline(this, 'Pipeline-lambdas', {
      pipelineName: `aira-${props.environment}-lambdas`,
      artifactBucket,
      stages: [
        {
          stageName: 'Source',
          actions: [
            new actions.CodeStarConnectionsSourceAction({
              actionName: 'GitHub',
              connectionArn: props.githubConnectionArn,
              owner: props.githubOwner,
              repo: props.githubRepo,
              branch,
              output: sourceArtifact,
              triggerOnPush: true,
            }),
          ],
        },
        {
          stageName: 'Deploy',
          actions: [
            new actions.CodeBuildAction({
              actionName: 'UpdateLambdas',
              project: buildProject,
              input: sourceArtifact,
            }),
          ],
        },
      ],
    });
  }
}
