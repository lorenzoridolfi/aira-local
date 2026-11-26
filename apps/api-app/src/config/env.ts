import { z } from 'zod';

try { process.loadEnvFile(); } catch {}

const booleanFromEnv = z
  .union([z.boolean(), z.string()])
  .default(false)
  .transform((val) =>
    typeof val === 'string' ? val === 'true' || val === '1' : val,
  );

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3001),
  HOST: z.string().default('0.0.0.0'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  DATABASE_URL: z.string().url().default('postgresql://aira:aira@localhost:5432/aira_app'),
  REDIS_URL: z.string().default('redis://localhost:6379'),

  AWS_REGION: z.string().default('us-east-1'),
  // Quando definido, redireciona o SDK para um emulador local (ministack).
  // Em staging/prod, deixe vazio — o SDK usa o endpoint real da AWS.
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),
  AWS_ENDPOINT_URL: z.string().url().optional(),
  S3_DOCUMENTS_BUCKET: z.string().min(1).default('aira-documents-local'),
  CHUNK_SIZE_MB: z.coerce.number().int().min(5).max(100).default(5),
  UPLOAD_PART_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(4),
  UPLOAD_PART_MAX_RETRIES: z.coerce.number().int().min(0).max(10).default(3),
  UPLOAD_MAX_FILE_SIZE_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(500 * 1024 * 1024),
  INTERNAL_UPLOAD_TOKEN: z.string().min(16).default('dev-internal-token-change-me-please'),
  // Segredo compartilhado gateway↔api-app: provado pelo gateway via header
  // `x-gateway-token` e exigido no GatewayContextGuard (rotas não-@Public).
  // Valor IDÊNTICO ao do api-gateway (mesmo default de dev / mesmo secret).
  GATEWAY_APP_TOKEN: z.string().min(16).default('dev-gateway-app-token-change-me'),
  API_AUTH_URL: z.string().url().default('http://localhost:3002'),

  // URL pública do front. Usada para montar o link de aceite de convite
  // (`${APP_PUBLIC_URL}/convite/:token`) e o link de plataforma do convite MJV.
  //
  // ⚠️ RISCO OPERACIONAL: o default existe para o boot local não exigir a env,
  // mas isso significa que um ambiente SEM `APP_PUBLIC_URL` no secret **sobe
  // normalmente** e só falha no e-mail, com link apontando para `localhost`.
  // Não há como o processo perceber sozinho. Os secrets de dev/homolog/prod
  // precisam carregar esta variável — está registrado em Todos no STATE.md.
  APP_PUBLIC_URL: z.string().url().default('http://localhost:5173'),

  // Base das URLs dos assets usados nos templates de e-mail. O consumidor é a
  // casca de e-mail (`application/email-template/email-shell.ts`), que monta a
  // URL das imagens (hero + logo). Quando ausente, o fallback é `APP_PUBLIC_URL`.
  //
  // ⚠️ RISCO OPERACIONAL: o default local de `APP_PUBLIC_URL`
  // (`http://localhost:5173`) **não é alcançável por um cliente de e-mail** — ele
  // renderiza fora da máquina que serve o front. Num ambiente sem esta env
  // configurada, as imagens do e-mail simplesmente não carregam e só o fallback
  // tipográfico (o `alt` do logo) sustenta a peça. Não é erro de boot: é
  // degradação silenciosa, visível apenas na caixa de entrada do destinatário.
  EMAIL_ASSETS_BASE_URL: z.string().url().optional(),

  // Limite das rotas PÚBLICAS de convite (validar token / aceitar). Em segundos,
  // espelhando AUTH_RATE_LIMIT_TTL/_MAX da api-auth — o `* 1000` para ms fica no
  // ponto de uso, como lá.
  INVITE_RATE_LIMIT_TTL: z.coerce.number().int().positive().default(60),
  INVITE_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),

  // --- Embedding (pgvector) ---
  EMBEDDING_PROVIDER: z.enum(['bedrock', 'openai', 'azure', 'litellm', 'disabled']).default('litellm'),
  EMBEDDING_DIMENSIONS: z.coerce.number().int().min(256).max(4096).default(1024),

  // Bedrock (obrigatorias quando EMBEDDING_PROVIDER=bedrock)
  // Mesmo modelo/dimensão do dev (secret dev/aira/app) — a coluna é vector(1024).
  BEDROCK_EMBEDDING_MODEL_ID: z.string().default('cohere.embed-multilingual-v3'),
  BEDROCK_LLM_MODEL_ID: z.string().default('arn:aws:bedrock:us-east-1:546494700342:application-inference-profile/sqzfdwp64zwq'),
  BEDROCK_LLM_MAX_TOKENS: z.coerce.number().int().positive().default(2048),
  BEDROCK_AWS_PROFILE: z.string().optional(),

  // --- LLM Provider ---
  LLM_PROVIDER: z.enum(['bedrock', 'azure', 'litellm']).default('litellm'),
  // Câmbio USD→BRL do KPI "Custo de IA" (preços da tabela llm_model_prices são USD).
  // Sem default de propósito: um câmbio inventado viraria custo inventado.
  // Ausente → custo R$ 0 + aviso no log do PrismaTenantUsageRepository.
  USD_BRL_RATE: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.coerce.number().positive().optional(),
  ),
  AZURE_OPENAI_CHAT_DEPLOYMENT: z.string().optional(),

  // OpenAI (obrigatorias quando EMBEDDING_PROVIDER=openai)
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_EMBEDDING_MODEL: z.string().optional(),

  // Azure OpenAI (obrigatorias quando EMBEDDING_PROVIDER=azure)
  AZURE_OPENAI_ENDPOINT: z.string().url().optional(),
  AZURE_OPENAI_API_KEY: z.string().optional(),
  AZURE_OPENAI_EMBEDDING_DEPLOYMENT: z.string().optional(),

  // LiteLLM — gateway OpenAI-compatível (obrigatorias quando LLM_PROVIDER=litellm
  // ou EMBEDDING_PROVIDER=litellm). O modelo de embedding precisa gerar
  // EMBEDDING_DIMENSIONS dimensões — a coluna é vector(1024).
  LITELLM_BASE_URL: z.string().url().optional(),
  LITELLM_API_KEY: z.string().optional(),
  LITELLM_CHAT_MODEL: z.string().optional(),
  LITELLM_EMBEDDING_MODEL: z.string().optional(),
  SQS_AI_QUEUE_URL: z.string().url().optional(),
  ENABLE_INDEXING_WORKER: booleanFromEnv,
  SQS_WEBSOCKET_DISPATCH_URL: z.string().url().optional(),
  STEP_FUNCTION_VECTORIZE_ARN: z.string().optional(),
  TEXTRACT_FALLBACK_LOCAL: booleanFromEnv,

  // --- RAG Pipeline ---
  USE_SERVERLESS_RAG_PIPELINE: booleanFromEnv,
  MAX_CONCURRENT_INDEXING: z.coerce.number().int().min(1).max(20).default(3),

  CLOUDFRONT_DOMAIN: z.string().optional(),
  CLOUDFRONT_KEY_PAIR_ID: z.string().optional(),
  CLOUDFRONT_PRIVATE_KEY: z.string().optional(),
  SIGNED_URL_EXPIRES_IN: z.coerce.number().int().positive().default(3600),

  // --- Chat WebSocket JWT ---
  AUTH_JWT_PUBLIC_KEY: z.string().optional(),
  AUTH_ISSUER: z.string().default('http://localhost:3002'),

  SES_FROM_EMAIL: z.string().email().default('aira@mjv.com.br'),
  SES_SMTP_HOST: z.string().default('email-smtp.us-east-1.amazonaws.com'),
  SES_SMTP_PORT: z.coerce.number().int().positive().default(587),
  SES_SMTP_USER: z.string().optional(),
  SES_SMTP_PASS: z.string().optional(),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(): Env {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error('Invalid environment variables:', parsed.error.flatten().fieldErrors);
    process.exit(1);
  }
  return parsed.data;
}

let _env: Env | undefined;
export const env: Env = new Proxy({} as Env, {
  get(_, prop: string | symbol) {
    _env ??= loadEnv();
    return _env[prop as keyof Env];
  },
});
