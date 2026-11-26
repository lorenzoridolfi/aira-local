import pino from 'pino';
import {
  SecretsManagerClient,
  GetSecretValueCommand,
} from '@aws-sdk/client-secrets-manager';

// Instância pino de bootstrap — Fastify/LoggerModule ainda não está disponível aqui;
// usamos pino diretamente para que os logs já saiam em JSON estruturado e sejam
// capturados corretamente pelo Fluent Bit → CloudWatch.
const log = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  base: { service: 'api-gateway' },
  formatters: { level: (label) => ({ level: label }) },
  timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
});

// Erros que indicam que ESTE runtime não consegue LER o secret via SDK — tipicamente a
// task role do ECS sem `secretsmanager:GetSecretValue`, ou credenciais ausentes/expiradas.
// Não são misconfig do secret em si: o app degrada para as variáveis já injetadas pelo
// ambiente (bloco `secrets` da task definition) + defaults do schema, sem derrubar o boot
// (nem em produção). Ver SL-05. Secret ausente (ResourceNotFoundException) ou JSON inválido
// continuam sendo misconfig FATAL em produção — esses não são mascarados.
const NON_FATAL_ERROR_NAMES = new Set([
  'AccessDeniedException',
  'UnrecognizedClientException',
  'ExpiredTokenException',
  'CredentialsProviderError',
]);

type SecretEnvVarName = 'AWS_SECRET_ARN' | 'AWS_SECRET_NAME';

// Aceita os dois nomes: o `.env` local usa AWS_SECRET_ARN; as task definitions
// ECS injetam AWS_SECRET_NAME. ARN tem precedência (compat. com o dev local).
function identifySecretEnvVar(): SecretEnvVarName | null {
  if (process.env.AWS_SECRET_ARN) {
    return 'AWS_SECRET_ARN';
  }
  if (process.env.AWS_SECRET_NAME) {
    return 'AWS_SECRET_NAME';
  }
  return null;
}

export async function loadSecretIntoEnv(): Promise<Set<string>> {
  const identifiedBy = identifySecretEnvVar();

  const secretName = identifiedBy ? process.env[identifiedBy] : undefined;

  if (!secretName) {
    log.warn(
      { context: 'SecretLoader' },
      'secret-loader: nenhum identificador de Secret Manager encontrado (AWS_SECRET_ARN e AWS_SECRET_NAME ausentes); usando variáveis do ambiente/.env',
    );
    return new Set();
  }

  log.info(
    { context: 'SecretLoader', identifiedBy, secretIdentifier: secretName },
    'secret-loader: identificador do Secret Manager encontrado',
  );

  const client = new SecretsManagerClient({
    region: process.env.AWS_REGION ?? 'us-east-1',
    ...(process.env.AWS_ENDPOINT_URL ? { endpoint: process.env.AWS_ENDPOINT_URL } : {}),
  });

  let response;
  try {
    response = await client.send(new GetSecretValueCommand({ SecretId: secretName }));
  } catch (err) {
    const reason = (err as { name?: string }).name ?? 'erro desconhecido';
    // Em produção o secret é a fonte de verdade — um erro INESPERADO é fatal (não mascarar
    // misconfig). Exceção: erros de autorização/credencial significam que este runtime não
    // tem acesso ao Secrets Manager (ex.: task role ECS sem GetSecretValue) — aí degradamos
    // para as vars já injetadas pelo ambiente + defaults em vez de entrar em crash-loop.
    // Em dev/test, qualquer erro é não-fatal: caímos no .env/process.env (LocalStack opcional).
    const fatal = process.env.NODE_ENV === 'production' && !NON_FATAL_ERROR_NAMES.has(reason);
    if (fatal) throw err;
    log.warn(
      {
        context: 'SecretLoader',
        reason,
        secretIdentifier: secretName,
        NODE_ENV: process.env.NODE_ENV ?? 'undefined',
      },
      'secret-loader: não foi possível conectar ao Secret Manager; seguindo com variáveis do ambiente/.env',
    );
    return new Set();
  }

  const secret: Record<string, unknown> = JSON.parse(response.SecretString ?? '{}');
  const totalVars = Object.keys(secret).length;
  let injectedCount = 0;
  const injected = new Set<string>();

  for (const [key, value] of Object.entries(secret)) {
    const strValue = String(value);
    if (process.env[key] === undefined && strValue !== '') {
      process.env[key] = strValue;
      injected.add(key);
      injectedCount++;
    }
  }

  log.info(
    {
      context: 'SecretLoader',
      secretIdentifier: secretName,
      totalVars,
      injectedCount,
      skippedCount: totalVars - injectedCount,
    },
    `secret-loader: ${totalVars} variáveis identificadas no secret; ${injectedCount} injetadas`,
  );

  return injected;
}
