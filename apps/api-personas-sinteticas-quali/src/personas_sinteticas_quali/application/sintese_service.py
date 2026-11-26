"""Síntese de entrevistas (bloco/pergunta/geral) via LLM — SSE async.

Porta _sintetizar_entrevista_events / _gerar_sintese_geral / gerar_entrevista_stream
de services/entrevista.py. Usa `LLMClient.structured` (SinteseBlocoOut/
SinteseGeralOut) e `LLMClient.chat` (síntese de pergunta). Sessões curtas via
uow_factory (o stream é longo e intercala chamadas LLM lentas).
"""

from __future__ import annotations

import json
from collections.abc import AsyncGenerator, Callable

from personas_sinteticas_quali.application.llm_usage_context import (
    OP_QUALI_SYNTHESIS_BLOCK,
    OP_QUALI_SYNTHESIS_OVERALL,
    OP_QUALI_SYNTHESIS_QUESTION,
    llm_call_detail,
    llm_call_scope,
    llm_operation_scope,
)
from personas_sinteticas_quali.application.contexto_pesquisa import (
    ContextoDaPesquisa,
    bloco_contexto_sintese,
)
from personas_sinteticas_quali.application.roteiro import blocos_do_roteiro
from personas_sinteticas_quali.application.sintese_schemas import SinteseBlocoOut, SinteseGeralOut
from personas_sinteticas_quali.ports import LLMClient, UnitOfWork

_SYSTEM_SINTESE = "Você é um analista de pesquisa qualitativa. Gere sínteses objetivas e perspicazes."


def _sse(data: dict) -> str:
    return f"data: {json.dumps(data, ensure_ascii=False)}\n\n"


_DETALHE_MAX_CHARS = 160


def _detalhe(texto: str) -> str:
    """Detalhe do motivo no log da LLM: uma linha só, cortado (PRP-03)."""
    linha = " ".join((texto or "").split())
    if len(linha) <= _DETALHE_MAX_CHARS:
        return linha
    return linha[: _DETALHE_MAX_CHARS - 1].rstrip() + "…"


# Reparticionamento do progresso do stream único: geração ocupa 0-60%, síntese 60-90%,
# síntese geral 90-99%. Eram closures dentro de `gerar_entrevista_stream`; subiram para o
# módulo ao decompor a função, e ficam ao lado umas das outras justamente porque a soma
# das faixas é que precisa fechar.
def _pct_geracao(p: int) -> int:
    return round(p * 0.60)


def _pct_sintese(p: int) -> int:
    return 60 + round(p * 0.30)


def _pct_sg(p: int) -> int:
    return 90 + round(p * 0.09)


class SinteseService:
    def __init__(self, uow_factory: Callable[[], UnitOfWork]) -> None:
        self._uow_factory = uow_factory

    @staticmethod
    def _ordem_do_roteiro(roteiro) -> tuple[list[str], dict[tuple[str, str], int]]:
        """(blocos na ordem do roteiro, (bloco, pergunta) → posição)."""
        blocos = blocos_do_roteiro(roteiro) if roteiro else []
        ordem_blocos = [b["titulo_bloco"] for b in blocos]
        posicao: dict[tuple[str, str], int] = {}
        for b in blocos:
            for p in b["perguntas"]:
                posicao.setdefault((b["titulo_bloco"], p), len(posicao))
        return ordem_blocos, posicao

    @classmethod
    async def _coletar_bloco_data(
        cls, u: UnitOfWork, entrevista_id: str, roteiro=None
    ) -> tuple[list, int]:
        """Lê blocos e respostas numa ÚNICA sessão e devolve o material já agrupado, mais
        o total de passos. A leitura acontece toda aqui de propósito: o resto do stream
        intercala chamadas LLM lentas, e segurar a sessão aberta durante elas esgotaria o
        pool.

        Com o roteiro da entrevista, blocos e respostas seguem a ordem dele (bloco,
        pergunta e, dentro da pergunta, a ordem estável que o repositório devolve);
        o que não está no roteiro vai ao fim, na ordem lida (PC-08)."""
        ordem_blocos, posicao = cls._ordem_do_roteiro(roteiro)
        lidos = list(await u.entrevistas.blocos(entrevista_id))
        blocos = [b for b in ordem_blocos if b in lidos] + [b for b in lidos if b not in ordem_blocos]
        bloco_data = []
        total_steps = 0
        for bloco in blocos:
            respostas_rows = await u.entrevistas.respostas_por_bloco(entrevista_id, bloco)
            if posicao:
                fim = len(posicao)
                respostas_rows = sorted(
                    respostas_rows, key=lambda r: posicao.get((bloco, r.get("pergunta")), fim)
                )
            perguntas_unicas: dict[str, list] = {}
            for r in respostas_rows:
                perguntas_unicas.setdefault(r["pergunta"], []).append(r["resposta"])
            bloco_data.append((bloco, respostas_rows, perguntas_unicas))
            total_steps += 1 + len(perguntas_unicas)
        return bloco_data, total_steps

    @staticmethod
    def _progresso(step: str, current: int, total: int, **extra) -> dict:
        return {
            "type": "progress", "step": step, **extra,
            "current": current, "total": total,
            "pct": round(current / total * 100) if total else 0,
        }

    @staticmethod
    def _prompt_bloco(
        bloco: str, respostas_rows: list, contexto: ContextoDaPesquisa | None = None
    ) -> str:
        respostas_text = "\n".join(
            f"[persona_id: {r.get('persona_id')} | {r.get('persona_nome', 'Persona')}] "
            f"P: {r['pergunta']}\nR: {r['resposta']}"
            for r in respostas_rows
        )
        return bloco_contexto_sintese(contexto or ContextoDaPesquisa()) + f"""Analise as seguintes respostas de múltiplas personas sobre o bloco temático "{bloco}".
Gere uma síntese analítica de 3-5 frases que identifique:
- Padrões comuns nas respostas
- Insights relevantes
- Divergências significativas

Extraia também 1 resposta que melhor evidencie o resumo do bloco como "destaque". **COPIE O TEXTO EXATAMENTE COMO FOI FALADO** e use o persona_id exato indicado entre colchetes na resposta correspondente.

Respostas:
{respostas_text}

Retorne APENAS JSON válido com o schema:
{{
  "sintese": "síntese analítica de 3-5 frases",
  "destaques": [
    {{"texto": "resposta verbatim", "persona_id": "id exato da persona que respondeu"}}
  ]
}}

Regras:
- destaques: no máximo 3, de personas distintas; texto copiado exatamente como falado
- persona_id: OBRIGATORIAMENTE um dos ids indicados entre colchetes acima
- se nenhuma resposta for substantiva o suficiente, retorne destaques: []"""

    @staticmethod
    def _filtrar_destaques(destaques, personas_validas: set) -> list | None:
        """Descarta destaque cujo persona_id a LLM inventou, e limita a 3 de personas
        distintas. `None` (não `[]`) quando não sobra nada — a coluna de citações fica
        nula, que é o que o front usa para não renderizar a seção."""
        validos: list = []
        usadas: set = set()
        for d in destaques:
            if d.persona_id in personas_validas and d.persona_id not in usadas:
                validos.append({"texto": d.texto, "persona_id": d.persona_id})
                usadas.add(d.persona_id)
            if len(validos) >= 3:
                break
        return validos or None

    async def _sintetizar_bloco(
        self,
        llm: LLMClient,
        bloco: str,
        respostas_rows: list,
        *,
        entrevista_id: str | None = None,
        detalhe: str | None = None,
        contexto: ContextoDaPesquisa | None = None,
    ) -> tuple[str, list | None]:
        personas_validas = {r.get("persona_id") for r in respostas_rows if r.get("persona_id")}
        try:
            # Escopo SÓ em volta da chamada: o chamador é um async generator cujos
            # `__anext__` rodam em tasks diferentes (sse.py) — um `with` atravessando
            # `yield` resetaria o ContextVar em outro contexto.
            with (
                llm_call_scope(entrevista_id=entrevista_id),
                llm_call_detail(_detalhe(detalhe or f"bloco · {bloco}")),
                llm_operation_scope(OP_QUALI_SYNTHESIS_BLOCK),
            ):
                out = await llm.structured(
                    [{"role": "system", "content": _SYSTEM_SINTESE},
                     {"role": "user", "content": self._prompt_bloco(bloco, respostas_rows, contexto)}],
                    SinteseBlocoOut,
                )
        except Exception as e:
            return f"Erro ao gerar síntese: {str(e)}", None
        return out.sintese, self._filtrar_destaques(out.destaques, personas_validas)

    @staticmethod
    async def _sintetizar_pergunta(
        llm: LLMClient,
        pergunta: str,
        respostas: list,
        *,
        entrevista_id: str | None = None,
        detalhe: str | None = None,
        contexto: ContextoDaPesquisa | None = None,
    ) -> str:
        respostas_q_text = "\n".join(f"- {resp}" for resp in respostas)
        pergunta_prompt = bloco_contexto_sintese(contexto or ContextoDaPesquisa()) + f"""Analise as respostas de {len(respostas)} persona(s) para a pergunta abaixo.
Gere um resumo analítico de 2-3 frases identificando padrões, consensos ou divergências relevantes.

Pergunta: "{pergunta}"

Respostas:
{respostas_q_text}

Resumo:"""
        try:
            with (
                llm_call_scope(entrevista_id=entrevista_id),
                llm_call_detail(_detalhe(detalhe or f"pergunta · {pergunta}")),
                llm_operation_scope(OP_QUALI_SYNTHESIS_QUESTION),
            ):
                return await llm.chat(
                    [{"role": "system", "content": _SYSTEM_SINTESE},
                     {"role": "user", "content": pergunta_prompt}],
                    max_tokens=500,
                )
        except Exception as e:
            return f"Erro: {str(e)}"

    async def _sintetizar_events(
        self, entrevista_id: str, user_id: str, *, llm: LLMClient
    ) -> AsyncGenerator[dict, None]:
        async with self._uow_factory() as u:
            entrevista = await u.entrevistas.obter(entrevista_id, user_id)
            if not entrevista:
                yield {"type": "error", "detail": "Entrevista não encontrada"}
                return
            bloco_data, total_steps = await self._coletar_bloco_data(
                u, entrevista_id, getattr(entrevista, "roteiro", None)
            )
        # Lido da entrevista gravada (PC-07): vale também para o `/sintetizar`, que não
        # recebe body.
        contexto = ContextoDaPesquisa.da_entrevista(entrevista)

        current_step = 0
        sinteses: dict = {}
        sinteses_perguntas: list = []
        total_blocos = len(bloco_data)
        total_perguntas = sum(len(pu) for _, _, pu in bloco_data)
        n_pergunta = 0

        for n_bloco, (bloco, respostas_rows, perguntas_unicas) in enumerate(bloco_data, start=1):
            yield self._progresso("bloco", current_step, total_steps, bloco=bloco)
            sintese_bloco, citacoes = await self._sintetizar_bloco(
                llm, bloco, respostas_rows,
                entrevista_id=entrevista_id,
                detalhe=f"bloco {n_bloco}/{total_blocos} · {bloco}",
                contexto=contexto,
            )

            async with self._uow_factory() as u:
                await u.sinteses.salvar_sintese(entrevista_id, bloco, sintese_bloco, citacoes)
                await u.commit()
            sinteses[bloco] = sintese_bloco
            current_step += 1

            for pergunta, respostas in perguntas_unicas.items():
                yield self._progresso(
                    "pergunta", current_step, total_steps, bloco=bloco, pergunta=pergunta
                )
                n_pergunta += 1
                sintese_q = await self._sintetizar_pergunta(
                    llm, pergunta, respostas,
                    entrevista_id=entrevista_id,
                    detalhe=f"pergunta {n_pergunta}/{total_perguntas} · {bloco} › {pergunta}",
                    contexto=contexto,
                )
                async with self._uow_factory() as u:
                    await u.sinteses.salvar_sintese_pergunta(entrevista_id, bloco, pergunta, sintese_q)
                    await u.commit()
                sinteses_perguntas.append({"bloco": bloco, "pergunta": pergunta, "sintese": sintese_q})
                current_step += 1

        yield {"type": "done", "sinteses": sinteses, "sinteses_perguntas": sinteses_perguntas}

    async def sintetizar_entrevista_stream(
        self, entrevista_id: str, user_id: str, *, llm: LLMClient
    ) -> AsyncGenerator[str, None]:
        async for ev in self._sintetizar_events(entrevista_id, user_id, llm=llm):
            yield _sse(ev)

    async def gerar_sintese_geral(
        self, entrevista_id: str, user_id: str, objetivo: str, *, llm: LLMClient
    ) -> dict:
        async with self._uow_factory() as u:
            sinteses_bloco = {s.bloco: s.sintese for s in await u.sinteses.get_sinteses(entrevista_id, user_id)}
            sinteses_pergunta = [
                {"bloco": s.bloco, "pergunta": s.pergunta, "sintese": s.sintese}
                for s in await u.sinteses.get_sinteses_perguntas(entrevista_id, user_id)
            ]
            personas_rows = await u.entrevistas.respostas_por_persona(entrevista_id, user_id)
            entrevista = await u.entrevistas.obter(entrevista_id, user_id)
        foco = ContextoDaPesquisa.da_entrevista(entrevista).rotulo_foco

        personas_vistas: dict = {}
        for r in personas_rows:
            pid = r.get("persona_id")
            if pid and pid not in personas_vistas:
                personas_vistas[pid] = r.get("persona_nome", "Persona")
        personas_ids_validos = set(personas_vistas.keys())

        if not sinteses_bloco:
            return {}

        blocos_txt = "\n\n".join(f"## {bloco}\n{sintese}" for bloco, sintese in sinteses_bloco.items())
        perguntas_txt = (
            "\n".join(f"- [{sp['bloco']}] {sp['pergunta']}: {sp['sintese']}" for sp in sinteses_pergunta)
            if sinteses_pergunta else "(sem sínteses por pergunta)"
        )
        personas_txt = "\n".join(f"- ID: {pid} | Nome: {nome}" for pid, nome in personas_vistas.items())
        # Foco da pesquisa (PC-07), lido da entrevista gravada; sem foco, o prompt é o de antes.
        foco_txt = f"\nFOCO DA PESQUISA: {foco}\n" if foco else ""

        system_prompt = (
            "Você é um analista de pesquisa qualitativa. "
            "Produza uma síntese executiva fiel às evidências. "
            "Não invente dados ou citações que não estejam nas sínteses fornecidas. "
            "Responda APENAS com JSON válido conforme o schema solicitado."
        )
        user_prompt = f"""Com base nas sínteses abaixo de uma pesquisa qualitativa, produza uma síntese executiva em JSON.

OBJETIVO DA PESQUISA:
{objetivo or "(não especificado)"}
{foco_txt}
PERSONAS PARTICIPANTES (use persona_id exato para citacao_destaque):
{personas_txt}

SÍNTESES POR BLOCO:
{blocos_txt}

SÍNTESES POR PERGUNTA:
{perguntas_txt}

Retorne JSON com o seguinte schema:
{{
  "resposta_objetivo": "1-2 frases respondendo ao objetivo (máx 280 chars)",
  "highlights": [
    {{"texto": "achado em 60-90 chars", "bloco_origem": "título do bloco correspondente"}}
  ],
  "divergencias": ["tensão observada entre perfis (opcional, 1-2 itens)"],
  "citacao_destaque": {{"texto": "frase emblemática de uma persona", "persona_id": "id exato da lista acima"}},
  "numeros": [{{"valor": "78%", "rotulo": "descrição", "icone": "percent"}}]
}}

Regras:
- highlights: entre 3 e 5 itens
- numeros: apenas se sustentado pelos dados; senão omita o campo
- citacao_destaque.persona_id: OBRIGATORIAMENTE um id da lista de personas acima
- divergencias: opcional; omita se não houver tensão clara
"""
        with (
            llm_call_scope(entrevista_id=entrevista_id),
            llm_operation_scope(OP_QUALI_SYNTHESIS_OVERALL),
        ):
            resultado = await llm.structured(
                [{"role": "system", "content": system_prompt},
                 {"role": "user", "content": user_prompt}],
                SinteseGeralOut,
            )
        if resultado.citacao_destaque and resultado.citacao_destaque.persona_id not in personas_ids_validos:
            resultado = resultado.model_copy(update={"citacao_destaque": None})

        payload = resultado.model_dump(exclude_none=True)
        async with self._uow_factory() as u:
            await u.sinteses.salvar_sintese_geral(entrevista_id, payload)
            await u.commit()
        return payload

    @staticmethod
    def _evento_geracao(ev: dict) -> tuple[str | None, bool]:
        """Traduz um evento da geração para (SSE a emitir | None, encerrar o stream?).

        O "done" cai no `None` FINAL de propósito: ele fecha apenas a fase de GERAÇÃO e o
        stream continua para a síntese. Repassá-lo faria o cliente tratar o fluxo como
        concluído no meio do caminho — o front encerra ao ver o evento de conclusão, não
        ao ver o fim do stream. Quem sinaliza o fim de verdade é a fase de síntese.
        """
        tipo = ev.get("type")
        if tipo == "iniciada":
            return _sse(ev), False
        if tipo == "progress":
            return _sse({**ev, "fase": "geracao", "pct": _pct_geracao(ev.get("pct", 0))}), False
        if tipo == "error":
            return _sse({**ev, "fase": "geracao"}), True
        return None, False

    async def _fase_sintese(
        self, entrevista_id: str, user_id: str, *, llm: LLMClient
    ) -> AsyncGenerator[str, None]:
        try:
            async for ev in self._sintetizar_events(entrevista_id, user_id, llm=llm):
                tipo = ev.get("type")
                if tipo == "progress":
                    yield _sse({**ev, "fase": "sintese", "pct": _pct_sintese(ev.get("pct", 0))})
                elif tipo == "error":
                    yield _sse({**ev, "fase": "sintese"})
                    break
        except Exception as e:
            yield _sse({"type": "error", "fase": "sintese", "detail": str(e)})

    async def _fase_sintese_geral(
        self, entrevista_id: str, user_id: str, objetivo: str, *, llm: LLMClient
    ) -> AsyncGenerator[str, None]:
        yield _sse({"type": "progress", "fase": "sintese_geral", "pct": _pct_sg(0)})
        try:
            await self.gerar_sintese_geral(entrevista_id, user_id, objetivo or "", llm=llm)
            yield _sse({"type": "progress", "fase": "sintese_geral", "pct": _pct_sg(100)})
        except Exception as e:
            yield _sse({"type": "error", "fase": "sintese_geral", "detail": str(e)})

    @staticmethod
    async def _fase_resultado(
        entrevista_service, entrevista_id: str, tenant_id: str | None
    ) -> AsyncGenerator[str, None]:
        try:
            resultado = await entrevista_service.resultados_entrevista(entrevista_id, tenant_id)
            yield _sse({"type": "resultado", **resultado})
        except Exception as e:
            yield _sse({"type": "error", "fase": "resultado", "detail": str(e)})

    async def gerar_entrevista_stream(
        self,
        entrevista_service,
        perguntas: list[dict],
        nome: str,
        persona_ids: list[str],
        objetivo: str,
        user_id: str,
        tenant_id: str | None = None,
        *,
        llm: LLMClient,
        entrevista_id: str | None = None,
        foco: str | None = None,
        introducao: str | None = None,
        guia: dict | None = None,
    ) -> AsyncGenerator[str, None]:
        """Stream único: geração (0-60%) → síntese (60-90%) → síntese geral (90-99%) → resultado.

        `foco`, `introducao` e `guia` (opcionais, PC-03) vão à entrevista e são gravados
        nela; as sínteses os leem da entrevista gravada."""
        try:
            async for ev in entrevista_service._iniciar_entrevista_v2_events(
                perguntas, nome, persona_ids, user_id, tenant_id, llm=llm, objetivo=objetivo,
                entrevista_id=entrevista_id, foco=foco, introducao=introducao, guia=guia,
            ):
                if ev.get("type") == "iniciada":
                    entrevista_id = ev.get("entrevista_id")
                sse, encerrar = self._evento_geracao(ev)
                if sse:
                    yield sse
                if encerrar:
                    return
        except Exception as e:
            yield _sse({"type": "error", "fase": "geracao", "detail": str(e)})
            return

        if not entrevista_id:
            yield _sse({"type": "error", "fase": "geracao", "detail": "entrevista_id não capturado"})
            return

        async for sse in self._fase_sintese(entrevista_id, user_id, llm=llm):
            yield sse
        async for sse in self._fase_sintese_geral(entrevista_id, user_id, objetivo, llm=llm):
            yield sse
        async for sse in self._fase_resultado(entrevista_service, entrevista_id, tenant_id):
            yield sse
