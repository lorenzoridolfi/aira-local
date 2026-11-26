import type { CustomerStatus } from '../../../../domain/customer/customer-account.entity';
import type { FeatureFlag } from '../../../../domain/shared/feature-flag.types';

export interface OrganizationInfoDto {
  id: string;
  name: string;
  status: CustomerStatus;
}

export interface OrganizationSeatsDto {
  /**
   * Usuários `active` + convites pendentes não expirados (RN-CLA-005) — a MESMA
   * contagem que bloqueia o convite, hoje centralizada no `GetSeatUsageUseCase`.
   * Deliberadamente não é o `kpis.membersUsed` do overview MJV, que é
   * `_count.users` cru e inclui `removed`/`disabled`: exibir uma conta enquanto
   * se aplica outra produz a tela que diz "10/10" e mesmo assim aceita o
   * convite — ou o inverso.
   *
   * A fórmula mudou em 11/09/2026: `pending` deixou de ser um status de usuário
   * e virou linha em `invitations` (D1). O que a conta significa é o mesmo —
   * assentos comprometidos — e é por isso que o número não saltou.
   */
  used: number;
  /**
   * `null` = **plano sem teto**. Nunca aplicar limite nesse caso.
   *
   * ⚠️ Já foi `number` com `?? 0`, e o `0` era ambíguo: significava tanto "plano
   * sem teto" quanto "zero assentos". A coerção vinha de `kpis.seatsLimit` e foi
   * preservada por uma entrega inteira para não mexer na tela — até produzir
   * exatamente o bug que escondia. Medido em 14/09/2026 com o tenant de UAT, que
   * não tem plano: o backend devolvia `limit: null` (sem teto, e de fato **não**
   * bloqueia — `invite-customer-members.usecase.ts:91` só aplica cap quando
   * `limit != null`), o DTO achatava para `0`, e o front lia "zero assentos" e
   * desabilitava o convite. Um Customer Admin sem plano não conseguia convidar
   * ninguém, enquanto o painel MJV mostrava assentos livres.
   *
   * Quem consome precisa distinguir os dois: `0` é zero assentos e bloqueia;
   * `null` é sem teto e libera.
   */
  limit: number | null;
}

export interface OrganizationPlanDto {
  /**
   * Só o nome. As tools saíram do plano (spec `ferramentas-so-no-tenant`,
   * FT-05): a matriz de permissões do membro lista todas as ferramentas.
   */
  name: string;
}

export interface OrganizationMemberDto {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  lastAccessAt: string | null;
  /**
   * Flags individuais do membro. `null`/ausente = nenhuma gravada, o que o
   * front lê como tudo ligado (default permissivo).
   *
   * Sem este campo a matriz da Visão geral mostrava as três tools ligadas para
   * todo mundo — inclusive para quem tinha uma revogada.
   */
  featureFlags?: FeatureFlag[] | null;
}

/**
 * Payload da Visão geral do Customer Admin.
 *
 * Recorte deliberado do `CustomerOverviewDto`: nada de `mrrBrl`, `marginBrl`,
 * `aiCostBrl`, tokens ou storage. Os KPIs financeiros pertencem ao painel MJV, e
 * o corte acontece aqui — na apresentação — sem tocar no use case de leitura.
 */
export interface OrganizationOverviewDto {
  organization: OrganizationInfoDto;
  seats: OrganizationSeatsDto;
  plan: OrganizationPlanDto | null;
  members: OrganizationMemberDto[];
}
