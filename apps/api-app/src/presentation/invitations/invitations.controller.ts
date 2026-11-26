import { Controller, Get, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import { Public } from '../../common/public.decorator';
import { GatewayOriginGuard } from '../../common/guards/gateway-origin.guard';
import { ValidationError } from '../../domain/errors';
import {
  AcceptInvitationUseCase,
  GetInvitationUseCase,
} from '../../application/invitation/accept-invitation.usecase';
import { AcceptInvitationSchema, type InvitationPreviewDto } from './dto/accept-invitation.dto';

/**
 * Superfície pública do aceite de convite. Externamente `/app/invitations/*` —
 * o proxy do gateway usa `prefix: '/app'` com `rewritePrefix: ''`.
 *
 * É a única rota da `api-app` que ESCREVE (usuário + senha) sem sessão alguma.
 * Daí as três camadas, que são independentes e não se substituem:
 *
 * - `@Public()` — o `GatewayContextGuard` global não exige tenant nem roles,
 *   porque quem aceita ainda não tem nenhum dos dois;
 * - `GatewayOriginGuard` — mas segue exigindo a prova de que a requisição veio
 *   pelo gateway. Sem ele, `@Public()` deixaria esta rota alcançável por
 *   qualquer um que enxergasse o serviço na rede interna. É exatamente o buraco
 *   que a T16 fechou: o guard global só checava origem DEPOIS do early-return
 *   de `isPublic`;
 * - `ThrottlerGuard` — limita a marteladas automatizadas.
 *
 * **Nenhuma sessão é emitida no aceite** (D10): nem token, nem cookie. Quem
 * acabou de definir a senha vai para o login normal, que já existe na
 * `api-auth` com o rate limit dele. Replicar contrato de sessão numa rota
 * pública da `api-app` duplicaria a parte mais delicada da auth para economizar
 * uma tela.
 *
 * O erro→HTTP não tem mapa: `DomainError` declara `httpStatus` como membro
 * abstrato e o `DomainExceptionFilter` global honra o valor. `InvitationInvalid`
 * ⇒ 410 nas QUATRO causas (o status não pode diferenciar o que a mensagem
 * esconde), `InvitationSeatUnavailable` ⇒ 409 (distinguível de propósito, D11),
 * `WeakPassword` ⇒ 422.
 */
@Controller('invitations')
@Public()
@UseGuards(GatewayOriginGuard, ThrottlerGuard)
export class InvitationsController {
  constructor(
    private readonly getInvitation: GetInvitationUseCase,
    private readonly acceptInvitation: AcceptInvitationUseCase,
  ) {}

  @Get(':token')
  @HttpCode(200)
  async validate(@Param('token') token: string): Promise<InvitationPreviewDto> {
    return this.getInvitation.execute({ token });
  }

  @Post(':token/accept')
  @HttpCode(201)
  async accept(@Param('token') token: string, @Req() req: Request): Promise<void> {
    const parsed = AcceptInvitationSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }

    // 201 sem corpo, de propósito. O `userId` que o use case devolve não sobe:
    // não serve a nada no front (não há sessão a montar, D10) e é identificador
    // interno saindo por uma rota anônima. O front redireciona para o login.
    await this.acceptInvitation.execute({
      token,
      name: parsed.data.name,
      password: parsed.data.password,
    });
  }
}
