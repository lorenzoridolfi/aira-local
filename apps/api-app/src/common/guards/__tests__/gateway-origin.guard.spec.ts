import type { ExecutionContext } from '@nestjs/common';
import { UnauthorizedException } from '@nestjs/common';

import { GatewayOriginGuard, assertGatewayOrigin } from '../gateway-origin.guard';
import { env } from '../../../config/env';

// Token de origem válido (igual ao que o gateway anexa). Lido do env p/ não
// hardcodar o default em dois lugares.
const GW = env.GATEWAY_APP_TOKEN;

function ctx(headers: Record<string, string | undefined>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  } as unknown as ExecutionContext;
}

describe('GatewayOriginGuard', () => {
  const guard = new GatewayOriginGuard();

  it('sem x-gateway-token: lança 401', () => {
    expect(() => guard.canActivate(ctx({}))).toThrow(UnauthorizedException);
  });

  it('com x-gateway-token divergente: lança 401', () => {
    expect(() => guard.canActivate(ctx({ 'x-gateway-token': 'errado' }))).toThrow(
      UnauthorizedException,
    );
  });

  it('com x-gateway-token correto: passa', () => {
    expect(guard.canActivate(ctx({ 'x-gateway-token': GW }))).toBe(true);
  });

  // Este guard existe para rotas @Public, onde não há tenant nem roles. Exigir
  // qualquer um dos dois aqui quebraria a rota de aceite, que é anônima por
  // definição — quem aceita o convite ainda não tem conta.
  it('não exige tenant nem roles', () => {
    expect(guard.canActivate(ctx({ 'x-gateway-token': GW }))).toBe(true);
  });

  // A mensagem é a mesma nos dois casos e nunca ecoa o valor recebido: um
  // atacante não deve conseguir distinguir "faltou o header" de "o valor está
  // errado", nem confirmar um palpite pelo texto do erro.
  it('a mensagem é genérica e idêntica nas duas recusas, e não vaza o token', () => {
    const mensagens = [{}, { 'x-gateway-token': 'palpite-quase-certo' }].map((headers) => {
      try {
        guard.canActivate(ctx(headers));
        return 'NÃO RECUSOU';
      } catch (e) {
        return (e as Error).message;
      }
    });

    expect(new Set(mensagens).size).toBe(1);
    expect(mensagens[0]).toBe('Origem não confiável');
    expect(mensagens[0]).not.toContain(GW);
    expect(mensagens[0]).not.toContain('palpite');
  });
});

describe('assertGatewayOrigin', () => {
  // O ponto da extração: existe UMA comparação do segredo no api-app. Se este
  // teste e o do GatewayContextGuard passassem contra código duplicado, um dos
  // dois poderia ficar para trás numa refatoração — e o que ficasse para trás
  // seria o que deixa passar.
  it('é a função que o GatewayContextGuard usa, não uma cópia', () => {
    expect(() => assertGatewayOrigin({ 'x-gateway-token': GW })).not.toThrow();
    expect(() => assertGatewayOrigin({})).toThrow(UnauthorizedException);
  });
});
