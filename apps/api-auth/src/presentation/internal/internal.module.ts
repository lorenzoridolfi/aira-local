import { Module } from '@nestjs/common';
import { InternalRolesController } from './internal-roles.controller';

/**
 * A integração Keycloak Admin foi removida (ver .specs/features/remover-keycloak).
 * O controller expõe apenas stubs 501 (protegidos por x-internal-token) até a
 * reimplementação, portanto este módulo não fia nenhum provider/infra.
 */
@Module({
  controllers: [InternalRolesController],
})
export class InternalModule {}
