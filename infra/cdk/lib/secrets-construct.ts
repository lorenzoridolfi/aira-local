import { Construct } from 'constructs';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import { NagSuppressions } from 'cdk-nag';

export interface SecretsProps {
  environment: string;
}

/**
 * Secrets centralizados no Secrets Manager para chaves externas e segredos internos.
 * anthropicApiKey deve ser setado manualmente após o deploy.
 * jwtSecret é auto-gerado.
 */
export class SecretsConstruct extends Construct {
  readonly anthropicApiKey: secretsmanager.Secret;
  readonly jwtSecret: secretsmanager.Secret;
  /**
   * Secret consolidado de configuração da aplicação (equivalente ao `dev/aira/app`
   * da conta real). É o secret que as task definitions ECS referenciam via
   * `AWS_SECRET_NAME`; os apps carregam todo o restante da config dele em runtime
   * (DB/Redis/SES/Google/Keycloak/JWT/URLs). Conteúdo preenchido manualmente após
   * o deploy (ou semeado na ministack a partir do real).
   */
  readonly appConfig: secretsmanager.Secret;

  constructor(scope: Construct, id: string, props: SecretsProps) {
    super(scope, id);

    this.anthropicApiKey = new secretsmanager.Secret(this, 'AnthropicApiKey', {
      secretName: `aira/${props.environment}/anthropic-api-key`,
      description: 'Anthropic API key para api-personas — setar manualmente após deploy.',
    });

    this.appConfig = new secretsmanager.Secret(this, 'AppConfig', {
      secretName: `aira/${props.environment}/app`,
      description:
        'Config consolidada da aplicação (AWS_SECRET_NAME das task defs ECS). ' +
        'Preencher após o deploy: DB/Redis/SES/Google/Keycloak/JWT/URLs.',
    });

    this.jwtSecret = new secretsmanager.Secret(this, 'JwtSecret', {
      secretName: `aira/${props.environment}/app/jwt-secret`,
      description: 'JWT signing secret para api-app (auto-gerado na criação do stack).',
      generateSecretString: {
        passwordLength: 64,
        excludePunctuation: true,
      },
    });

    const smg4Suppression = [
      {
        id: 'AwsSolutions-SMG4',
        reason: 'Segredos de terceiros (Anthropic) e JWT não têm suporte a rotação automática AWS; rotação é processo manual documentado.',
      },
    ];
    NagSuppressions.addResourceSuppressions(this.anthropicApiKey, smg4Suppression);
    NagSuppressions.addResourceSuppressions(this.jwtSecret, smg4Suppression);
    NagSuppressions.addResourceSuppressions(this.appConfig, [
      {
        id: 'AwsSolutions-SMG4',
        reason:
          'Secret de configuração consolidada preenchido/rotacionado manualmente ' +
          '(mesma postura do dev/aira/app real); sem rotação automática AWS.',
      },
    ]);
  }
}
