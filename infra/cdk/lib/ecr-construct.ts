import { Construct } from 'constructs';
import { Duration, RemovalPolicy } from 'aws-cdk-lib';
import * as ecr from 'aws-cdk-lib/aws-ecr';

export interface EcrProps {
  environment: string;
}

/**
 * Repositórios ECR privados para cada serviço containerizado.
 * Lifecycle: mantém 10 imagens mais recentes + expira untagged após 7d.
 */
export class EcrConstruct extends Construct {
  readonly repositories: Record<string, ecr.Repository>;

  constructor(scope: Construct, id: string, props: EcrProps) {
    super(scope, id);

    const services: Record<string, string> = {
      'api-gateway': 'ApiGateway',
      'api-app': 'ApiApp',
      'api-auth': 'ApiAuth',
      'api-personas': 'ApiPersonas',
      // Front migrado para container ECS (Apache servindo a SPA), como na conta real.
      frontend: 'Frontend',
    };

    this.repositories = {};

    for (const [svc, constructId] of Object.entries(services)) {
      this.repositories[svc] = new ecr.Repository(this, constructId, {
        repositoryName: `aira/${svc}`,
        imageScanOnPush: true,
        encryption: ecr.RepositoryEncryption.AES_256,
        removalPolicy: RemovalPolicy.RETAIN,
        lifecycleRules: [
          {
            rulePriority: 1,
            description: 'Remove imagens sem tag após 7 dias',
            tagStatus: ecr.TagStatus.UNTAGGED,
            maxImageAge: Duration.days(7),
          },
          {
            rulePriority: 2,
            description: 'Mantém as 10 imagens mais recentes',
            tagStatus: ecr.TagStatus.ANY,
            maxImageCount: 10,
          },
        ],
      });
    }
  }
}
