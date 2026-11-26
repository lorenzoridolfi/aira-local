import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import {
  MJV_ASSIGNMENT_REPOSITORY,
  type MjvAssignmentRepository,
} from '../../domain/mjv-assignment/mjv-assignment.repository';

interface RequisicaoComCliente {
  headers: Record<string, string | undefined>;
  params?: Record<string, string | undefined>;
  user?: { roles?: readonly string[] };
}

/**
 * Guard de AUTORIZAÇÃO por atribuição (SET-10 de
 * `.specs/features/settings-somente-mjv-admin/spec.md`): o `mjv-member` só age
 * sobre cliente ao qual está associado em `mjv_customer_assignments`.
 *
 * Existe porque o `RolesGuard` só olha a role: com ele sozinho, um `mjv-member`
 * lia/geria qualquer cliente trocando o `:customerId` da URL (IDOR) — o
 * `resolveManagedCustomerId` honra o parâmetro para qualquer perfil MJV.
 *
 * Roda DEPOIS do `RolesGuard` (`@UseGuards(RolesGuard, MjvMemberAssignmentGuard)`):
 * a role já foi aceita aqui, falta só a associação.
 *
 * Só consulta o banco para `mjv-member` sem `mjv-admin`. O `mjv-admin` administra
 * qualquer cliente; o `customer-admin` já é escopado ao próprio tenant pelo
 * `@ManagedCustomerId()` (o parâmetro é inerte para ele), então consultar seria
 * I/O sem efeito.
 *
 * O id do usuário é o `x-user-sub` — mesma fonte do `ListCustomersUseCase`: o
 * gateway re-deriva do JWT (`sub` = `public.users.id`), então não é forjável.
 * Sem sub, sem parâmetro de cliente ou sem atribuição → 403, nunca "passa".
 */
@Injectable()
export class MjvMemberAssignmentGuard implements CanActivate {
  constructor(
    @Inject(MJV_ASSIGNMENT_REPOSITORY)
    private readonly assignmentRepo: MjvAssignmentRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<RequisicaoComCliente>();
    const roles = req.user?.roles ?? [];

    if (!roles.includes('mjv-member') || roles.includes('mjv-admin')) {
      return true;
    }

    const userSub = req.headers['x-user-sub']?.trim();
    const customerId = (req.params?.customerId ?? req.params?.id)?.trim();
    if (!userSub || !customerId) {
      throw new ForbiddenException('Acesso negado: cliente não atribuído');
    }

    const associado = await this.assignmentRepo.existsAssignment(userSub, customerId);
    if (!associado) {
      throw new ForbiddenException('Acesso negado: cliente não atribuído');
    }
    return true;
  }
}
