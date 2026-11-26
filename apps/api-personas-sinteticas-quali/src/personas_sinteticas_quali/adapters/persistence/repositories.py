"""Implementações concretas dos ports de repositório (SQLAlchemy async).

Portam as funções de personas/grupos/preview de `db.py` para async, sobre uma
`AsyncSession` compartilhada (a Unit of Work controla commit/rollback). As
práticas de consulta (agregações array_agg, isolamento por user_id) ficam aqui —
detalhe de infraestrutura invisível para application/domain.
"""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timedelta
from typing import Optional

from sqlalchemy import delete, distinct, func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from personas_sinteticas_quali.adapters.persistence.mappers import (
    entrevista_to_domain,
    entrevista_to_orm,
    grupo_to_domain,
    grupo_to_orm,
    persona_to_domain,
    persona_to_orm,
    preview_to_domain,
    resposta_to_domain,
    sintese_pergunta_to_domain,
    sintese_to_domain,
    status_persona_to_domain,
    _dumps,
)
from personas_sinteticas_quali.adapters.persistence.models import (
    Entrevista as EntrevistaORM,
    EntrevistaPersonaStatus as StatusORM,
    GrupoPersona as GrupoORM,
    Persona as PersonaORM,
    PreviewPersona as PreviewORM,
    RespostaEntrevista as RespostaORM,
    Setting as SettingORM,
    SinteseEntrevista as SinteseORM,
    SinteseGeralEntrevista as SinteseGeralORM,
    SintesePergunta as SintesePerguntaORM,
)
from personas_sinteticas_quali.adapters.persistence.tenant_resolution import (
    tenant_do_dono,
)
from personas_sinteticas_quali.domain import (
    STATUS_RASCUNHO,
    Entrevista,
    EntrevistaPersonaStatus,
    GrupoPersona,
    Persona,
    PreviewPersona,
    RespostaEntrevista,
    SinteseEntrevista,
    SintesePergunta,
    TenantNaoResolvido,
)
from personas_sinteticas_quali.domain.persona_dados import safe_json_load, sem_nul


class SQLAlchemyPersonaRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    async def listar(self, user_id: str) -> list[Persona]:
        rows = (
            await self._s.execute(
                select(PersonaORM)
                .where(PersonaORM.user_id == user_id)
                .order_by(PersonaORM.criado_em.desc())
            )
        ).scalars().all()
        return [persona_to_domain(r) for r in rows]

    async def obter(self, persona_id: str, user_id: str) -> Optional[Persona]:
        row = (
            await self._s.execute(
                select(PersonaORM)
                .where(PersonaORM.id == persona_id)
                .where(PersonaORM.user_id == user_id)
            )
        ).scalar_one_or_none()
        return persona_to_domain(row) if row else None

    async def por_ids(self, ids: list[str], user_id: Optional[str] = None) -> list[Persona]:
        if not ids:
            return []
        stmt = select(PersonaORM).where(PersonaORM.id.in_(ids))
        if user_id is not None:
            stmt = stmt.where(PersonaORM.user_id == user_id)
        rows = (await self._s.execute(stmt)).scalars().all()
        return [persona_to_domain(r) for r in rows]

    async def por_grupo(self, grupo_id: str) -> list[Persona]:
        rows = (
            await self._s.execute(
                select(PersonaORM)
                .where(PersonaORM.grupo_id == grupo_id)
                .order_by(PersonaORM.criado_em.desc())
            )
        ).scalars().all()
        return [persona_to_domain(r) for r in rows]

    async def para_entrevista(
        self, tenant_id: str, persona_ids: Optional[list[str]] = None
    ) -> list[Persona]:
        # Escopo do TENANT, não do dono: a tela oferece as personas do cliente
        # inteiro (grupos são listados por tenant). Filtrar por `user_id` zerava
        # a pesquisa de quem escolhia personas criadas por outro usuário — ou por
        # um MJV atendendo o cliente — com "Nenhuma persona encontrada".
        stmt = select(PersonaORM).where(PersonaORM.tenant_id == tenant_id)
        if persona_ids:
            stmt = stmt.where(PersonaORM.id.in_(persona_ids))
        rows = (await self._s.execute(stmt)).scalars().all()
        return [persona_to_domain(r) for r in rows]

    async def escopo_de(self, persona_ids: list[str]) -> dict[str, dict]:
        """Tenant e dono de cada id, SEM filtro de escopo — só para diagnóstico.

        Responde "por que esta persona ficou de fora?" no log, sem devolver dado
        de persona: só as duas colunas que decidem o escopo.
        """
        if not persona_ids:
            return {}
        rows = (
            await self._s.execute(
                select(PersonaORM.id, PersonaORM.tenant_id, PersonaORM.user_id)
                .where(PersonaORM.id.in_(persona_ids))
            )
        ).all()
        return {
            str(r.id): {"tenant_id": str(r.tenant_id), "user_id": str(r.user_id)}
            for r in rows
        }

    async def _tenant_efetivo(self, persona: Persona) -> str:
        """Tenant da linha: o informado pelo caminho de escrita, ou o do dono.

        Nunca devolve o tenant constante de dev. Quando nem o request nem
        `public.users` sabem dizer o tenant, é `TenantNaoResolvido` — gravar no
        balde errado é pior do que não gravar.
        """
        tenant_id = (persona.tenant_id or "").strip()
        if tenant_id:
            return tenant_id
        resolvido = await tenant_do_dono(self._s, persona.user_id)
        if not resolvido:
            raise TenantNaoResolvido(
                f"persona {persona.id}: sem tenant informado e sem dono "
                f"resolvivel em public.users (user_id={persona.user_id})"
            )
        return resolvido

    async def criar(self, persona: Persona) -> Persona:
        row = persona_to_orm(persona)
        row.tenant_id = await self._tenant_efetivo(persona)
        self._s.add(row)
        await self._s.flush()
        return persona_to_domain(row)

    async def inserir(self, persona: Persona) -> None:
        row = persona_to_orm(persona)
        row.tenant_id = await self._tenant_efetivo(persona)
        self._s.add(row)
        await self._s.flush()

    async def _apagar_filhos_persona(self, persona_ids: list[str]) -> None:
        """Remove as linhas-filhas com FK ON DELETE RESTRICT para a persona.

        `respostas_entrevista` e `entrevista_persona_status` referenciam
        `personas.id` com RESTRICT (migration k1f2a3b4c5d6), o que bloqueia a
        exclusão de personas já entrevistadas. Apagamos as filhas na mesma
        transação antes de excluir a persona.
        """
        if not persona_ids:
            return
        await self._s.execute(
            delete(RespostaORM).where(RespostaORM.persona_id.in_(persona_ids))
        )
        await self._s.execute(
            delete(StatusORM).where(StatusORM.persona_id.in_(persona_ids))
        )

    async def deletar(self, persona_id: str, user_id: str) -> bool:
        row = (
            await self._s.execute(
                select(PersonaORM)
                .where(PersonaORM.id == persona_id)
                .where(PersonaORM.user_id == user_id)
            )
        ).scalar_one_or_none()
        if not row:
            return False
        await self._apagar_filhos_persona([persona_id])
        await self._s.delete(row)
        return True

    async def atualizar_grupo(
        self, persona_id: str, grupo: Optional[str], user_id: Optional[str] = None
    ) -> bool:
        grupo_val = grupo.strip() if isinstance(grupo, str) and grupo.strip() else None
        row = (
            await self._s.execute(
                select(PersonaORM)
                .where(PersonaORM.id == persona_id)
                .where(PersonaORM.user_id == user_id)
            )
        ).scalar_one_or_none()
        if not row:
            return False
        row.grupo = grupo_val
        return True

    async def atualizar_calibracao(
        self,
        persona_id: str,
        dados: dict,
        prompt_simulacao: Optional[str] = None,
        user_id: Optional[str] = None,
    ) -> None:
        row = (
            await self._s.execute(
                select(PersonaORM)
                .where(PersonaORM.id == persona_id)
                .where(PersonaORM.user_id == user_id)
            )
        ).scalar_one_or_none()
        if row:
            row.dados = _dumps(dados)
            row.prompt_simulacao = prompt_simulacao

    async def bulk_delete(self, ids: list[str], user_id: Optional[str] = None) -> int:
        if not ids:
            return 0
        # Só cascateia/exclui as personas que pertencem ao usuário (isolamento).
        owned = list(
            (
                await self._s.execute(
                    select(PersonaORM.id)
                    .where(PersonaORM.id.in_(ids))
                    .where(PersonaORM.user_id == user_id)
                )
            ).scalars()
        )
        if not owned:
            return 0
        await self._apagar_filhos_persona(owned)
        result = await self._s.execute(
            delete(PersonaORM)
            .where(PersonaORM.id.in_(owned))
            .where(PersonaORM.user_id == user_id)
        )
        return result.rowcount

    async def bulk_grupo(
        self, ids: list[str], grupo: Optional[str], user_id: Optional[str] = None
    ) -> int:
        if not ids:
            return 0
        grupo_val = grupo.strip() if isinstance(grupo, str) and grupo.strip() else None
        result = await self._s.execute(
            update(PersonaORM)
            .where(PersonaORM.id.in_(ids))
            .where(PersonaORM.user_id == user_id)
            .values(grupo=grupo_val)
        )
        return result.rowcount

    async def ids_em_pesquisa_ativa(self, ids: list[str]) -> list[str]:
        """Subconjunto de `ids` com entrevistas em status 'processando'."""
        return list((await self.bloqueios_em_pesquisa_ativa(ids)).keys())

    async def bloqueios_em_pesquisa_ativa(self, ids: list[str]) -> dict[str, list[str]]:
        """Mapa persona_id → [entrevista_ids ativas] (status 'processando')."""
        if not ids:
            return {}
        rows = (
            await self._s.execute(
                select(StatusORM.persona_id, EntrevistaORM.id)
                .join(EntrevistaORM, EntrevistaORM.id == StatusORM.entrevista_id)
                .where(StatusORM.persona_id.in_(ids))
                .where(EntrevistaORM.status == "processando")
            )
        ).all()
        result: dict[str, list[str]] = {}
        for persona_id, entrevista_id in rows:
            if persona_id is not None:
                result.setdefault(persona_id, []).append(entrevista_id)
        return result


class SQLAlchemyGrupoRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    async def listar(self, tenant_id: str) -> list[dict]:
        rows = (
            await self._s.execute(
                select(
                    GrupoORM,
                    func.array_agg(PersonaORM.id),
                    func.count(PersonaORM.id),
                    func.max(PersonaORM.criado_em),
                )
                .outerjoin(
                    PersonaORM,
                    (PersonaORM.grupo_id == GrupoORM.id)
                    & (PersonaORM.user_id == GrupoORM.user_id),
                )
                .where(GrupoORM.tenant_id == tenant_id)
                .group_by(GrupoORM.id)
                .order_by(GrupoORM.criado_em.desc())
            )
        ).all()

        result: list[dict] = []
        for gp, persona_ids_raw, sample_count, generated_at in rows:
            g = grupo_to_domain(gp)
            persona_ids = [pid for pid in (persona_ids_raw or []) if pid is not None]
            result.append(
                {
                    "id": g.id,
                    "label": g.label,
                    "description": g.description or "",
                    "tipo": g.tipo,
                    "tags": g.tags or [],
                    "attributes": g.attributes,
                    "participantes": g.participantes,
                    "briefing": g.briefing,
                    "persona_ids": persona_ids,
                    "sample_count": sample_count,
                    "generated_at": generated_at,
                    "created_at": g.criado_em,
                }
            )
        return result

    async def obter(self, grupo_id: str, user_id: str) -> Optional[GrupoPersona]:
        row = (
            await self._s.execute(
                select(GrupoORM)
                .where(GrupoORM.id == grupo_id)
                .where(GrupoORM.user_id == user_id)
            )
        ).scalar_one_or_none()
        return grupo_to_domain(row) if row else None

    async def obter_do_tenant(self, grupo_id: str, tenant_id: str) -> Optional[GrupoPersona]:
        row = (
            await self._s.execute(
                select(GrupoORM)
                .where(GrupoORM.id == grupo_id)
                .where(GrupoORM.tenant_id == tenant_id)
            )
        ).scalar_one_or_none()
        return grupo_to_domain(row) if row else None

    async def criar(self, grupo: GrupoPersona) -> GrupoPersona:
        row = grupo_to_orm(grupo)
        self._s.add(row)
        await self._s.flush()
        return grupo_to_domain(row)

    async def atualizar(
        self,
        grupo_id: str,
        tenant_id: str,
        *,
        label: Optional[str] = None,
        description: Optional[str] = None,
        tags: Optional[list] = None,
        attributes: Optional[dict] = None,
    ) -> Optional[GrupoPersona]:
        # Escopo por tenant (não por user_id): grupo é compartilhado no tenant.
        row = (
            await self._s.execute(
                select(GrupoORM)
                .where(GrupoORM.id == grupo_id)
                .where(GrupoORM.tenant_id == tenant_id)
            )
        ).scalar_one_or_none()
        if not row:
            return None
        if label is not None:
            row.label = label
        if description is not None:
            row.description = description
        if tags is not None:
            row.tags = tags
        if attributes is not None:
            row.attributes = _dumps(attributes)
        row.atualizado_em = datetime.now().isoformat()
        await self._s.flush()
        return grupo_to_domain(row)

    async def deletar(self, grupo_id: str, tenant_id: str) -> bool:
        # Escopo por tenant (não por user_id): qualquer membro do tenant pode
        # remover o grupo, independente de quem o criou.
        row = (
            await self._s.execute(
                select(GrupoORM)
                .where(GrupoORM.id == grupo_id)
                .where(GrupoORM.tenant_id == tenant_id)
            )
        ).scalar_one_or_none()
        if not row:
            return False
        # Desassocia as personas antes de remover o grupo.
        await self._s.execute(
            update(PersonaORM).where(PersonaORM.grupo_id == grupo_id).values(grupo_id=None)
        )
        await self._s.delete(row)
        return True

    async def entrevistas_ativas_do_grupo(self, grupo_id: str) -> list[str]:
        persona_ids_sq = select(PersonaORM.id).where(PersonaORM.grupo_id == grupo_id).subquery()
        rows = (
            await self._s.execute(
                select(distinct(EntrevistaORM.id))
                .join(StatusORM, StatusORM.entrevista_id == EntrevistaORM.id)
                .where(StatusORM.persona_id.in_(select(persona_ids_sq)))
                .where(EntrevistaORM.status == "processando")
            )
        ).scalars().all()
        return list(rows)


class SQLAlchemyPreviewRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    async def salvar(
        self,
        perfis: list[dict],
        *,
        instrucoes: Optional[str] = None,
        grupo: Optional[str] = None,
        user_id: Optional[str] = None,
        tenant_id: Optional[str] = None,
    ) -> None:
        import uuid

        now = datetime.now().isoformat()
        # Resolvido UMA vez, antes do loop: todos os perfis do lote são do mesmo
        # dono, e a rede por `public.users` não precisa de um SELECT por linha.
        tenant_efetivo = (tenant_id or "").strip() or await tenant_do_dono(
            self._s, user_id
        )
        if not tenant_efetivo:
            raise TenantNaoResolvido(
                "preview: sem tenant informado e sem dono resolvivel em "
                f"public.users (user_id={user_id})"
            )
        await self._s.execute(delete(PreviewORM).where(PreviewORM.user_id == user_id))
        for perfil in perfis:
            self._s.add(
                PreviewORM(
                    id=str(uuid.uuid4()),
                    perfil=_dumps(perfil),
                    criado_em=now,
                    instrucoes=instrucoes,
                    grupo=grupo,
                    user_id=user_id,
                    tenant_id=tenant_efetivo,
                )
            )
        await self._s.flush()

    async def listar(self, user_id: str) -> list[PreviewPersona]:
        rows = (
            await self._s.execute(
                select(PreviewORM)
                .where(PreviewORM.user_id == user_id)
                .order_by(PreviewORM.criado_em.asc())
            )
        ).scalars().all()
        return [preview_to_domain(r) for r in rows]

    async def atualizar(self, preview_id: str, perfil: dict, user_id: str) -> bool:
        row = (
            await self._s.execute(
                select(PreviewORM)
                .where(PreviewORM.id == preview_id)
                .where(PreviewORM.user_id == user_id)
            )
        ).scalar_one_or_none()
        if not row:
            return False
        row.perfil = _dumps(perfil)
        return True

    async def deletar(self, preview_id: str, user_id: str) -> bool:
        row = (
            await self._s.execute(
                select(PreviewORM)
                .where(PreviewORM.id == preview_id)
                .where(PreviewORM.user_id == user_id)
            )
        ).scalar_one_or_none()
        if not row:
            return False
        await self._s.delete(row)
        return True

    async def limpar(self, user_id: str) -> int:
        result = await self._s.execute(
            delete(PreviewORM).where(PreviewORM.user_id == user_id)
        )
        return result.rowcount


def _resposta_enriquecida(r) -> dict:
    """Reproduz o dict do original: todas as colunas da resposta + persona_nome/dados.

    Usado por `respostas_por_persona`/`dados_para_pdf` (projeções de leitura,
    fora do contrato de entidade — a persona vem do JOIN e não pertence à
    RespostaEntrevista).
    """
    return {
        **{c: getattr(r.RespostaEntrevista, c) for c in RespostaORM.__table__.columns.keys()},
        "persona_nome": r.persona_nome,
        "persona_dados": r.persona_dados,
    }


class SQLAlchemyEntrevistaRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    # --- CRUD ----------------------------------------------------------------

    async def listar(self, tenant_id: str) -> list[Entrevista]:
        rows = (
            await self._s.execute(
                select(EntrevistaORM)
                .where(EntrevistaORM.tenant_id == tenant_id)
                .where(EntrevistaORM.deletado_em.is_(None))
                # Rascunho é setup em andamento, não pesquisa.
                .where(EntrevistaORM.status.is_distinct_from(STATUS_RASCUNHO))
                .order_by(EntrevistaORM.criado_em.desc())
            )
        ).scalars().all()
        return [entrevista_to_domain(e) for e in rows]

    async def obter(self, entrevista_id: str, user_id: str) -> Optional[Entrevista]:
        e = (
            await self._s.execute(
                select(EntrevistaORM)
                .where(EntrevistaORM.id == entrevista_id)
                .where(EntrevistaORM.user_id == user_id)
                .where(EntrevistaORM.deletado_em.is_(None))
            )
        ).scalar_one_or_none()
        return entrevista_to_domain(e) if e else None

    async def obter_por_tenant(self, entrevista_id: str, tenant_id: str) -> Optional[Entrevista]:
        e = (
            await self._s.execute(
                select(EntrevistaORM)
                .where(EntrevistaORM.id == entrevista_id)
                .where(EntrevistaORM.tenant_id == tenant_id)
                .where(EntrevistaORM.deletado_em.is_(None))
            )
        ).scalar_one_or_none()
        return entrevista_to_domain(e) if e else None

    async def existe(self, entrevista_id: str, tenant_id: Optional[str] = None) -> bool:
        """A PK já está ocupada? Sem escopo de posse e SEM filtrar `deletado_em`.

        As duas omissões são intencionais: quem pergunta está prestes a fazer um
        `INSERT` com esse id (a adoção do `pesquisa_id`), e uma linha de outro
        tenant ou soft-deletada ocupa a PK do mesmo jeito. Filtrar aqui devolveria
        `False` para um id que faria a `INSERT` estourar.

        Com `tenant_id`, a única exceção é o rascunho vivo DESTE tenant: o início
        da pesquisa o promove (`promover_ou_criar`) em vez de inserir.
        """
        row = (
            await self._s.execute(
                select(
                    EntrevistaORM.status, EntrevistaORM.tenant_id, EntrevistaORM.deletado_em
                ).where(EntrevistaORM.id == entrevista_id)
            )
        ).one_or_none()
        if row is None:
            return False
        status, dono, deletado_em = row
        rascunho_proprio = (
            tenant_id is not None
            and status == STATUS_RASCUNHO
            and dono == tenant_id
            and deletado_em is None
        )
        return not rascunho_proprio

    async def obter_por_id(self, entrevista_id: str) -> Optional[Entrevista]:
        """Busca a entrevista só pelo id (sem escopo de posse). A autorização é
        responsabilidade do chamador; usado pela agregação de resultados."""
        e = (
            await self._s.execute(
                select(EntrevistaORM)
                .where(EntrevistaORM.id == entrevista_id)
                .where(EntrevistaORM.deletado_em.is_(None))
            )
        ).scalar_one_or_none()
        return entrevista_to_domain(e) if e else None

    async def resultado_agregado(self, entrevista_id: str) -> Optional[dict]:
        """Resultado agregado da pesquisa num ÚNICO round-trip, via a função
        `personas.f_resultado_entrevista(id)` (todos os dados de uma vez). Retorna
        o JSON já parseado, ou `None` se a entrevista não existe / foi excluída
        (`entrevista` nulo). Sem escopo de posse — autorização é do chamador."""
        raw = (
            await self._s.execute(
                text("SELECT personas.f_resultado_entrevista(:id)"),
                {"id": entrevista_id},
            )
        ).scalar()
        if raw is None:
            return None
        data = json.loads(raw) if isinstance(raw, str) else raw
        if not data or data.get("entrevista") is None:
            return None
        return data

    async def progresso(self, entrevista_id: str, user_id: str) -> Optional[dict]:
        e = (
            await self._s.execute(
                select(EntrevistaORM)
                .where(EntrevistaORM.id == entrevista_id)
                .where(EntrevistaORM.user_id == user_id)
                .where(EntrevistaORM.deletado_em.is_(None))
            )
        ).scalar_one_or_none()
        if not e:
            return None
        total = e.total_personas or 0
        processadas = e.processadas or 0
        percentual = (processadas / total * 100) if total > 0 else 0
        personas_status = (
            await self._s.execute(
                select(StatusORM)
                .where(StatusORM.entrevista_id == e.id)
                .order_by(StatusORM.iniciado_em)
            )
        ).scalars().all()
        return {
            "status": e.status,
            "total": total,
            "processadas": processadas,
            "percentual": round(percentual, 1),
            "personas": [
                {
                    "persona_id": p.persona_id,
                    "persona_nome": p.persona_nome,
                    "status": p.status,
                    "iniciado_em": p.iniciado_em,
                    "concluido_em": p.concluido_em,
                    "erro": p.erro,
                }
                for p in personas_status
            ],
        }

    async def criar(self, entrevista: Entrevista) -> None:
        self._s.add(entrevista_to_orm(entrevista))
        await self._s.flush()

    async def _rascunho(self, entrevista_id: str, tenant_id: Optional[str]):
        return (
            await self._s.execute(
                select(EntrevistaORM)
                .where(EntrevistaORM.id == entrevista_id)
                .where(EntrevistaORM.tenant_id == tenant_id)
                .where(EntrevistaORM.status == STATUS_RASCUNHO)
                .where(EntrevistaORM.deletado_em.is_(None))
            )
        ).scalar_one_or_none()

    async def promover_ou_criar(self, entrevista: Entrevista) -> Entrevista:
        """Início da pesquisa: vira pesquisa o rascunho do tenant com este id, se
        houver; senão, `INSERT` como antes do rascunho existir.

        O rascunho guarda `grupo_id`, `questionario`, `foco`, `introducao` e `guia`
        desde o setup; o que vier `None` na entrevista não apaga o que ele já tinha.
        Devolve a entrevista como ficou gravada — é dela que a entrevista lê o
        contexto da pesquisa quando o body do início não o trouxe.
        """
        row = await self._rascunho(entrevista.id, entrevista.tenant_id)
        if row is None:
            await self.criar(entrevista)
            return entrevista
        novo = entrevista_to_orm(entrevista)
        for campo in (
            "nome", "arquivo_path", "status", "criado_em", "total_personas",
            "processadas", "roteiro", "objetivo", "user_id", "tags",
        ):
            setattr(row, campo, getattr(novo, campo))
        for campo in ("questionario", "grupo_id", "foco", "introducao", "guia"):
            valor = getattr(novo, campo)
            if valor is not None:
                setattr(row, campo, valor)
        await self._s.flush()
        return entrevista_to_domain(row)

    async def salvar_questionario_rascunho(
        self,
        entrevista_id: str,
        tenant_id: str,
        questionario: list,
        *,
        roteiro_gerado: Optional[dict] = None,
    ) -> bool:
        """Sobrescreve o questionário do rascunho. `False` quando não há rascunho
        vivo deste tenant com o id (já iniciado, descartado ou de outro tenant).

        `roteiro_gerado` (`{foco, introducao, guia}`) vem só da geração do roteiro:
        quando presente, os três são sobrescritos juntos (uma geração nova sem
        introdução apaga a da anterior). A edição manual do questionário não o
        passa e não mexe neles.
        """
        row = await self._rascunho(entrevista_id, tenant_id)
        if row is None:
            return False
        row.questionario = questionario
        if roteiro_gerado is not None:
            row.foco = sem_nul(roteiro_gerado.get("foco"))
            row.introducao = sem_nul(roteiro_gerado.get("introducao"))
            row.guia = sem_nul(roteiro_gerado.get("guia"))
        await self._s.flush()
        return True

    async def descartar_rascunho(self, entrevista_id: str, tenant_id: str) -> bool:
        """Soft delete do rascunho. Pesquisa já iniciada não é tocada."""
        row = await self._rascunho(entrevista_id, tenant_id)
        if row is None:
            return False
        row.deletado_em = datetime.now().isoformat()
        await self._s.flush()
        return True

    async def listar_com_questionario(self, tenant_id: str, limite: int = 50) -> list[Entrevista]:
        """Pesquisas iniciadas do tenant que têm questionário para reaproveitar,
        da mais recente à mais antiga. As antigas só têm `roteiro`: quem chama
        converte."""
        rows = (
            await self._s.execute(
                select(EntrevistaORM)
                .where(EntrevistaORM.tenant_id == tenant_id)
                .where(EntrevistaORM.deletado_em.is_(None))
                .where(EntrevistaORM.status.is_distinct_from(STATUS_RASCUNHO))
                .where(
                    EntrevistaORM.questionario.is_not(None)
                    | EntrevistaORM.roteiro.is_not(None)
                )
                .order_by(EntrevistaORM.criado_em.desc(), EntrevistaORM.id)
                .limit(limite)
            )
        ).scalars().all()
        return [entrevista_to_domain(e) for e in rows]

    async def atualizar_status(
        self,
        entrevista_id: str,
        *,
        status: Optional[str] = None,
        total_personas: Optional[int] = None,
        processadas: Optional[int] = None,
    ) -> None:
        e = await self._s.get(EntrevistaORM, entrevista_id)
        if not e:
            return None
        if status is not None:
            e.status = status
        if total_personas is not None:
            e.total_personas = total_personas
        if processadas is not None:
            e.processadas = processadas
        return None

    async def incrementar_processadas(self, entrevista_id: str) -> None:
        await self._s.execute(
            update(EntrevistaORM)
            .where(EntrevistaORM.id == entrevista_id)
            .values(processadas=EntrevistaORM.processadas + 1)
        )

    async def atualizar(
        self,
        entrevista_id: str,
        tenant_id: str,
        *,
        nome: Optional[str] = None,
        roteiro: Optional[dict] = None,
        tags: Optional[list] = None,
        questionario: Optional[list] = None,
    ) -> Optional[Entrevista]:
        e = (
            await self._s.execute(
                select(EntrevistaORM)
                .where(EntrevistaORM.id == entrevista_id)
                .where(EntrevistaORM.tenant_id == tenant_id)
                .where(EntrevistaORM.deletado_em.is_(None))
            )
        ).scalar_one_or_none()
        if not e:
            return None
        if nome is not None:
            e.nome = nome
        if roteiro is not None:
            e.roteiro = _dumps(roteiro)
        if questionario is not None:
            e.questionario = questionario
        # None = não mexe; [] = remove todas (mesma regra do grupo).
        if tags is not None:
            e.tags = tags
        await self._s.flush()
        return entrevista_to_domain(e)

    async def soft_delete(self, entrevista_id: str, tenant_id: str) -> bool:
        e = (
            await self._s.execute(
                select(EntrevistaORM)
                .where(EntrevistaORM.id == entrevista_id)
                .where(EntrevistaORM.tenant_id == tenant_id)
            )
        ).scalar_one_or_none()
        if not e:
            return False
        if e.deletado_em is None:
            e.deletado_em = datetime.now().isoformat()
        return True

    async def deletar(self, entrevista_id: str, user_id: str) -> bool:
        e = (
            await self._s.execute(
                select(EntrevistaORM)
                .where(EntrevistaORM.id == entrevista_id)
                .where(EntrevistaORM.user_id == user_id)
            )
        ).scalar_one_or_none()
        if not e:
            return False
        await self._s.execute(
            delete(RespostaORM).where(RespostaORM.entrevista_id == entrevista_id)
        )
        await self._s.execute(
            delete(SinteseORM).where(SinteseORM.entrevista_id == entrevista_id)
        )
        await self._s.execute(
            delete(SintesePerguntaORM).where(SintesePerguntaORM.entrevista_id == entrevista_id)
        )
        await self._s.delete(e)
        return True

    async def grupos_da_entrevista(self, entrevista_id: str) -> list[str]:
        rows = (
            await self._s.execute(
                select(distinct(PersonaORM.grupo))
                .join(StatusORM, StatusORM.persona_id == PersonaORM.id)
                .where(StatusORM.entrevista_id == entrevista_id)
                .where(PersonaORM.grupo.is_not(None))
            )
        ).scalars().all()
        return [g for g in rows if g]

    async def grupos_das_entrevistas(self, entrevista_ids: list[str]) -> dict[str, dict]:
        """O grupo de cada entrevista da lista, numa consulta só.

        A entrevista não guarda o grupo: ele vem das personas entrevistadas
        (status → persona → grupo). Uma pesquisa é de um grupo só; se as
        personas apontarem para mais de um, fica o de menor `label`, para o card
        não trocar de grupo entre uma carga e outra. Entrevista sem grupo
        (personas apagadas ou soltas) fica fora do mapa.
        """
        if not entrevista_ids:
            return {}
        rows = (
            await self._s.execute(
                select(StatusORM.entrevista_id, GrupoORM.id, GrupoORM.label, GrupoORM.tipo)
                .join(PersonaORM, PersonaORM.id == StatusORM.persona_id)
                .join(GrupoORM, GrupoORM.id == PersonaORM.grupo_id)
                .where(StatusORM.entrevista_id.in_(entrevista_ids))
                .distinct()
                .order_by(StatusORM.entrevista_id, GrupoORM.label)
            )
        ).all()
        grupos: dict[str, dict] = {}
        for entrevista_id, grupo_id, label, tipo in rows:
            grupos.setdefault(entrevista_id, {"id": grupo_id, "label": label, "tipo": tipo})
        return grupos

    # --- Status por persona --------------------------------------------------

    async def criar_status_persona(
        self, entrevista_id: str, persona_id: str, persona_nome: str
    ) -> None:
        self._s.add(
            StatusORM(
                id=str(uuid.uuid4()),
                entrevista_id=entrevista_id,
                persona_id=persona_id,
                persona_nome=persona_nome or "",
                status="processando",
                iniciado_em=datetime.now().isoformat(),
            )
        )
        await self._s.flush()

    async def atualizar_status_persona(
        self, entrevista_id: str, persona_id: str, status: str, erro: Optional[str] = None
    ) -> None:
        row = (
            await self._s.execute(
                select(StatusORM)
                .where(StatusORM.entrevista_id == entrevista_id)
                .where(StatusORM.persona_id == persona_id)
            )
        ).scalar_one_or_none()
        if row:
            row.status = status
            row.concluido_em = datetime.now().isoformat()
            if erro is not None:
                row.erro = erro

    async def status_personas(self, entrevista_id: str) -> list[EntrevistaPersonaStatus]:
        rows = (
            await self._s.execute(
                select(StatusORM)
                .where(StatusORM.entrevista_id == entrevista_id)
                .order_by(StatusORM.iniciado_em)
            )
        ).scalars().all()
        return [status_persona_to_domain(r) for r in rows]

    # --- Respostas -----------------------------------------------------------

    async def inserir_respostas(
        self, entrevista_id: str, persona_id: str, respostas: list
    ) -> None:
        # Um `criado_em` crescente por resposta (1 µs de passo): é a ordem das
        # perguntas que `respostas_por_bloco` e as leituras por `criado_em` veem.
        # Com o mesmo instante para todas, a ordem dentro da persona ficava indefinida.
        base = datetime.now()
        for i, r in enumerate(respostas):
            now = (base + timedelta(microseconds=i)).isoformat(timespec="microseconds")
            self._s.add(
                RespostaORM(
                    id=str(uuid.uuid4()),
                    entrevista_id=entrevista_id,
                    persona_id=persona_id,
                    # Texto do LLM em coluna text pura: sanear o NUL (ver mappers._dumps).
                    bloco=sem_nul(r.get("bloco", "Geral")),
                    pergunta=sem_nul(r.get("pergunta", "")),
                    resposta=sem_nul(r.get("resposta", "")),
                    criado_em=now,
                )
            )
        await self._s.flush()

    async def blocos(self, entrevista_id: str) -> list[str]:
        rows = (
            await self._s.execute(
                select(distinct(RespostaORM.bloco))
                .where(RespostaORM.entrevista_id == entrevista_id)
            )
        ).scalars().all()
        return list(rows)

    # Página da leitura do bloco para a síntese: lê até o fim, de página em página.
    PAGINA_RESPOSTAS_POR_BLOCO = 500

    async def respostas_por_bloco(
        self, entrevista_id: str, bloco: str, limit: Optional[int] = None
    ) -> list[dict]:
        """TODAS as respostas do bloco, em ordem determinística (PC-08).

        Antes havia `LIMIT 200` sem `ORDER BY`: o excedente sumia da síntese em ordem
        indefinida, levando perguntas inteiras junto. Agora a leitura pagina até a
        última página. A tabela não tem coluna de ordem de bloco/pergunta, então a
        ordem é `persona_id, criado_em, id`: cada persona agrupada e, dentro dela, na
        ordem em que as respostas foram gravadas (a entrevista grava bloco a bloco, e
        `inserir_respostas` dá a cada pergunta um `criado_em` crescente). Quem precisa
        da ordem do roteiro (a síntese) reordena pelo roteiro da entrevista.

        `limit` é o tamanho da página (testes); `None` usa `PAGINA_RESPOSTAS_POR_BLOCO`.
        """
        pagina = limit or self.PAGINA_RESPOSTAS_POR_BLOCO
        saida: list[dict] = []
        offset = 0
        while True:
            # Dicts enriquecidos com persona_nome (JOIN) — a síntese depende disso.
            rows = (
                await self._s.execute(
                    select(
                        RespostaORM.pergunta,
                        RespostaORM.resposta,
                        RespostaORM.persona_id,
                        PersonaORM.nome.label("persona_nome"),
                    )
                    .outerjoin(PersonaORM, RespostaORM.persona_id == PersonaORM.id)
                    .where(RespostaORM.entrevista_id == entrevista_id)
                    .where(RespostaORM.bloco == bloco)
                    .order_by(RespostaORM.persona_id, RespostaORM.criado_em, RespostaORM.id)
                    .limit(pagina)
                    .offset(offset)
                )
            ).all()
            saida.extend(
                {
                    "pergunta": r.pergunta,
                    "resposta": r.resposta,
                    "persona_id": r.persona_id,
                    "persona_nome": r.persona_nome or "Persona",
                }
                for r in rows
            )
            if len(rows) < pagina:
                return saida
            offset += pagina

    async def respostas_paginadas(
        self,
        entrevista_id: str,
        bloco: Optional[str] = None,
        limit: int = 50,
        offset: int = 0,
        user_id: Optional[str] = None,
    ) -> list[dict]:
        e = (
            await self._s.execute(
                select(EntrevistaORM.id)
                .where(EntrevistaORM.id == entrevista_id)
                .where(EntrevistaORM.user_id == user_id)
            )
        ).scalar_one_or_none()
        if not e:
            return []
        stmt = (
            select(
                RespostaORM,
                PersonaORM.nome.label("persona_nome"),
                PersonaORM.dados.label("persona_dados"),
            )
            .outerjoin(PersonaORM, RespostaORM.persona_id == PersonaORM.id)
            .where(RespostaORM.entrevista_id == entrevista_id)
            .order_by(RespostaORM.criado_em)
            .limit(limit)
            .offset(offset)
        )
        if bloco and bloco != "Todos":
            stmt = stmt.where(RespostaORM.bloco == bloco)
        rows = (await self._s.execute(stmt)).all()
        return [
            {
                **{c: getattr(r.RespostaEntrevista, c) for c in RespostaORM.__table__.columns.keys()},
                "persona_nome": r.persona_nome,
                "persona_dados": r.persona_dados,
            }
            for r in rows
        ]

    async def count_respostas(self, entrevista_id: str, user_id: Optional[str] = None) -> int:
        if user_id is not None:
            e = (
                await self._s.execute(
                    select(EntrevistaORM.id)
                    .where(EntrevistaORM.id == entrevista_id)
                    .where(EntrevistaORM.user_id == user_id)
                )
            ).scalar_one_or_none()
            if not e:
                return 0
        return (
            await self._s.execute(
                select(func.count())
                .select_from(RespostaORM)
                .where(RespostaORM.entrevista_id == entrevista_id)
            )
        ).scalar_one()

    async def count_perguntas_distintas(
        self, entrevista_id: str, user_id: Optional[str] = None
    ) -> int:
        if user_id is not None:
            e = (
                await self._s.execute(
                    select(EntrevistaORM.id)
                    .where(EntrevistaORM.id == entrevista_id)
                    .where(EntrevistaORM.user_id == user_id)
                )
            ).scalar_one_or_none()
            if not e:
                return 0
        return (
            await self._s.execute(
                select(func.count(distinct(RespostaORM.pergunta)))
                .where(RespostaORM.entrevista_id == entrevista_id)
            )
        ).scalar_one()

    async def respostas_por_persona(
        self, entrevista_id: str, user_id: Optional[str] = None
    ) -> list[dict]:
        if user_id is not None:
            e = (
                await self._s.execute(
                    select(EntrevistaORM.id)
                    .where(EntrevistaORM.id == entrevista_id)
                    .where(EntrevistaORM.user_id == user_id)
                )
            ).scalar_one_or_none()
            if not e:
                return []
        # Duas queries enxutas em vez de um JOIN que arrastava o blob `dados` da
        # persona repetido a cada resposta (a mesma persona aparece em N respostas
        # → o JSON psicográfico vinha N vezes). Projetamos SÓ as colunas de fato
        # consumidas — sem hidratar a entidade ORM inteira e sem trafegar
        # `id`/`entrevista_id` (nenhum chamador os usa). Cada persona é lida 1×.
        resp_rows = (
            await self._s.execute(
                select(
                    RespostaORM.persona_id,
                    RespostaORM.bloco,
                    RespostaORM.pergunta,
                    RespostaORM.resposta,
                    RespostaORM.criado_em,
                ).where(RespostaORM.entrevista_id == entrevista_id)
            )
        ).all()
        if not resp_rows:
            return []

        persona_ids = {r.persona_id for r in resp_rows if r.persona_id}
        personas: dict[str, tuple] = {}
        if persona_ids:
            prows = (
                await self._s.execute(
                    select(PersonaORM.id, PersonaORM.nome, PersonaORM.dados)
                    .where(PersonaORM.id.in_(persona_ids))
                )
            ).all()
            personas = {p.id: (p.nome, p.dados) for p in prows}

        out: list[dict] = []
        for r in resp_rows:
            nome, dados = personas.get(r.persona_id, (None, None))
            out.append({
                "persona_id": r.persona_id,
                "bloco": r.bloco,
                "pergunta": r.pergunta,
                "resposta": r.resposta,
                "criado_em": r.criado_em,
                "persona_nome": nome,
                "persona_dados": dados,
            })
        # Ordem idêntica ao JOIN original: (persona_nome, criado_em).
        out.sort(key=lambda d: ((d["persona_nome"] or ""), (d["criado_em"] or "")))
        return out

    async def dados_para_pdf(self, entrevista_id: str, user_id: Optional[str] = None):
        e = (
            await self._s.execute(
                select(EntrevistaORM)
                .where(EntrevistaORM.id == entrevista_id)
                .where(EntrevistaORM.user_id == user_id)
            )
        ).scalar_one_or_none()
        if not e:
            return None, [], [], []
        entrevista_dict = {
            "id": e.id, "nome": e.nome, "arquivo_path": e.arquivo_path,
            "status": e.status, "criado_em": e.criado_em,
            "total_personas": e.total_personas, "processadas": e.processadas,
            "roteiro": e.roteiro,
        }
        respostas_rows = (
            await self._s.execute(
                select(
                    RespostaORM,
                    PersonaORM.nome.label("persona_nome"),
                    PersonaORM.dados.label("persona_dados"),
                )
                .outerjoin(PersonaORM, RespostaORM.persona_id == PersonaORM.id)
                .where(RespostaORM.entrevista_id == entrevista_id)
                .order_by(PersonaORM.nome, RespostaORM.criado_em)
            )
        ).all()
        sinteses_rows = (
            await self._s.execute(
                select(SinteseORM.bloco, SinteseORM.sintese)
                .where(SinteseORM.entrevista_id == entrevista_id)
            )
        ).all()
        sinteses_perguntas_rows = (
            await self._s.execute(
                select(SintesePerguntaORM.bloco, SintesePerguntaORM.pergunta, SintesePerguntaORM.sintese)
                .where(SintesePerguntaORM.entrevista_id == entrevista_id)
                .order_by(SintesePerguntaORM.bloco, SintesePerguntaORM.criado_em)
            )
        ).all()

        respostas = [_resposta_enriquecida(r) for r in respostas_rows]
        sinteses = [{"bloco": r.bloco, "sintese": r.sintese} for r in sinteses_rows]
        sinteses_perguntas = [
            {"bloco": r.bloco, "pergunta": r.pergunta, "sintese": r.sintese}
            for r in sinteses_perguntas_rows
        ]
        return entrevista_dict, respostas, sinteses, sinteses_perguntas


class SQLAlchemySinteseRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    async def get_sinteses(
        self, entrevista_id: str, user_id: Optional[str] = None
    ) -> list[SinteseEntrevista]:
        if user_id is not None:
            e = (
                await self._s.execute(
                    select(EntrevistaORM.id)
                    .where(EntrevistaORM.id == entrevista_id)
                    .where(EntrevistaORM.user_id == user_id)
                )
            ).scalar_one_or_none()
            if not e:
                return []
        rows = (
            await self._s.execute(
                select(SinteseORM).where(SinteseORM.entrevista_id == entrevista_id)
            )
        ).scalars().all()
        return [sintese_to_domain(r) for r in rows]

    async def get_sinteses_e_citacoes(
        self, entrevista_id: str, user_id: Optional[str] = None
    ) -> tuple[dict[str, str], dict[str, list]]:
        """Sínteses por bloco E citações por bloco numa ÚNICA leitura de SinteseORM.

        Retorna ({bloco: sintese}, {bloco: [citacoes]}) — funde `get_sinteses` +
        `get_citacoes`, que liam a mesma tabela, poupando um round-trip."""
        if user_id is not None:
            e = (
                await self._s.execute(
                    select(EntrevistaORM.id)
                    .where(EntrevistaORM.id == entrevista_id)
                    .where(EntrevistaORM.user_id == user_id)
                )
            ).scalar_one_or_none()
            if not e:
                return {}, {}
        rows = (
            await self._s.execute(
                select(SinteseORM.bloco, SinteseORM.sintese, SinteseORM.citacoes)
                .where(SinteseORM.entrevista_id == entrevista_id)
            )
        ).all()
        sinteses = {r.bloco: r.sintese for r in rows}
        citacoes: dict[str, list] = {}
        for r in rows:
            parsed = safe_json_load(r.citacoes)
            citacoes[r.bloco] = parsed if isinstance(parsed, list) else []
        return sinteses, citacoes

    async def salvar_sintese(
        self, entrevista_id: str, bloco: str, sintese: str, citacoes: Optional[list] = None
    ) -> None:
        now = datetime.now().isoformat()
        await self._s.execute(
            delete(SinteseORM)
            .where(SinteseORM.entrevista_id == entrevista_id)
            .where(SinteseORM.bloco == bloco)
        )
        self._s.add(
            SinteseORM(
                id=str(uuid.uuid4()),
                entrevista_id=entrevista_id,
                bloco=bloco,
                sintese=sintese,
                citacoes=_dumps(citacoes),
                criado_em=now,
            )
        )
        await self._s.flush()

    async def get_citacoes(self, entrevista_id: str, user_id: Optional[str] = None) -> dict:
        if user_id is not None:
            e = (
                await self._s.execute(
                    select(EntrevistaORM.id)
                    .where(EntrevistaORM.id == entrevista_id)
                    .where(EntrevistaORM.user_id == user_id)
                )
            ).scalar_one_or_none()
            if not e:
                return {}
        rows = (
            await self._s.execute(
                select(SinteseORM.bloco, SinteseORM.citacoes)
                .where(SinteseORM.entrevista_id == entrevista_id)
            )
        ).all()
        out: dict = {}
        for r in rows:
            parsed = safe_json_load(r.citacoes)
            out[r.bloco] = parsed if isinstance(parsed, list) else []
        return out

    async def salvar_sintese_pergunta(
        self, entrevista_id: str, bloco: str, pergunta: str, sintese: str
    ) -> None:
        now = datetime.now().isoformat()
        await self._s.execute(
            delete(SintesePerguntaORM)
            .where(SintesePerguntaORM.entrevista_id == entrevista_id)
            .where(SintesePerguntaORM.pergunta == pergunta)
        )
        self._s.add(
            SintesePerguntaORM(
                id=str(uuid.uuid4()),
                entrevista_id=entrevista_id,
                bloco=bloco,
                pergunta=pergunta,
                sintese=sintese,
                criado_em=now,
            )
        )
        await self._s.flush()

    async def get_sinteses_perguntas(
        self, entrevista_id: str, user_id: Optional[str] = None
    ) -> list[SintesePergunta]:
        if user_id is not None:
            e = (
                await self._s.execute(
                    select(EntrevistaORM.id)
                    .where(EntrevistaORM.id == entrevista_id)
                    .where(EntrevistaORM.user_id == user_id)
                )
            ).scalar_one_or_none()
            if not e:
                return []
        rows = (
            await self._s.execute(
                select(SintesePerguntaORM)
                .where(SintesePerguntaORM.entrevista_id == entrevista_id)
                .order_by(SintesePerguntaORM.bloco, SintesePerguntaORM.criado_em)
            )
        ).scalars().all()
        return [sintese_pergunta_to_domain(r) for r in rows]

    async def salvar_sintese_geral(self, entrevista_id: str, payload: dict) -> None:
        now = datetime.now().isoformat()
        await self._s.execute(
            delete(SinteseGeralORM).where(SinteseGeralORM.entrevista_id == entrevista_id)
        )
        self._s.add(
            SinteseGeralORM(
                id=str(uuid.uuid4()),
                entrevista_id=entrevista_id,
                payload=_dumps(payload),
                criado_em=now,
            )
        )
        await self._s.flush()

    async def get_sintese_geral(self, entrevista_id: str) -> Optional[dict]:
        row = (
            await self._s.execute(
                select(SinteseGeralORM.payload)
                .where(SinteseGeralORM.entrevista_id == entrevista_id)
            )
        ).scalar_one_or_none()
        if not row:
            return None
        return safe_json_load(row)


class SQLAlchemySettingRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    async def get(self, key: str, default: Optional[str] = None) -> Optional[str]:
        row = await self._s.get(SettingORM, key)
        return row.value if row is not None and row.value is not None else default

    async def set(self, key: str, value: str) -> None:
        await self._s.merge(SettingORM(key=key, value=value))
