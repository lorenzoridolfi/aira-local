import {
  SecretsManagerClient,
  GetSecretValueCommand,
} from '@aws-sdk/client-secrets-manager';

// Erros que indicam que ESTE runtime não consegue LER o secret via SDK — tipicamente a
// task role do ECS sem `secretsmanager:GetSecretValue`, ou credenciais ausentes/expiradas.
// Não são misconfig do secret em si: o app degrada para as variáveis já injetadas pelo
// ambiente (bloco `secrets` da task definition) + defaults do schema, sem derrubar o boot
// (nem em produção). Ver SL-05. Secret ausente (ResourceNotFoundException) ou JSON inválido
// continuam sendo misconfig FATAL em produção — esses não são mascarados.
// NOTA: o api-app exige DATABASE_URL (Prisma) que SÓ vem do secret — degradar aqui evita o
// crash-loop no loader, mas o boot ainda falha adiante sem o secret. Resolução real depende
// de infra (task role com GetSecretValue OU DATABASE_URL no bloco `secrets` da task def).
const NON_FATAL_ERROR_NAMES = new Set([
  'AccessDeniedException',
  'UnrecognizedClientException',
  'ExpiredTokenException',
  'CredentialsProviderError',
]);

export async function loadSecretIntoEnv(): Promise<void> {
  // Aceita os dois nomes: o `.env` local usa AWS_SECRET_ARN; as task definitions
  // ECS injetam AWS_SECRET_NAME. ARN tem precedência (compat. com o dev local).
  const secretName = process.env.AWS_SECRET_ARN ?? process.env.AWS_SECRET_NAME;
  if (!secretName) return;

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
    // eslint-disable-next-line no-console -- logger ainda não disponível no bootstrap
    console.warn(
      `[secret-loader] não foi possível carregar o secret (${reason}); ` +
        `seguindo com as variáveis do ambiente/.env (NODE_ENV=${process.env.NODE_ENV ?? 'undefined'}).`,
    );
    return;
  }
  const secret: Record<string, unknown> = JSON.parse(response.SecretString ?? '{}');

  for (const [key, value] of Object.entries(secret)) {
    const strValue = String(value);
    if (process.env[key] === undefined && strValue !== '') {
      process.env[key] = strValue;
    }
  }
}
