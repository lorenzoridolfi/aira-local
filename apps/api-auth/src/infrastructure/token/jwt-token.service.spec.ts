import { generateKeyPairSync } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { InvalidAccessTokenError } from '../../domain/errors';
import {
  accessTokenTtlFor,
  JwtTokenService,
  type AccessTokenInput,
  type JwtTokenConfig,
} from './jwt-token.service';

/**
 * Par de chaves RS256 de TESTE, gerado em runtime — nunca chaves reais nem PEM
 * commitado. A config é injetada via construtor (preferido ao mock do `env`,
 * que é um Proxy lazy), mantendo o serviço testável sem variáveis de ambiente.
 */
function genConfig(overrides: Partial<JwtTokenConfig> = {}): JwtTokenConfig {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return {
    privateKey,
    publicKey,
    issuer: 'http://localhost:3002',
    audience: 'aira-app',
    accessTokenTtl: 900,
    ...overrides,
  };
}

/**
 * Espelho do e-mail e do TTL hardcoded no serviço. Duplicar aqui é deliberado:
 * as constantes NÃO são exportadas (não são configuração), e um teste que as
 * importasse não afirmaria nada sobre qual conta ganhou a exceção.
 */
const DEMO_EMAIL = 'demo@febraban2026.com.br';
const ONE_DAY = 86400;

const baseClaims: AccessTokenInput = {
  sub: 'user-uuid-123',
  azp: 'aira-auth',
  email: 'someone@example.com',
  name: 'Some One',
  tenant_id: 'tenant-uuid-456',
  realm_access: { roles: ['mjv-member'] },
};

function decodeHeader(token: string): Record<string, unknown> {
  const header = token.split('.')[0] ?? '';
  return JSON.parse(Buffer.from(header, 'base64url').toString('utf8'));
}

describe('JwtTokenService (RS256)', () => {
  let config: JwtTokenConfig;
  let service: JwtTokenService;

  beforeAll(() => {
    config = genConfig();
    service = new JwtTokenService(config);
  });

  it('signAccessToken produz JWT com header alg=RS256 e todos os claims', () => {
    const token = service.signAccessToken(baseClaims);

    expect(decodeHeader(token).alg).toBe('RS256');

    const claims = service.verifyAccessToken(token);
    expect(claims.sub).toBe(baseClaims.sub);
    expect(claims.azp).toBe('aira-auth');
    expect(claims.email).toBe(baseClaims.email);
    expect(claims.name).toBe(baseClaims.name);
    expect(claims.tenant_id).toBe(baseClaims.tenant_id);
    expect(claims.realm_access).toEqual({ roles: ['mjv-member'] });
    expect(claims.iss).toBe(config.issuer);
    expect(claims.aud).toBe(config.audience);
    expect(typeof claims.iat).toBe('number');
    expect(claims.exp).toBe(claims.iat + config.accessTokenTtl);
  });

  it('verifyAccessToken aceita um token válido e retorna os claims tipados', () => {
    const token = service.signAccessToken(baseClaims);
    const claims = service.verifyAccessToken(token);
    expect(claims.sub).toBe(baseClaims.sub);
  });

  it('verifyAccessToken rejeita assinatura inválida (chave de outro par)', () => {
    const token = service.signAccessToken(baseClaims);
    // Outro serviço com par diferente → a pública não bate com a assinatura.
    const otherService = new JwtTokenService(genConfig());
    expect(() => otherService.verifyAccessToken(token)).toThrow(InvalidAccessTokenError);
  });

  it('verifyAccessToken rejeita token expirado', () => {
    const shortService = new JwtTokenService(genConfig({ accessTokenTtl: -1 }));
    const token = shortService.signAccessToken(baseClaims);
    expect(() => shortService.verifyAccessToken(token)).toThrow(InvalidAccessTokenError);
  });

  it('assina o token da conta de demo com 1 dia, não com o TTL da config', () => {
    const token = service.signAccessToken({ ...baseClaims, email: DEMO_EMAIL });
    const claims = service.verifyAccessToken(token);
    expect(claims.exp - claims.iat).toBe(ONE_DAY);
  });
});

/**
 * A exceção de TTL da conta de demo do totem (D-LONGSESS-01). O e-mail está
 * hardcoded no serviço de propósito; estes casos travam o comportamento — em
 * especial o "qualquer outro e-mail não é afetado", que é a razão de existir um
 * `if` em vez de subir o `ACCESS_TOKEN_TTL` global.
 */
describe('accessTokenTtlFor', () => {
  it('devolve 1 dia para a conta de demo', () => {
    expect(accessTokenTtlFor(DEMO_EMAIL, 900)).toBe(ONE_DAY);
  });

  it('devolve o TTL default para qualquer outro e-mail', () => {
    expect(accessTokenTtlFor('someone@example.com', 900)).toBe(900);
    // Domínio parecido não conta: a comparação é do e-mail inteiro.
    expect(accessTokenTtlFor('outro@febraban2026.com.br', 900)).toBe(900);
  });

  it('normaliza caixa e espaços em volta', () => {
    expect(accessTokenTtlFor('  DEMO@Febraban2026.com.BR  ', 900)).toBe(ONE_DAY);
  });
});
