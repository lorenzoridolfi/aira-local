import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  API_AUTH_URL: z.string().url().default('http://localhost:3002'),
  API_APP_URL: z.string().url().default('http://localhost:3001'),
  API_PERSONAS_URL: z.string().url().default('http://localhost:8000'),
  API_AI_SQUAD_URL: z.string().url().default('http://localhost:5803'),
  CORS_ORIGIN: z.string().default('*'),
  // Base-path sob o qual o gateway é exposto quando atrás de um stage/prefixo
  // (ex.: ALB roteando `/api/*` ou API GW com stage `/prod`). Removido da URL
  // ANTES do routing (rewriteUrl), de modo que proxies e a isenção de `/auth`
  // funcionem com ou sem prefixo. Vazio (default) = exposto na raiz, sem strip.
  GATEWAY_BASE_PATH: z.string().default(''),
  // Chave pública RS256 (PEM) da api-auth para validar o access token offline.
  // Estática via env (não JWKS) — rotação por env + restart.
  // Obrigatória em produção; vazia em dev/test permite boot sem par de chaves gerado.
  AUTH_JWT_PUBLIC_KEY: z
    .string()
    .default('')
    .refine(
      (v) => process.env.NODE_ENV !== 'production' || v.length > 0,
      'AUTH_JWT_PUBLIC_KEY é obrigatória em produção — adicione a chave pública RS256 ao secret do Secrets Manager',
    ),
  // Issuer esperado do access token emitido pela api-auth (= JWT_ISSUER da api-auth).
  AUTH_ISSUER: z.string().default('http://localhost:3002'),
  // Audience esperada do access token (= JWT_AUDIENCE da api-auth).
  AUTH_AUDIENCE: z.string().default('aira-app'),
  KEYCLOAK_BASE_URL: z.string().url().default('http://localhost:8080'),
  // URL acessível pelo browser — usada na authorization URL enviada ao browser.
  // Em dev: http://localhost:8080. Em produção, igual a KEYCLOAK_BASE_URL.
  // Separada de KEYCLOAK_BASE_URL que pode apontar para hostname interno (keycloak:8080).
  KEYCLOAK_PUBLIC_URL: z.string().url().optional(),
  KEYCLOAK_AZP_ALLOWLIST: z.string().default('aira-auth,nest-app'),
  KEYCLOAK_REALM: z.string().default('aira'),
  KEYCLOAK_CLIENT_ID: z.string().default('nest-app'),
  UPLOAD_MAX_FILE_SIZE_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(500 * 1024 * 1024),
  INTERNAL_UPLOAD_TOKEN: z.string().min(16).default('dev-internal-token-change-me-please'),
  // Segredo compartilhado gateway↔api-app: o gateway o anexa (header
  // `x-gateway-token`) em toda requisição para `/app`, e o api-app o exige no
  // GatewayContextGuard — prova de que a requisição passou pelo gateway, sem o
  // que os headers de contexto (x-tenant-id/x-app-roles) seriam forjáveis numa
  // chamada direta. Mesma esteira/segredo do Secrets Manager; valor IDÊNTICO ao
  // do api-app (default de dev compartilhado).
  GATEWAY_APP_TOKEN: z.string().min(16).default('dev-gateway-app-token-change-me'),
  AWS_ENDPOINT_URL: z.string().url().optional(),
  AWS_REGION: z.string().default('us-east-1'),
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),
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

try {
  process.loadEnvFile();
} catch {
  // .env é opcional por desenho: em ECS as variáveis vêm do Secret Manager
  // e da task definition, não de arquivo. Ausência aqui é o caso esperado.
}

let _env: Env | undefined;
export const env: Env = new Proxy({} as Env, {
  get(_, prop: string | symbol) {
    _env ??= loadEnv();
    return _env[prop as keyof Env];
  },
});
