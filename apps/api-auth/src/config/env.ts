import { z } from 'zod';

/** Valores textuais que desligam uma flag de env. */
const FALSY = new Set(['false', '0', 'no', 'off']);

/**
 * Booleano vindo de variável de ambiente.
 *
 * `z.coerce.boolean()` NÃO serve aqui: ele é `Boolean(string)`, então "false" e
 * "0" viram `true` e a flag fica presa ligada — e a única string que desligava
 * era a vazia, o inverso do que o operador escreve. Ausente ou vazio cai no
 * default (fail-safe para controles de segurança); valor não reconhecido também.
 */
const envBoolean = (defaultValue: boolean) =>
  z
    .string()
    .optional()
    .transform((raw) => {
      const value = raw?.trim().toLowerCase();
      if (!value) return defaultValue;
      return !FALSY.has(value);
    });

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3002),
  HOST: z.string().default('0.0.0.0'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  AUTH_PUBLIC_URL: z.string().url().default('http://localhost:3000'),
  FRONTEND_URL: z.string().url().default('http://localhost:5173'),
  GOOGLE_CLIENT_ID: z.string().min(1),
  API_APP_URL: z.string().url().default('http://localhost:3001'),
  INTERNAL_UPLOAD_TOKEN: z.string().min(16).default('dev-internal-token-change-me-please'),
  REDIS_URL: z.string().min(1),
  SES_FROM_EMAIL: z.string().email().default('noreply@aira.com'),
  SES_SMTP_HOST: z.string().default('email-smtp.us-east-1.amazonaws.com'),
  SES_SMTP_PORT: z.coerce.number().int().positive().default(587),
  SES_SMTP_USER: z.string().default(''),
  SES_SMTP_PASS: z.string().default(''),
  JWT_PRIVATE_KEY: z.string().default(''),
  JWT_PUBLIC_KEY: z.string().default(''),
  JWT_ISSUER: z.string().url().default('http://localhost:3002'),
  JWT_AUDIENCE: z.string().default('aira-app'),
  ACCESS_TOKEN_TTL: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL: z.coerce.number().int().positive().default(604800),
  // TODO: tem a mesma armadilha de coerção que RECAPTCHA_ENABLED tinha —
  // `COOKIE_SECURE=false` vira `true`. Não migrado para envBoolean nesta
  // entrega (fix cirúrgico do captcha); trocar exige revisar quem depende do
  // comportamento atual em dev/homolog.
  COOKIE_SECURE: z.coerce.boolean().default(false),
  COOKIE_DOMAIN: z.string().default(''),
  // Path do cookie de refresh (`aira_rt`). DEVE casar com o path que o BROWSER
  // usa para chamar /auth/refresh. Atrás do gateway com GATEWAY_BASE_PATH=/api,
  // o browser chama `/api/auth/refresh`, então aqui precisa ser `/api/auth`
  // (senão o cookie, com Path=/auth, não é enviado e o refresh falha). Em dev
  // sem base-path, o default `/auth` funciona.
  REFRESH_COOKIE_PATH: z.string().default('/auth'),
  AUTH_RATE_LIMIT_TTL: z.coerce.number().int().positive().default(60),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10000),
  // RECAPTCHA_ENABLED=false desliga a verificação (dev local / testes e2e).
  // Coberto por env.spec.ts — com z.coerce.boolean() esta linha mentia.
  RECAPTCHA_ENABLED: envBoolean(true),
  RECAPTCHA_SECRET_KEY: z.string().default(''),
  RECAPTCHA_SCORE_THRESHOLD: z.coerce.number().min(0).max(1).default(0.5),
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
    if (!_env) _env = loadEnv();
    return _env[prop as keyof Env];
  },
});
