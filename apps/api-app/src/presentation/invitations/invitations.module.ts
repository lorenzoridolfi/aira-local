import { Module } from '@nestjs/common';
import { PersistenceModule } from '../../infrastructure/persistence/persistence.module';
import { InvitationsController } from './invitations.controller';
import {
  AcceptInvitationUseCase,
  GetInvitationUseCase,
} from '../../application/invitation/accept-invitation.usecase';
import { PasswordService } from '../../infrastructure/users/password.service';

/**
 * ⚠️ `PasswordService` é provido AQUI, e não importado do `UsersModule`
 * (ponto aberto 4, medido em 11/09/2026): o `UsersModule` o declara em
 * `providers` mas **não** o exporta, então importá-lo não o tornaria injetável.
 *
 * Provê-lo de novo é seguro porque a classe não tem estado nem dependência —
 * é uma casca sobre `argon2` com os parâmetros de custo no default da lib. Duas
 * instâncias produzem e verificam os mesmos hashes. A alternativa (exportar do
 * `UsersModule`) mexeria num módulo que tem middleware interno próprio, para
 * ganhar nada.
 */
@Module({
  imports: [PersistenceModule],
  controllers: [InvitationsController],
  providers: [GetInvitationUseCase, AcceptInvitationUseCase, PasswordService],
})
export class InvitationsModule {}
