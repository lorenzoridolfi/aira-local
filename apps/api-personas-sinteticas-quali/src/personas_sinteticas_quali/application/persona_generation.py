"""Geração de personas por streaming (SSE) — versão async.

Porta os geradores de `services/persona.py` (_worker_persona, gerar_direto_sse,
gerar_personas_sse, confirmar_preview_sse) trocando o modelo de threads
(ThreadPoolExecutor + queue.Queue) por asyncio (Semaphore + asyncio.Queue).

Paralelismo: `gerar_direto_sse` roda os workers concorrentes limitados por
PERSONAS_CONCURRENCY, com um único consumidor drenando a fila e agregando
progresso MONOTÔNico (cada sub-etapa concluída conta 1 sobre total_etapas).
Cada worker persiste na SUA própria sessão (uow_factory) — sessions asyncpg não
são compartilháveis entre tarefas concorrentes.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import time
import uuid
from collections.abc import AsyncGenerator, Callable
from datetime import datetime
from typing import Optional

from personas_sinteticas_quali.application.geracao import (
    GeradorPersonas,
    PersonaCountError,
    make_camada,
)
from personas_sinteticas_quali.application.geracao.camada_psicografica import (
    RandomizationUtil,
    _MOTIVACOES,
    generate_psychological_profile,
)
from personas_sinteticas_quali.application.geracao.progress import (
    ETAPAS_PADRAO,
    calcular_progresso,
    evento_concluido,
)
from personas_sinteticas_quali.application.llm_usage_context import (
    OP_PERSONA_ANCHORS_MEDIA,
    OP_PERSONA_KNOWLEDGE_IGNORANCE,
    OP_PERSONA_NARRATIVE,
    OP_PERSONA_PERSONALITY_AXIOMS,
    OP_PERSONA_PROFILES,
    OP_PERSONA_SUMMARY,
    llm_call_persona,
    llm_operation_scope,
)
from personas_sinteticas_quali.domain import PayloadVazio, Persona
from personas_sinteticas_quali.ports import LLMClient, UnitOfWork

# Sub-etapas "reais" por persona (todas menos "perfis") — base do progresso agregado.
_SUBETAPAS_PERSONA = frozenset(k for k, _label, _peso in ETAPAS_PADRAO if k != "perfis")

# Instrumentação de performance/rastreio do worker de personas. Mesmo logger do
# serviço de entrevista (`personas_sinteticas_quali.perf`) — nível INFO. Loga o tempo de cada
# chamada LLM e do bloco de persistência (insert/commit) por persona.
_perf_log = logging.getLogger("personas_sinteticas_quali.perf")

# Deployment fixo da geração nos providers diretos: o LLM_MODEL do secret já apontou
# para um deployment mini inexistente. No gateway LiteLLM o nome não existe (lá o
# modelo é o alias LITELLM_CHAT_MODEL), então o client do gateway fica como veio.
_MODELO_GERACAO = "gpt-5.4"


def _fixar_modelo_geracao(llm: LLMClient) -> None:
    if not getattr(llm, "via_gateway", False):
        llm.model = _MODELO_GERACAO


async def _timed(label: str, coro):
    """Cronometra uma coroutine e loga o tempo em ms. Propaga exceções normalmente."""
    _t0 = time.perf_counter()
    result = await coro
    _perf_log.info("[perf] %-30s %8.1f ms", label, (time.perf_counter() - _t0) * 1000)
    return result


def _sse(data: dict) -> str:
    return f"data: {json.dumps(data, ensure_ascii=False)}\n\n"


def _gerar_nome_grupo(instrucoes: str) -> str:
    if not instrucoes:
        return f"Grupo {datetime.now().strftime('%d/%m/%Y %H:%M')}"
    palavras = [w for w in instrucoes.split() if len(w) > 3][:4]
    base = " ".join(palavras).strip().rstrip(".,;:")
    return base[:50] if base else f"Grupo {instrucoes[:30]}"


def _contexto_da_fase2(
    instrucoes: str,
    grupo_final: str,
    *,
    resumo_grupo: Optional[str],
    nome_grupo: Optional[str],
    contexto_produto: Optional[str],
    resumo_contexto_produto: Optional[str],
) -> dict:
    """Kwargs de contexto do grupo para `_gerar_perfis_basicos` (BG-02).

    O briefing é o `instrucoes` (perfil das personas digitado); o contexto do
    produto prefere o digitado e cai no resumo da Fase 1 quando ele falta; o
    nome cai no nome final do grupo, para a persona salva não ficar sem ele.
    """
    return {
        "perfil_grupo": instrucoes or None,
        "resumo_grupo": resumo_grupo or None,
        "nome_grupo": nome_grupo or grupo_final or None,
        "contexto_produto": contexto_produto or resumo_contexto_produto or None,
    }


class PersonaGenerationService:
    """Orquestra geracao, progresso SSE e persistencia incremental de personas."""

    def __init__(
        self, uow_factory: Callable[[], UnitOfWork], *, concurrency: int, event_bus=None
    ) -> None:
        """Gera e persiste uma persona, emitindo progresso pela fila.

        Args:
            i: Indice da persona.
            perfil: Perfil basico usado como entrada.
            total: Total de personas da execucao.
            instrucoes: Briefing da geracao.
            llm: Cliente LLM compartilhado.
            grupo_final: Nome final do grupo.
            user_id: Usuario proprietario.
            queue: Fila dos eventos SSE.
            skip_perfis: Indica se perfis basicos vieram de preview.
            grupo_id: Identificador opcional do grupo.
        """
        self._uow_factory = uow_factory
        self._concurrency = max(1, concurrency)
        # Opcional: avisa o SSE de grupos a cada persona salva. Sem isso, o grupo
        # (criado antes da geração) fica com 0 personas no front até o stream reabrir.
        self._event_bus = event_bus

    async def _worker_persona(
        self,
        i: int,
        perfil: dict,
        total: int,
        instrucoes: str,
        llm: LLMClient,
        grupo_final: str,
        user_id,
        queue: asyncio.Queue,
        *,
        skip_perfis: bool = False,
        grupo_id: Optional[str] = None,
        tenant_id: Optional[str] = None,
    ) -> None:
        nome = perfil.get("nome_completo", f"Persona {i + 1}")
        # Id da persona nasce AQUI, antes das chamadas LLM: o log de chamadas grava o
        # mesmo id que a persona recebe ao ser salva (PRL-10).
        p_id = str(uuid.uuid4())

        _fixar_modelo_geracao(llm)
        camada = make_camada(llm)
        _tag = f"p{i + 1}/{total} {nome}"
        _t0_worker = time.perf_counter()
        _perf_log.info("[worker %s] iniciando", _tag)

        def _step(etapa: str) -> None:
            _perf_log.info("[worker %s] → %s", _tag, etapa)

        async def _emit(sub_etapa_key: str) -> None:
            evento = calcular_progresso(i, total, sub_etapa_key, nome, skip_perfis=skip_perfis)
            evento["mensagem"] = f"Persona {i + 1}/{total}: {nome} — {evento['sub_etapa_label']}"
            await queue.put(evento)

        # Toda chamada LLM desta persona leva o id e o detalhe no log (fechado no finally).
        escopo_persona = contextlib.ExitStack()
        escopo_persona.enter_context(
            llm_call_persona(p_id, f"persona {i + 1}/{total} · {nome}")
        )
        try:
            # 0. Perfil de voz (estático, sem LLM)
            _step("voz")
            await _emit("voz")
            perfil_voz = {}
            try:
                perfil_voz = camada.perfil_voz(
                    idade=perfil.get("idade", 30),
                    genero=perfil.get("genero", ""),
                    escolaridade=perfil.get("escolaridade", ""),
                    classe_social=perfil.get("classe_social", ""),
                )
            except Exception:
                pass
            perfil_acc = {**perfil, "perfil_voz": perfil_voz}

            # 1. Motivação JTBD (sem LLM)
            motivacao_key = RandomizationUtil.randomize_list_field(list(_MOTIVACOES.keys()))
            motivacao_jtbd = {"chave": motivacao_key, "descricao": _MOTIVACOES.get(motivacao_key, "")}
            perfil_acc["motivacao_jtbd"] = motivacao_jtbd

            # 2. Narrativa (LLM 1)
            _step("narrativa")
            await _emit("narrativa")
            with llm_operation_scope(OP_PERSONA_NARRATIVE):
                narrativa = await _timed(
                    f"{_tag} narrativa",
                    camada.criar_narrativa(perfil_acc),
                )
            perfil_acc["narrativa"] = narrativa

            # 3. Personalidade + Axiomas (LLM 2)
            _step("personalidade_axiomas")
            await _emit("personalidade_axiomas")
            big_five = generate_psychological_profile()["personality"]
            with llm_operation_scope(OP_PERSONA_PERSONALITY_AXIOMS):
                personalidade_axiomas = await _timed(
                    f"{_tag} personalidade_axiomas",
                    camada.gerar_personalidade_e_axiomas(perfil_acc, big_five),
                )
            personalidade = personalidade_axiomas.get("personalidade", {})
            axiomas = personalidade_axiomas.get("axiomas", {})
            perfil_acc["personalidade"] = personalidade
            perfil_acc["axiomas"] = axiomas

            # 4. Conhecimento + Ignorância (LLM 3)
            _step("conhecimento_ignorancia")
            await _emit("conhecimento_ignorancia")
            with llm_operation_scope(OP_PERSONA_KNOWLEDGE_IGNORANCE):
                conhecimento_ignorancia = await _timed(
                    f"{_tag} conhecimento_ignorancia",
                    camada.gerar_conhecimento_e_ignorancia(perfil_acc),
                )
            conhecimento = conhecimento_ignorancia.get("conhecimento", {})
            mapa_ignorancia = conhecimento_ignorancia.get("mapa_ignorancia", {})
            perfil_acc["conhecimento"] = conhecimento
            perfil_acc["mapa_ignorancia"] = mapa_ignorancia

            # 5. Âncoras + Mídia (LLM 4)
            _step("ancoras_midia")
            await _emit("ancoras_midia")
            with llm_operation_scope(OP_PERSONA_ANCHORS_MEDIA):
                ancoras_midia = await _timed(
                    f"{_tag} ancoras_midia",
                    camada.gerar_ancoras_e_hierarquia_midia(perfil_acc),
                )
            ancoras = ancoras_midia.get("ancoras", {})
            hierarquia_midia = ancoras_midia.get("hierarquia_midia", {})
            perfil_acc["ancoras"] = ancoras
            perfil_acc["hierarquia_midia"] = hierarquia_midia

            enriquecimento = {
                "perfil_voz": perfil_voz,
                "ancoras_contexto": ancoras,
                "mapa_ignorancia": mapa_ignorancia,
                "hierarquia_midia": hierarquia_midia,
            }
            identity_core = {
                "narrative_bio": narrativa,
                "psychometrics": personalidade,
                "axioms": axiomas,
                "knowledge_domain": conhecimento,
            }
            identidade = {
                "metadata": {
                    "version": "3.0",
                    "model_base": camada.model,
                    "last_updated": datetime.now().isoformat(),
                    "source": "perfil_etapa_2",
                },
                "identity_core": identity_core,
            }

            # 6. Resumo (LLM 5)
            _step("resumo")
            await _emit("resumo")
            resumo_persona = None
            try:
                with llm_operation_scope(OP_PERSONA_SUMMARY):
                    resumo_persona = await _timed(
                        f"{_tag} resumo",
                        camada.gerar_resumo_persona(perfil, identity_core, enriquecimento),
                    )
            except Exception as e:
                print(f"  ⚠️ Resumo falhou para {nome}: {e}")

            # 7. Prompt de simulação (template, sem LLM)
            _step("prompt")
            await _emit("prompt")
            prompt_simulacao = None
            # Sem `tema`: o que chegava aqui era o briefing do público, e a persona
            # ouvia que a pesquisa era "sobre" a descrição dela mesma. O objetivo real
            # entra na entrevista. O JTBD vive em `perfil_acc`; passado só o `perfil`,
            # o bloco de motivação nunca chegava ao prompt.
            try:
                prompt_simulacao = camada.gerar_prompt_simulacao(
                    {**perfil, "motivacao_jtbd": motivacao_jtbd}, enriquecimento,
                    identidade=identity_core, resumo_persona=resumo_persona,
                )
            except Exception as e:
                print(f"  ⚠️ Prompt de simulação falhou para {nome}: {e}")

            descricao = perfil.get("descricao", "")
            dados_completos = {
                "identidade_completa": identidade,
                "narrativa": narrativa,
                "personalidade": personalidade,
                "axiomas": axiomas,
                "conhecimento": conhecimento,
                "mapa_ignorancia": mapa_ignorancia,
                "perfil_basico": perfil,
                "descricao_contextual": descricao,
                "nome_grupo": perfil.get("nome_grupo"),
                "resumo_grupo": perfil.get("resumo_grupo"),
                "contexto_produto_servico": perfil.get("contexto_produto_servico"),
                "ganhos": perfil.get("ganhos", []),
                "dores": perfil.get("dores", []),
                "necessidades": perfil.get("necessidades", []),
                "tipo_publico": perfil.get("tipo_publico", "B2C"),
                "atributos_comportamentais": perfil.get("atributos_comportamentais", []),
                "atributos_demograficos": perfil.get("atributos_demograficos", []),
                "atributos_firmograficos": perfil.get("atributos_firmograficos", []),
                "atributos_definidos": perfil.get("atributos_definidos"),
                "motivacao_jtbd": motivacao_jtbd,
                "arco_na_categoria": narrativa.get("arco_na_categoria", []),
                "episodio_marcante_categoria": narrativa.get("episodio_marcante_categoria"),
                "calibracao": enriquecimento,
            }
            if isinstance(resumo_persona, dict):
                dados_completos["resumo_persona"] = resumo_persona
            if prompt_simulacao and isinstance(prompt_simulacao, str):
                dados_completos["prompt_simulacao"] = prompt_simulacao

            # Persistência (sessão própria do worker). Insert e commit são medidos
            # em separado: revela se a latência está na escrita (flush) ou no commit
            # (RTT/contenção de pool) — não há trava lógica no caminho de leitura.
            _step("persistencia")
            criado_em = datetime.now().isoformat()
            async with self._uow_factory() as u:
                await _timed(
                    f"{_tag} db.inserir",
                    u.personas.inserir(
                        Persona(
                            id=p_id, nome=nome, criado_em=criado_em, dados=dados_completos,
                            grupo=grupo_final, grupo_id=grupo_id, user_id=user_id,
                            tenant_id=tenant_id,
                        )
                    ),
                )
                await _timed(f"{_tag} db.commit", u.commit())
            _perf_log.info("[worker %s] persistida id=%s", _tag, p_id)
            if self._event_bus is not None and user_id:
                await self._event_bus.publicar_mudanca(user_id)

            sub_total = calcular_progresso(i, total, "prompt", nome, skip_perfis=skip_perfis)["total_sub_etapas"]
            await queue.put({
                "tipo": "progresso", "etapa": "persona",
                "progresso_percentual": round(((i + 1) / total) * 100, 1),
                "persona_atual": i + 1, "total_personas": total, "persona_nome": nome,
                "sub_etapa": "concluida",
                "sub_etapa_label": f"✅ Persona {i + 1}/{total} ({nome}) concluída!",
                "sub_etapa_atual": sub_total, "total_sub_etapas": sub_total,
                "mensagem": f"✅ Persona {i + 1}/{total} ({nome}) concluída!",
                "atual": i + 1, "total": total,
            })
            await queue.put({"_interno": True, "tipo": "resultado", "id": p_id, "nome": nome})
            _perf_log.info(
                "[worker %s] concluído em %.1f ms",
                _tag, (time.perf_counter() - _t0_worker) * 1000,
            )

        except Exception as e:
            _perf_log.warning(
                "[worker %s] FALHOU após %.1f ms: %s",
                _tag, (time.perf_counter() - _t0_worker) * 1000, e,
            )
            await queue.put({
                "tipo": "progresso", "etapa": "persona",
                "progresso_percentual": round(((i + 1) / total) * 100, 1),
                "persona_atual": i + 1, "total_personas": total, "persona_nome": nome,
                "sub_etapa": "erro",
                "sub_etapa_label": f"⚠️ Erro na persona {nome}",
                "mensagem": f"⚠️ Erro na persona {nome}: {str(e)[:80]}",
                "atual": i + 1, "total": total,
            })
        finally:
            escopo_persona.close()
            await queue.put(None)

    async def _drenar_sequencial(self, task, queue, personas_salvas) -> AsyncGenerator[str, None]:
        """Consome a fila de UM worker até a sentinela; coleta resultado interno."""
        while True:
            evento = await queue.get()
            if evento is None:
                break
            if evento.get("_interno"):
                if evento["tipo"] == "resultado":
                    personas_salvas.append({"id": evento["id"], "nome": evento["nome"]})
            else:
                yield _sse(evento)
        await task

    async def gerar_personas_sse(
        self, quantidade: int, instrucoes: str, *, llm: LLMClient,
        grupo: Optional[str] = None, user_id=None, grupo_id: Optional[str] = None,
        contexto_produto: Optional[str] = None, tenant_id: Optional[str] = None,
        resumo_grupo: Optional[str] = None, nome_grupo: Optional[str] = None,
        resumo_contexto_produto: Optional[str] = None,
    ) -> AsyncGenerator[str, None]:
        gerador = GeradorPersonas(make_camada(llm))
        grupo_final = grupo.strip() if grupo and grupo.strip() else _gerar_nome_grupo(instrucoes)
        yield _sse(calcular_progresso(0, quantidade, "perfis"))
        try:
            with llm_operation_scope(OP_PERSONA_PROFILES):
                perfis = await gerador._gerar_perfis_basicos(
                    quantidade,
                    **_contexto_da_fase2(
                        instrucoes, grupo_final,
                        resumo_grupo=resumo_grupo, nome_grupo=nome_grupo,
                        contexto_produto=contexto_produto,
                        resumo_contexto_produto=resumo_contexto_produto,
                    ),
                )
        except PersonaCountError as e:
            yield _sse({"tipo": "erro", "mensagem": str(e)})
            return

        total = quantidade
        personas_salvas: list = []
        for i, perfil in enumerate(perfis):
            queue: asyncio.Queue = asyncio.Queue()
            task = asyncio.create_task(
                self._worker_persona(
                    i, perfil, total, instrucoes, llm, grupo_final, user_id, queue,
                    grupo_id=grupo_id, tenant_id=tenant_id,
                )
            )
            async for chunk in self._drenar_sequencial(task, queue, personas_salvas):
                yield chunk
        yield _sse(evento_concluido(personas_salvas, total))

    async def gerar_direto_sse(
        self, quantidade: int, instrucoes: str, *, llm: LLMClient,
        atributos: Optional[dict] = None, grupo: Optional[str] = None, user_id=None,
        grupo_id: Optional[str] = None, contexto_produto: Optional[str] = None,
        tenant_id: Optional[str] = None, resumo_grupo: Optional[str] = None,
        nome_grupo: Optional[str] = None, resumo_contexto_produto: Optional[str] = None,
    ) -> AsyncGenerator[str, None]:
        """Gera personas concorrentes e transmite progresso no fluxo direto."""
        _fixar_modelo_geracao(llm)
        gerador = GeradorPersonas(make_camada(llm))
        grupo_final = grupo.strip() if grupo and grupo.strip() else _gerar_nome_grupo(instrucoes)
        yield _sse(calcular_progresso(0, quantidade, "perfis"))

        etapas_por_persona = len(ETAPAS_PADRAO)
        total_etapas = quantidade * etapas_por_persona
        try:
            with llm_operation_scope(OP_PERSONA_PROFILES):
                perfis = await gerador._gerar_perfis_basicos(
                    quantidade,
                    atributos=atributos,
                    **_contexto_da_fase2(
                        instrucoes, grupo_final,
                        resumo_grupo=resumo_grupo, nome_grupo=nome_grupo,
                        contexto_produto=contexto_produto,
                        resumo_contexto_produto=resumo_contexto_produto,
                    ),
                )
        except PersonaCountError as e:
            yield _sse({"tipo": "erro", "mensagem": str(e)})
            return

        total = quantidade
        queue: asyncio.Queue = asyncio.Queue()
        sem = asyncio.Semaphore(min(self._concurrency, len(perfis)) if perfis else 1)

        async def _run(idx: int, perfil: dict) -> None:
            async with sem:
                await self._worker_persona(
                    idx, perfil, total, instrucoes, llm, grupo_final, user_id, queue,
                    grupo_id=grupo_id, tenant_id=tenant_id,
                )

        tasks = [asyncio.create_task(_run(i, p)) for i, p in enumerate(perfis)]

        try:
            personas_salvas: list = []
            etapas_concluidas = quantidade  # ETAPA A (perfis) já concluída p/ todas
            sentinelas_restantes = len(perfis)
            while sentinelas_restantes > 0:
                evento = await queue.get()
                if evento is None:
                    sentinelas_restantes -= 1
                    continue
                if evento.get("_interno"):
                    if evento["tipo"] == "resultado":
                        personas_salvas.append({"id": evento["id"], "nome": evento["nome"]})
                    continue
                if evento.get("sub_etapa") in _SUBETAPAS_PERSONA:
                    etapas_concluidas += 1
                evento["progresso_percentual"] = round(min(etapas_concluidas / total_etapas * 100, 99.9), 1)
                evento["etapa_global_atual"] = etapas_concluidas
                evento["total_etapas"] = total_etapas
                yield _sse(evento)

            await asyncio.gather(*tasks)
            yield _sse(evento_concluido(personas_salvas, total))
        finally:
            for task in tasks:
                if not task.done():
                    task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)

    async def confirmar_preview_sse(
        self, user_id=None, *, llm: LLMClient, tenant_id: Optional[str] = None
    ) -> AsyncGenerator[str, None]:
        async with self._uow_factory() as u:
            previews = await u.previews.listar(user_id)
        if not previews:
            raise PayloadVazio("Nenhum perfil em preview para confirmar")

        instrucoes_preview = previews[0].instrucoes or ""
        grupo_preview = previews[0].grupo
        grupo_final = (
            grupo_preview.strip()
            if grupo_preview and grupo_preview.strip()
            else _gerar_nome_grupo(instrucoes_preview)
        )
        # Preview gravado antes do BG-04 não tem o briefing carimbado: carimba
        # aqui (só se faltar), para a Fase 3 recebê-lo como no fluxo direto.
        perfis = [
            {**p.perfil, "perfil_grupo": instrucoes_preview}
            if instrucoes_preview and not (p.perfil or {}).get("perfil_grupo")
            else p.perfil
            for p in previews
        ]
        total = len(perfis)

        yield _sse(calcular_progresso(0, total, "narrativa", skip_perfis=True))

        personas_salvas: list = []
        for i, perfil in enumerate(perfis):
            queue: asyncio.Queue = asyncio.Queue()
            task = asyncio.create_task(
                self._worker_persona(
                    i, perfil, total, instrucoes_preview, llm, grupo_final, user_id, queue,
                    skip_perfis=True, tenant_id=tenant_id,
                )
            )
            async for chunk in self._drenar_sequencial(task, queue, personas_salvas):
                yield chunk

        async with self._uow_factory() as u:
            await u.previews.limpar(user_id)
            await u.commit()
        yield _sse(evento_concluido(personas_salvas, total))
