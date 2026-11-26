"""Aplicação da Capacidade do tenant: grupos, personas por grupo e pesquisas quali.

Chamado pelas rotas ANTES de gravar ou de chamar a LLM. Não faz nada quando:
- quem pede é MJV (mjv-admin/mjv-member atuando no cliente ignoram os tetos);
- a ferramenta do teto está desligada no tenant (Personas; para pesquisas,
  também a Pesquisa Quali) — o teto só vale com ela ligada;
- o teto não está definido (ilimitado) — aí nem a contagem roda.

Pedido acima do que cabe é recusado INTEIRO (`LimiteCapacidadeAtingido`, 422):
não há geração parcial.

⚠️ A verificação não é atômica com a escrita: dois pedidos simultâneos podem
passar juntos do teto. Aceito de propósito — o teto é comercial, não de
segurança, e trancar a contagem exigiria lock por tenant em toda geração.
"""

from __future__ import annotations

from typing import Optional

from personas_sinteticas_quali.domain.capacidade import CapacidadeTenant

from personas_sinteticas_quali.domain.errors import LimiteCapacidadeAtingido
from personas_sinteticas_quali.ports import CapacidadeTenantReader


class CapacidadeService:
    def __init__(self, reader: CapacidadeTenantReader) -> None:
        self._reader = reader

    async def verificar_novo_grupo(self, tenant_id: str, *, is_mjv: bool) -> None:
        if is_mjv:
            return
        cap = await self._reader.obter(tenant_id)
        if not cap.personas_ligada or cap.grupos_max is None:
            return
        em_uso = await self._reader.contar_grupos(tenant_id)
        if em_uso + 1 > cap.grupos_max:
            raise LimiteCapacidadeAtingido(
                recurso="personas_grupos",
                limite=cap.grupos_max,
                em_uso=em_uso,
                message=f"Este cliente atingiu o limite de {cap.grupos_max} grupos de persona.",
            )

    async def verificar_personas_no_grupo(
        self,
        tenant_id: str,
        grupo_id: Optional[str],
        quantidade: int,
        *,
        is_mjv: bool,
    ) -> None:
        # Sem grupo real (só o rótulo legado `grupo`) não há teto por grupo.
        if is_mjv or not grupo_id:
            return
        cap = await self._reader.obter(tenant_id)
        if not cap.personas_ligada or cap.personas_por_grupo_max is None:
            return
        em_uso = await self._reader.contar_personas_do_grupo(grupo_id)
        if em_uso + quantidade > cap.personas_por_grupo_max:
            restam = max(cap.personas_por_grupo_max - em_uso, 0)
            raise LimiteCapacidadeAtingido(
                recurso="personas_por_grupo",
                limite=cap.personas_por_grupo_max,
                em_uso=em_uso,
                message=(
                    f"Este grupo comporta no máximo {cap.personas_por_grupo_max} personas "
                    f"(restam {restam})."
                ),
            )

    # ── Pesquisas quali ──────────────────────────────────────────────────────
    # Conta 1 por clique (lote), não por grupo: as linhas de um mesmo setup
    # dividem o `lote_id`. Rascunho e pesquisa excluída não contam.

    async def verificar_nova_pesquisa(self, tenant_id: str, *, is_mjv: bool) -> None:
        """Clique em "Criar questionário"/"Usar questionário salvo": cabe mais uma?"""
        if is_mjv:
            return
        cap = await self._reader.obter(tenant_id)
        if not cap.quali_ligada or cap.pesquisas_max is None:
            return
        await self._recusar_se_cheio(tenant_id, cap)

    async def verificar_inicio_pesquisa(
        self, tenant_id: str, entrevista_id: str, *, is_mjv: bool
    ) -> None:
        """Início real da pesquisa. Grupo de um lote que já tem pesquisa iniciada
        não consome vaga de novo — o clique já foi contado."""
        if is_mjv:
            return
        cap = await self._reader.obter(tenant_id)
        if not cap.quali_ligada or cap.pesquisas_max is None:
            return
        if await self._reader.lote_ja_contado(tenant_id, entrevista_id):
            return
        await self._recusar_se_cheio(tenant_id, cap)

    async def lote_em_aberto(self, tenant_id: str, lote_id: str) -> bool:
        """Lote ainda sem pesquisa iniciada: pode receber rascunhos do mesmo clique.

        Vale para MJV também — o lote não é teto, é o agrupador que o teto usa.
        Lote fechado vira lote novo (no `/lote`) ou nenhum (no `/setup`): sem
        isso, reaproveitar o lote de uma pesquisa já feita daria pesquisas novas
        que não consomem vaga.
        """
        return not await self._reader.lote_iniciado(tenant_id, lote_id)

    async def _recusar_se_cheio(self, tenant_id: str, cap: CapacidadeTenant) -> None:
        em_uso = await self._reader.contar_pesquisas(tenant_id)
        if em_uso + 1 > cap.pesquisas_max:
            raise LimiteCapacidadeAtingido(
                recurso="pesquisas_quali",
                limite=cap.pesquisas_max,
                em_uso=em_uso,
                message=f"Este cliente atingiu o limite de {cap.pesquisas_max} pesquisas quali.",
            )
