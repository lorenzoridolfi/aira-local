import { Construct } from 'constructs';
import { CustomResource, Duration, Stack } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import * as ses from 'aws-cdk-lib/aws-ses';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as cr from 'aws-cdk-lib/custom-resources';
import { NagSuppressions } from 'cdk-nag';

export interface SesProps {
  environment: string;
  /**
   * Domínio verificado no SES (ex: mail.example.com).
   * Se omitido, apenas o ConfigurationSet é criado.
   */
  emailDomain?: string;
  /** Tópico SNS para notificações de bounce e complaint. */
  alarmTopic?: sns.ITopic;
}

/**
 * Configuração de e-mail transacional via SES.
 * Lista de supressão habilitada para bounces e complaints.
 * EmailIdentity criado apenas se emailDomain for fornecido.
 */
export class SesConstruct extends Construct {
  readonly configurationSet: ses.ConfigurationSet;
  readonly emailIdentity?: ses.EmailIdentity;
  readonly bounceTopic: sns.Topic;
  /** Secret com as credenciais SMTP do SES (SES_SMTP_USER/PASS/HOST/PORT). */
  readonly smtpSecret: secretsmanager.Secret;

  constructor(scope: Construct, id: string, props: SesProps) {
    super(scope, id);

    this.configurationSet = new ses.ConfigurationSet(this, 'ConfigSet', {
      configurationSetName: `aira-${props.environment}-ses`,
      suppressionReasons: ses.SuppressionReasons.BOUNCES_AND_COMPLAINTS,
      tlsPolicy: ses.ConfigurationSetTlsPolicy.REQUIRE,
    });

    this.bounceTopic = new sns.Topic(this, 'BounceTopic', {
      topicName: `aira-${props.environment}-ses-bounces`,
      displayName: `Aira ${props.environment} SES Bounces & Complaints`,
    });

    this.bounceTopic.addToResourcePolicy(
      new iam.PolicyStatement({
        sid: 'EnforceTLS',
        effect: iam.Effect.DENY,
        principals: [new iam.AnyPrincipal()],
        actions: ['sns:Publish'],
        resources: [this.bounceTopic.topicArn],
        conditions: { Bool: { 'aws:SecureTransport': 'false' } },
      })
    );

    if (props.emailDomain) {
      this.emailIdentity = new ses.EmailIdentity(this, 'DomainIdentity', {
        identity: ses.Identity.domain(props.emailDomain),
        configurationSet: this.configurationSet,
      });
    }

    // ── Credenciais SMTP do SES ─────────────────────────────────────────────────
    // IAM user com permissão de envio; a senha SMTP é derivada (HMAC) da secret key
    // por um custom resource e gravada no Secrets Manager — a secret key nunca aparece
    // no template do CloudFormation.
    const smtpUser = new iam.User(this, 'SmtpUser', {
      userName: `aira-${props.environment}-ses-smtp`,
    });
    smtpUser.addToPolicy(
      new iam.PolicyStatement({ actions: ['ses:SendRawEmail', 'ses:SendEmail'], resources: ['*'] }),
    );

    this.smtpSecret = new secretsmanager.Secret(this, 'SmtpSecret', {
      secretName: `aira/${props.environment}/ses-smtp`,
      description: 'Credenciais SMTP do SES (geradas por custom resource a partir do IAM user).',
    });

    const region = Stack.of(this).region;
    const credFn = new lambda.Function(this, 'SmtpCredFn', {
      runtime: lambda.Runtime.NODEJS_22_X,
      handler: 'index.handler',
      timeout: Duration.minutes(2),
      code: lambda.Code.fromInline(`
const { IAMClient, ListAccessKeysCommand, CreateAccessKeyCommand, DeleteAccessKeyCommand } = require('@aws-sdk/client-iam');
const { SecretsManagerClient, PutSecretValueCommand } = require('@aws-sdk/client-secrets-manager');
const crypto = require('crypto');
function smtpPassword(secret, region) {
  const sign = (k, m) => crypto.createHmac('sha256', k).update(m).digest();
  let s = sign('AWS4' + secret, '11111111');
  s = sign(s, region); s = sign(s, 'ses'); s = sign(s, 'aws4_request'); s = sign(s, 'SendRawEmail');
  return Buffer.concat([Buffer.from([4]), s]).toString('base64');
}
exports.handler = async (event) => {
  const p = event.ResourceProperties;
  const iamc = new IAMClient({});
  const list = await iamc.send(new ListAccessKeysCommand({ UserName: p.UserName }));
  for (const k of (list.AccessKeyMetadata || [])) {
    await iamc.send(new DeleteAccessKeyCommand({ UserName: p.UserName, AccessKeyId: k.AccessKeyId }));
  }
  if (event.RequestType === 'Delete') return { PhysicalResourceId: event.PhysicalResourceId };
  const created = await iamc.send(new CreateAccessKeyCommand({ UserName: p.UserName }));
  const akid = created.AccessKey.AccessKeyId;
  const pass = smtpPassword(created.AccessKey.SecretAccessKey, p.Region);
  const smc = new SecretsManagerClient({});
  await smc.send(new PutSecretValueCommand({ SecretId: p.SecretId, SecretString: JSON.stringify({ SES_SMTP_USER: akid, SES_SMTP_PASS: pass, SES_SMTP_HOST: p.Host, SES_SMTP_PORT: p.Port }) }));
  return { PhysicalResourceId: 'ses-smtp', Data: { Username: akid } };
};
`),
    });
    credFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['iam:ListAccessKeys', 'iam:CreateAccessKey', 'iam:DeleteAccessKey'],
        resources: [smtpUser.userArn],
      }),
    );
    this.smtpSecret.grantWrite(credFn);

    const provider = new cr.Provider(this, 'SmtpCredProvider', { onEventHandler: credFn });
    const credResource = new CustomResource(this, 'SmtpCred', {
      serviceToken: provider.serviceToken,
      properties: {
        UserName: smtpUser.userName,
        Region: region,
        SecretId: this.smtpSecret.secretArn,
        Host: `email-smtp.${region}.amazonaws.com`,
        Port: '587',
      },
    });
    credResource.node.addDependency(smtpUser);

    // ── cdk-nag ─────────────────────────────────────────────────────────────────
    NagSuppressions.addResourceSuppressions(
      smtpUser,
      [
        {
          id: 'AwsSolutions-IAM5',
          reason: 'ses:SendRawEmail/SendEmail não suportam scoping por recurso; Resource:* é o padrão da AWS.',
        },
      ],
      true,
    );
    NagSuppressions.addResourceSuppressions(this.smtpSecret, [
      {
        id: 'AwsSolutions-SMG4',
        reason: 'Credenciais SMTP do SES não têm rotação automática nativa; troca é processo manual/custom resource.',
      },
    ]);
    NagSuppressions.addResourceSuppressions(credFn, [
      {
        id: 'AwsSolutions-L1',
        reason: 'NODEJS_22_X é o runtime mais recente; cdk-nag desta versão não o reconhece como latest.',
      },
    ]);
    // Lambda do custom resource + framework do Provider (recursos internos do CDK).
    NagSuppressions.addResourceSuppressions(
      [credFn.role!, provider],
      [
        {
          id: 'AwsSolutions-IAM4',
          reason: 'Lambdas internas usam AWSLambdaBasicExecutionRole (logs no CloudWatch).',
        },
        {
          id: 'AwsSolutions-IAM5',
          reason: 'Permissões escopadas ao IAM user de SMTP e ao secret; wildcards de ação são do grant() do CDK e do framework do Provider.',
        },
        {
          id: 'AwsSolutions-L1',
          reason: 'Runtime do framework do Provider é gerido pelo CDK.',
        },
      ],
      true,
    );
  }
}
