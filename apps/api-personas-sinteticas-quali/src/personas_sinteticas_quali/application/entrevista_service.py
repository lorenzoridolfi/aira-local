"""Processamento de entrevistas + resultados + CRUD — versão async (hexagonal).

Porta o `EntrevistaService` (funções de `services/entrevista.py` do serviço
`api-personas-sinteticas-quali`) para o núcleo hexagonal, trocando o modelo de
threads (ThreadPoolExecutor + threading.Thread) por asyncio (Semaphore +
asyncio.Queue), no mesmo estilo de `persona_generation`.

Preserva EXATAMENTE os shapes de dict de resultados/amostra/progresso — o
frontend depende deles. Só a origem dos dados muda (db.* → repos via UoW).

A **síntese** (geração via LLM) NÃO é portada aqui (é outra task); as sínteses
já persistidas são apenas LIDAS em `_agregar_resultados`.

Fronteiras honradas:
- Sem HTTP (erros de domínio, nunca HTTPException) e sem SQL (apenas ports).
- Sem disco: o fluxo v1 original extraía PDF/JSON e salvava o upload em
  `DADOS_DIR` — isso é responsabilidade do adapter HTTP. Aqui `iniciar_entrevista`
  recebe o `texto` já extraído e não persiste arquivo (`arquivo_path=None`).
- Concorrência: cada worker persiste na SUA própria sessão via `uow_factory`
  (sessões asyncpg não são compartilháveis entre tarefas concorrentes); as
  leituras/escritas sequenciais de orquestração usam o `uow` compartilhado.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
import uuid
from collections.abc import AsyncGenerator, Callable
from datetime import datetime
from typing import Optional

from personas_sinteticas_quali.application import roteiro
# Importada solta: em `atualizar_entrevista` o parâmetro `roteiro` esconde o módulo.
from personas_sinteticas_quali.application.roteiro import REGRAS_DE_REALISMO, blocos_do_roteiro
from personas_sinteticas_quali.application.contexto_pesquisa import (
    ContextoDaPesquisa,
    textos_da_entrevista,
)
from personas_sinteticas_quali.application.geracao import make_camada
from personas_sinteticas_quali.domain import (
    STATUS_CONCLUIDO,
    STATUS_CONCLUIDO_COM_ERROS,
    STATUS_PROCESSANDO,
    STATUS_RASCUNHO,
    Entrevista,
    EntrevistaNaoEncontrada,
    PayloadVazio,
    Persona,
    RoteiroVazio,
)
from personas_sinteticas_quali.domain.persona_dados import (
    atributos_comportamentais_frontend,
    atributos_demograficos_frontend,
    atributos_firmograficos_frontend,
    safe_json_load,
)
from personas_sinteticas_quali.application.llm_usage_context import (
    OP_QUALI_INTERVIEW_PERSONA,
    llm_call_detail,
    llm_call_persona,
    llm_call_scope,
    llm_operation_scope,
)
from personas_sinteticas_quali.ports import LLMClient, RespostaTruncada, UnitOfWork


# Mensagem única de `EntrevistaNaoEncontrada`. As 9 ocorrências têm o mesmo
# significado — o id pedido não existe (ou não é do tenant do chamador). A
# distinção entre "não existe" e "não é seu" é deliberadamente invisível ao
# cliente: revelá-la permitiria enumerar entrevistas de outros tenants.
MSG_ENTREVISTA_NAO_ENCONTRADA = "Entrevista não encontrada"


def _sse(data: dict) -> str:
    return f"data: {json.dumps(data, ensure_ascii=False)}\n\n"


logger = logging.getLogger(__name__)


async def _personas_da_entrevista(
    u, entrevista_id: str, tenant_id: Optional[str], selected_ids: Optional[list[str]]
) -> list:
    """Personas da entrevista no escopo do tenant, com o diagnóstico no log.

    "Nenhuma persona encontrada" chega ao usuário sem dizer POR QUÊ. Quando um id
    pedido fica de fora, o log registra o tenant e o dono REAIS dele ao lado do
    tenant resolvido — é o que separa "persona de outro cliente" (tenant resolvido
    errado, ex.: request sem `x-customer-id`) de "id inexistente".
    """
    personas = await u.personas.para_entrevista(tenant_id, selected_ids)
    logger.info(
        "entrevista_personas entrevista_id=%s tenant_resolvido=%s pedidas=%s encontradas=%d",
        entrevista_id, tenant_id,
        len(selected_ids) if selected_ids else "todas", len(personas),
    )
    if selected_ids:
        achadas = {str(p.id) for p in personas}
        faltando = [pid for pid in selected_ids if pid not in achadas]
        if faltando:
            escopo = await u.personas.escopo_de(faltando)
            for pid in faltando:
                real = escopo.get(pid)
                logger.warning(
                    "entrevista_persona_fora_do_escopo entrevista_id=%s persona_id=%s "
                    "tenant_resolvido=%s tenant_da_persona=%s dono_da_persona=%s",
                    entrevista_id, pid, tenant_id,
                    real["tenant_id"] if real else "INEXISTENTE",
                    real["user_id"] if real else "-",
                )
    return personas


# ── Entrevista por bloco (PC-09/10) ───────────────────────────────────────────
# Uma chamada por bloco: a saída de cada uma é pequena (as respostas de um bloco), e
# o teto abaixo sobra; ainda assim a resposta cortada é detectada pelo
# `finish_reason` e o bloco é refeito.
MAX_TOKENS_POR_BLOCO = 4000
# 1 tentativa + 2 retries do bloco.
TENTATIVAS_POR_BLOCO = 3
MOTIVO_TRUNCADA = "resposta truncada pelo limite de tokens"
MOTIVO_JSON_INVALIDO = "JSON inválido"

_TEMA_ANTIGO_ANCORADO = re.compile(
    r"(Você está participando de uma pesquisa qualitativa) sobre .*?\.(\nResponda como esta pessoa REAL)",
    re.DOTALL,
)
_TEMA_ANTIGO_LINHA = re.compile(r"(uma pesquisa qualitativa) sobre [^\n]*")


class RespostaInvalida(ValueError):
    """O texto do modelo não traz as respostas do bloco em JSON utilizável."""


class BlocoSemResposta(RuntimeError):
    """O bloco esgotou as tentativas; a mensagem é o motivo da última."""


def neutralizar_tema_antigo(prompt: str) -> str:
    """Tira o "pesquisa qualitativa sobre <briefing>" do prompt salvo (PC-12).

    Personas antigas, sem as três chaves para remontar, têm o prompt do dia da
    geração, em que o `tema` era o texto do perfil do público — não o assunto da
    pesquisa. A frase vira "uma pesquisa qualitativa"; o assunto de verdade chega
    pela mensagem da entrevista. O tema pode ter várias linhas: a forma ancorada no
    template vem primeiro; sem a âncora, corta até o fim da linha.
    """
    if not isinstance(prompt, str) or "pesquisa qualitativa sobre " not in prompt:
        return prompt
    novo, n = _TEMA_ANTIGO_ANCORADO.subn(r"\1.\2", prompt, count=1)
    if n:
        return novo
    return _TEMA_ANTIGO_LINHA.sub(r"\1.", prompt, count=1)


def _normalizar(texto) -> str:
    return " ".join(str(texto or "").lower().split())


def _decodificar_json(raw: str):
    """JSON do texto do modelo, tolerando cerca de código e texto em volta.

    Tenta o texto inteiro; depois decodifica a partir de cada `[`/`{` até achar um
    valor JSON — `raw_decode` para no fim do valor, então nada além dele é lido.
    Nenhum valor → `RespostaInvalida`.
    """
    texto = (raw or "").strip()
    if texto.startswith("```"):
        texto = re.sub(r"^```[a-zA-Z]*\s*", "", texto)
        texto = re.sub(r"\s*```\s*$", "", texto)
    try:
        return json.loads(texto)
    except ValueError:
        pass
    decoder = json.JSONDecoder()
    for i, ch in enumerate(texto):
        if ch in "[{":
            try:
                valor, _ = decoder.raw_decode(texto, i)
            except ValueError:
                continue
            if isinstance(valor, (list, dict)):
                return valor
    raise RespostaInvalida("nenhum JSON reconhecível na resposta")


def _perguntas_por_bloco(perguntas: list[dict]) -> list[tuple[str, list[dict]]]:
    """Os blocos na ordem do roteiro, cada um com as suas perguntas.

    Bloco repetido mais adiante no roteiro se junta ao primeiro (mesma regra de
    `blocos_do_roteiro`).
    """
    blocos: dict[str, list[dict]] = {}
    for p in perguntas:
        blocos.setdefault(p["bloco"], []).append(p)
    return list(blocos.items())


def _status_final(ok_count: int, total: int) -> str:
    """`concluido` só quando toda persona respondeu todos os blocos (PC-10)."""
    return STATUS_CONCLUIDO if ok_count >= total else STATUS_CONCLUIDO_COM_ERROS


def _mensagem_de_erro(blocos_com_erro: list[dict], total_blocos: int) -> str:
    """O `erro` da persona: quais blocos ficaram sem resposta e por quê."""
    detalhes = "; ".join(f"«{b['bloco']}»: {b['motivo']}" for b in blocos_com_erro)
    gravados = total_blocos - len(blocos_com_erro)
    return (
        f"{len(blocos_com_erro)} de {total_blocos} bloco(s) sem resposta — {detalhes}. "
        + (f"Os outros {gravados} bloco(s) foram gravados." if gravados else "Nenhum bloco foi gravado.")
    )


# --- TEMPORÁRIO: instrumentação de performance do /resultados ----------------
# Remover após diagnosticar a lentidão. Loga o tempo de cada round-trip ao RDS.
_perf_log = logging.getLogger("personas_sinteticas_quali.perf")


async def _timed(label: str, coro):
    _t0 = time.perf_counter()
    result = await coro
    _perf_log.info("[perf] %-26s %8.1f ms", label, (time.perf_counter() - _t0) * 1000)
    return result


class EntrevistaService:
    def __init__(
        self,
        uow: UnitOfWork,
        uow_factory: Callable[[], UnitOfWork],
        *,
        max_workers: int,
    ) -> None:
        # `uow` para CRUD/leituras (sequenciais); `uow_factory` para os workers
        # concorrentes (cada um com sessão própria).
        self._uow = uow
        self._uow_factory = uow_factory
        self._max_workers = max_workers if max_workers and max_workers > 0 else 10

    # ── Processamento de UMA persona ────────────────────────────────────────
    async def _persistir_prompt_simulacao(
        self, persona_id: str, persona_dados: dict, prompt_simulacao: str
    ) -> None:
        """Grava o prompt já sincronizado no JSON. Falha de escrita é ENGOLIDA de
        propósito: é cache de conveniência para a próxima execução, e a entrevista em
        curso já tem o prompt em memória — derrubá-la por isso seria pior."""
        try:
            async with self._uow_factory() as u:
                await u.personas.atualizar_calibracao(persona_id, persona_dados, prompt_simulacao)
                await u.commit()
        except Exception:
            pass

    async def _sincronizar_prompt_da_coluna(
        self, persona_id: str, persona_dados: dict, prompt_simulacao
    ) -> None:
        """Se o prompt só existe na COLUNA, espelha no JSON em memória e persiste."""
        if not (isinstance(prompt_simulacao, str) and prompt_simulacao.strip()):
            return
        if persona_dados.get("prompt_simulacao") == prompt_simulacao:
            return
        persona_dados["prompt_simulacao"] = prompt_simulacao
        await self._persistir_prompt_simulacao(persona_id, persona_dados, prompt_simulacao)

    async def _reconstruir_prompt_da_calibracao(
        self, persona_id: str, persona_dados, camada
    ) -> Optional[str]:
        """Prompt ausente mas calibração presente: reconstrói SEM recalibrar (não gasta
        LLM) e persiste. `fase2` é o nome legado da mesma estrutura. Devolve None quando
        não dá para reconstruir — aí o chamador cai no roteiro genérico."""
        if not isinstance(persona_dados, dict):
            return None
        calibracao = persona_dados.get("calibracao")
        if not isinstance(calibracao, dict):
            calibracao = persona_dados.get("fase2")
        perfil_basico = persona_dados.get("perfil_basico")
        if not (isinstance(calibracao, dict) and isinstance(perfil_basico, dict)):
            return None
        try:
            prompt_recuperado = camada.gerar_prompt_simulacao(perfil_basico, calibracao)
        except Exception:
            return None
        if not (isinstance(prompt_recuperado, str) and prompt_recuperado.strip()):
            return None
        persona_dados["prompt_simulacao"] = prompt_recuperado
        # ⚠️ O prompt é devolvido MESMO se a escrita falhar. No original a atribuição a
        # `prompt_simulacao` acontecia ANTES do `async with` de persistência, dentro do
        # mesmo `try/except: pass` — então uma falha de banco perdia só o cache, nunca o
        # prompt reconstruído. Inverter isso jogaria a entrevista no roteiro genérico por
        # causa de um erro de escrita.
        await self._persistir_prompt_simulacao(persona_id, persona_dados, prompt_recuperado)
        return prompt_recuperado

    @staticmethod
    def _remontar_do_gerado(persona_dados, camada) -> Optional[str]:
        """Remonta o prompt a partir do que a geração gravou, sem LLM.

        O prompt salvo é uma foto do template no dia da geração: conserto no template
        (o episódio marcante que não era lido, o JTBD que não chegava) não alcançava as
        personas já criadas, e o de toda persona anterior trazia o perfil do público
        como "tema" da pesquisa. Só remonta quando a persona tem a identidade inteira;
        as anteriores a ela seguem pelo prompt salvo."""
        if not isinstance(persona_dados, dict):
            return None
        identidade = persona_dados.get("identidade_completa")
        identity_core = identidade.get("identity_core") if isinstance(identidade, dict) else None
        perfil_basico = persona_dados.get("perfil_basico")
        calibracao = persona_dados.get("calibracao")
        if not all(isinstance(x, dict) for x in (identity_core, perfil_basico, calibracao)):
            return None
        perfil = {**perfil_basico, "motivacao_jtbd": persona_dados.get("motivacao_jtbd")}
        resumo = persona_dados.get("resumo_persona")
        try:
            prompt = camada.gerar_prompt_simulacao(
                perfil, calibracao, identidade=identity_core,
                resumo_persona=resumo if isinstance(resumo, dict) else None,
            )
        except Exception:
            return None
        return prompt if isinstance(prompt, str) and prompt.strip() else None

    async def _resolver_prompt_simulacao(
        self, persona: Persona, persona_dados, camada
    ) -> Optional[str]:
        prompt_simulacao = persona.prompt_simulacao or persona_dados.get("prompt_simulacao")
        remontado = self._remontar_do_gerado(persona_dados, camada)
        if remontado:
            if remontado != prompt_simulacao:
                persona_dados["prompt_simulacao"] = remontado
                await self._persistir_prompt_simulacao(persona.id, persona_dados, remontado)
            return remontado
        await self._sincronizar_prompt_da_coluna(persona.id, persona_dados, prompt_simulacao)
        if isinstance(prompt_simulacao, str) and prompt_simulacao.strip():
            # Neutralizado SÓ em memória (PC-12): a política deste caminho é gravar o
            # prompt da coluna como está (`_sincronizar_prompt_da_coluna`), e reescrever
            # o salvo apagaria o rastro do que a persona antiga ouvia.
            return neutralizar_tema_antigo(prompt_simulacao)
        return await self._reconstruir_prompt_da_calibracao(persona.id, persona_dados, camada)

    @staticmethod
    def _secao_respostas_anteriores(anteriores: Optional[list[dict]]) -> str:
        """O que a persona já respondeu nesta entrevista, bloco a bloco (PC-09)."""
        if not anteriores:
            return ""
        linhas = [
            "O QUE VOCÊ JÁ RESPONDEU NESTA ENTREVISTA (mantenha a coerência com isso; "
            "não repita as mesmas histórias):"
        ]
        bloco_atual = None
        for r in anteriores:
            if r.get("bloco") != bloco_atual:
                bloco_atual = r.get("bloco")
                linhas.append(f"[{bloco_atual}]")
            linhas.append(f"P: {r.get('pergunta', '')}")
            linhas.append(f"R: {r.get('resposta', '')}")
        return "\n".join(linhas)

    @classmethod
    def _contexto_da_mensagem(
        cls,
        contexto: ContextoDaPesquisa,
        persona_dados,
        perguntas: list[dict],
        anteriores: Optional[list[dict]],
    ) -> str:
        """Pesquisa, fundo do grupo, guia, respostas anteriores e, por último, o
        material apresentado — tudo o que vem antes das perguntas."""
        secoes = textos_da_entrevista(contexto, persona_dados, perguntas)
        anteriores_txt = cls._secao_respostas_anteriores(anteriores)
        if anteriores_txt:
            # O material fica colado nas perguntas: é o que a persona acabou de ver.
            material = [s for s in secoes if s.startswith("MATERIAL APRESENTADO")]
            secoes = [s for s in secoes if not s.startswith("MATERIAL APRESENTADO")]
            secoes = secoes + [anteriores_txt] + material
        return "\n\n".join(secoes)

    @classmethod
    def _montar_mensagens(
        cls,
        prompt_simulacao,
        persona_dados,
        perguntas: list[dict],
        objetivo: str = "",
        *,
        contexto: Optional[ContextoDaPesquisa] = None,
        anteriores: Optional[list[dict]] = None,
        posicao_bloco: Optional[tuple[int, int]] = None,
    ) -> list[dict]:
        """Mensagens de UMA chamada da entrevista (um bloco de perguntas).

        Prompt calibrado vira a system message; sem ele, cai no roteiro genérico.
        O corte em 100 caracteres separa prompt real de resíduo ("", "n/a", etc.).

        O contexto da pesquisa vai na mensagem do usuário, e não no prompt da persona:
        a persona é gerada antes de existir pesquisa, e a mesma persona responde a
        pesquisas diferentes. Entra só o que tem valor (PC-03/05/06): objetivo e foco,
        o fundo do grupo (produto e resumo, sem pedir que a persona os cite), o guia
        como orientação de condução, as respostas que a persona já deu nos blocos
        anteriores e, colado nas perguntas, o MATERIAL APRESENTADO (a introdução).
        """
        if contexto is None:
            contexto = ContextoDaPesquisa.de(objetivo)
        elif objetivo and not contexto.objetivo:
            contexto = ContextoDaPesquisa.de(objetivo, contexto.foco, contexto.introducao, contexto.guia)
        preambulo = cls._contexto_da_mensagem(contexto, persona_dados, perguntas, anteriores)

        if not (
            prompt_simulacao
            and isinstance(prompt_simulacao, str)
            and len(prompt_simulacao) > 100
        ):
            return [
                {
                    "role": "system",
                    "content": (
                        "Você simula personas respondendo entrevistas de pesquisa "
                        "qualitativa. Retorne APENAS JSON válido."
                    ),
                },
                {
                    "role": "user",
                    "content": roteiro.montar_prompt_persona(
                        persona_dados if isinstance(persona_dados, dict) else {},
                        perguntas,
                        contexto=preambulo,
                    ),
                },
            ]

        pergs = "\n".join([f'[{p["bloco"]}] {p["pergunta"]}' for p in perguntas])
        bloco_txt = ""
        if posicao_bloco and posicao_bloco[1] > 1 and perguntas:
            i, n = posicao_bloco
            bloco_txt = f"Agora o bloco {i} de {n}: {perguntas[0]['bloco']}.\n"
        user_msg = (
            (preambulo + "\n\n" if preambulo else "")
            + "Responda as perguntas abaixo como essa persona.\n"
            + bloco_txt
            + "\n"
            + REGRAS_DE_REALISMO
            + "\n"
            "Retorne APENAS um JSON array, um objeto por pergunta e na mesma ordem: "
            "[{\"bloco\": \"...\", \"pergunta\": \"...\", \"resposta\": \"...\"}]\n\n"
            f"Perguntas:\n{pergs}"
        )
        return [
            {"role": "system", "content": prompt_simulacao},
            {"role": "user",   "content": user_msg},
        ]

    @staticmethod
    def _parsear_respostas(raw: str, perguntas: list[dict]) -> list[dict]:
        """Respostas do bloco a partir do texto do modelo; `RespostaInvalida` se não der.

        Sem regex gulosa e sem degradação: antes, texto sem array virava a resposta de
        TODAS as perguntas (lixo gravado como resposta e persona `concluido`). Agora:

        - aceita o JSON puro, cercado de ```json``` ou com texto antes (decodifica a
          partir do primeiro `[` com `raw_decode`, que para no fim do array);
        - aceita também `{"respostas": [...]}`;
        - cada pergunta do bloco precisa de uma resposta em texto não vazio. Casa por
          texto da pergunta (normalizado) e, quando o modelo reescreveu a pergunta,
          pela posição — desde que o array tenha o tamanho do bloco.

        O que é gravado leva o bloco e a pergunta DO ROTEIRO, nunca os do modelo: a
        síntese agrupa pelo texto da pergunta.
        """
        dados = _decodificar_json(raw)
        if isinstance(dados, dict):
            dados = dados.get("respostas")
        if not isinstance(dados, list):
            raise RespostaInvalida("a resposta não traz um JSON array")
        itens = [d for d in dados if isinstance(d, dict)]

        por_texto: dict[str, str] = {}
        for d in itens:
            resp = d.get("resposta")
            if isinstance(d.get("pergunta"), str) and isinstance(resp, str) and resp.strip():
                por_texto.setdefault(_normalizar(d["pergunta"]), resp.strip())

        saida = []
        for i, p in enumerate(perguntas):
            resposta = por_texto.get(_normalizar(p["pergunta"]))
            if resposta is None and len(itens) == len(perguntas):
                r = itens[i].get("resposta")
                resposta = r.strip() if isinstance(r, str) and r.strip() else None
            if resposta is None:
                raise RespostaInvalida(f"sem resposta para a pergunta {i + 1} do bloco")
            saida.append({"bloco": p["bloco"], "pergunta": p["pergunta"], "resposta": resposta})
        return saida

    async def _registrar_erro_persona(
        self, entrevista_id: str, persona_id: str, erro: str
    ) -> None:
        try:
            async with self._uow_factory() as u:
                await u.entrevistas.atualizar_status_persona(
                    entrevista_id, persona_id, "erro", erro=erro
                )
                await u.commit()
        except Exception:
            pass

    async def _entrevistar_bloco(
        self,
        llm: LLMClient,
        messages: list[dict],
        perguntas: list[dict],
        is_reasoning: bool,
    ) -> list[dict]:
        """Uma chamada por tentativa; truncada ou JSON inválido refaz o bloco.

        `TENTATIVAS_POR_BLOCO` no total (1 + 2 retries). Persistindo, levanta
        `BlocoSemResposta` com o motivo da última tentativa — o texto cru nunca vira
        resposta. Erro da LLM (rede, 5xx) já passou pelos retries do adapter e sobe
        direto como `BlocoSemResposta` também.
        """
        motivo = ""
        for _ in range(TENTATIVAS_POR_BLOCO):
            try:
                raw = await llm.chat(
                    messages,
                    temperature=(None if is_reasoning else 0.8),
                    max_tokens=MAX_TOKENS_POR_BLOCO,
                    exigir_completa=True,
                )
            except RespostaTruncada:
                motivo = MOTIVO_TRUNCADA
                continue
            except Exception as exc:
                raise BlocoSemResposta(f"falha da LLM: {exc}") from exc
            try:
                return self._parsear_respostas((raw or "").strip(), perguntas)
            except RespostaInvalida as exc:
                motivo = f"{MOTIVO_JSON_INVALIDO} ({exc})"
        raise BlocoSemResposta(motivo)

    async def _gravar_respostas_do_bloco(
        self, entrevista_id: str, persona_id: str, respostas: list[dict]
    ) -> None:
        async with self._uow_factory() as u:
            await u.entrevistas.inserir_respostas(entrevista_id, persona_id, respostas)
            await u.commit()

    async def _processar_uma_persona(
        self,
        persona: Persona,
        entrevista_id: str,
        perguntas: list[dict],
        is_reasoning: bool,
        llm: LLMClient,
        camada,
        objetivo: str = "",
        *,
        contexto: Optional[ContextoDaPesquisa] = None,
        posicao: int = 1,
        total: int = 1,
    ) -> dict:
        """Entrevista UMA persona, uma chamada LLM por bloco (PC-09/10).

        Cada bloco leva o contexto da pesquisa e as respostas que a persona já deu nos
        blocos anteriores; as respostas de cada bloco são gravadas assim que chegam.
        Bloco que não volta inteiro (truncado, JSON inválido, falha da LLM) depois dos
        retries fica SEM resposta gravada e entra na mensagem de erro da persona.

        Retorna {"persona_id", "ok", "error", "blocos_com_erro"}:
        - todos os blocos ok → persona `concluido`, `ok=True`, conta em `processadas`;
        - algum bloco sem resposta → persona `erro` (a mensagem lista os blocos e diz
          que os demais foram gravados), `ok=False`, não conta em `processadas`.

        As chamadas vão para o log da LLM com a pesquisa, a persona e o detalhe
        ``bloco <i>/<n> · <bloco>``; o escopo é aberto aqui, dentro do worker: as tasks
        concorrentes herdam só o contexto da rota.
        """
        persona_id = persona.id
        persona_nome = persona.nome or ""
        persona_dados = persona.dados
        if contexto is None:
            contexto = ContextoDaPesquisa.de(objetivo)
        async with self._uow_factory() as u:
            await u.entrevistas.criar_status_persona(entrevista_id, persona_id, persona_nome)
            await u.commit()
        try:
            prompt_simulacao = await self._resolver_prompt_simulacao(
                persona, persona_dados, camada
            )
            blocos = _perguntas_por_bloco(perguntas)
            anteriores: list[dict] = []
            blocos_com_erro: list[dict] = []
            with (
                llm_call_scope(entrevista_id=entrevista_id),
                llm_call_persona(persona_id, f"persona {posicao}/{total} · {persona_nome}"),
                llm_operation_scope(OP_QUALI_INTERVIEW_PERSONA),
            ):
                for i, (bloco, pergs) in enumerate(blocos, start=1):
                    messages = self._montar_mensagens(
                        prompt_simulacao, persona_dados, pergs,
                        contexto=contexto, anteriores=anteriores,
                        posicao_bloco=(i, len(blocos)),
                    )
                    try:
                        with llm_call_detail(f"bloco {i}/{len(blocos)} · {bloco}"):
                            respostas = await self._entrevistar_bloco(
                                llm, messages, pergs, is_reasoning
                            )
                    except BlocoSemResposta as exc:
                        blocos_com_erro.append({"bloco": bloco, "motivo": str(exc)})
                        continue
                    await self._gravar_respostas_do_bloco(entrevista_id, persona_id, respostas)
                    anteriores.extend(respostas)

            if blocos_com_erro:
                erro = _mensagem_de_erro(blocos_com_erro, len(blocos))
                await self._registrar_erro_persona(entrevista_id, persona_id, erro)
                return {
                    "persona_id": persona_id, "ok": False, "error": erro,
                    "blocos_com_erro": [b["bloco"] for b in blocos_com_erro],
                }

            async with self._uow_factory() as u:
                await u.entrevistas.incrementar_processadas(entrevista_id)
                await u.entrevistas.atualizar_status_persona(entrevista_id, persona_id, "concluido")
                await u.commit()
            return {"persona_id": persona_id, "ok": True, "error": None, "blocos_com_erro": []}
        except Exception as e:
            await self._registrar_erro_persona(entrevista_id, persona_id, str(e))
            return {"persona_id": persona_id, "ok": False, "error": str(e), "blocos_com_erro": []}

    # ── Amostra (paridade de shape com o original) ──────────────────────────
    @staticmethod
    def _persona_info_from_dados(persona_dados_str):
        if not persona_dados_str:
            return {}
        try:
            dados = json.loads(persona_dados_str)
            demo = dados.get("demografia",
                dados.get("identidade_completa", {}).get("identity_core", {}).get("demographics", {})) or {}
            socio = demo.get("socioeconomico", {}) or {}
            loc = demo.get("localizacao", {}) or {}
            perfil = dados.get("perfil_basico", {}) or {}
            idade = demo.get("idade")
            if idade is None:
                idade = perfil.get("idade")
            return {
                "genero": demo.get("genero") or perfil.get("genero"),
                "idade": idade,
                "ocupacao": socio.get("ocupacao") or perfil.get("profissao"),
                "cidade": loc.get("cidade") or perfil.get("cidade"),
                "bairro": loc.get("bairro") or perfil.get("bairro"),
                "classe": socio.get("classe_social") or perfil.get("classe_social"),
                "escolaridade": socio.get("escolaridade") or socio.get("nivel_educacional") or perfil.get("escolaridade"),
            }
        except Exception:
            return {}

    def _agregar_amostra(self, respostas_rows: list) -> dict:
        """Computa {total, attributes[]} a partir das rows de respostas da entrevista.

        Chips demográficos (category=demographic): ids 'sexo'/'idade'/'escolaridade' como
        gate markers (value='') — o front calcula distribuições a partir de personas[].info.
        Chips comportamentais/contextuais (category=behavioral|contextual): distribuição real
        de tags por atributo, formatada como 'Tag1 (X%), Tag2 (Y%)' por frequência desc.
        Degrade silencioso: persona_dados inválido ou ausência de atributos → ignora a persona.
        """
        seen = self._personas_unicas(respostas_rows)
        total = len(seen)
        if total == 0:
            return {"total": 0, "attributes": []}

        attributes = self._chips_demograficos(seen)
        attr_category, attr_label = self._definicoes_de_atributos(seen)
        distribuicao = self._distribuicao_de_tags(seen, attr_category)

        attributes.extend(
            self._chip_de_distribuicao(attr_id, dist, total, attr_category, attr_label)
            for attr_id, dist in distribuicao.items()
        )
        return {"total": total, "attributes": attributes}

    @staticmethod
    def _respostas_com_dados_da_persona(data: dict) -> list[dict]:
        """Linhas de resposta com o `dados` da persona anexado.

        A função SQL devolve personas e respostas em listas separadas justamente para
        que o JSON da persona não trafegue repetido em cada resposta dela; aqui as
        duas são recasadas, mantendo a paridade com o formato do caminho v1.
        """
        personas_map = {p["id"]: p for p in (data.get("personas") or [])}
        return [
            {
                "persona_id": r["persona_id"],
                "bloco": r["bloco"],
                "pergunta": r["pergunta"],
                "resposta": r["resposta"],
                "criado_em": r["criado_em"],
                "persona_nome": r.get("persona_nome"),
                "persona_dados": (personas_map.get(r["persona_id"]) or {}).get("dados"),
            }
            for r in (data.get("respostas") or [])
        ]

    def _agrupar_respostas_por_persona(self, respostas_rows: list) -> dict[str, dict]:
        """`persona_id` → ficha da persona com a lista de respostas dela.

        A ficha é montada na primeira linha de cada persona; as demais só empilham
        respostas. A ordem de inserção segue a ordenação que veio da função SQL
        (persona_nome, criado_em) e é o que o front exibe.
        """
        personas: dict[str, dict] = {}
        for rr in respostas_rows:
            pid = rr["persona_id"]
            if pid not in personas:
                dados_persona = safe_json_load(rr.get("persona_dados")) or {}
                personas[pid] = {
                    "persona_id": pid,
                    "nome": rr.get("persona_nome") or "Persona desconhecida",
                    "info": self._persona_info_from_dados(rr.get("persona_dados")),
                    "atributos_comportamentais": atributos_comportamentais_frontend(dados_persona),
                    "atributos_demograficos": atributos_demograficos_frontend(dados_persona),
                    "atributos_firmograficos": atributos_firmograficos_frontend(dados_persona),
                    "respostas": [],
                }
            personas[pid]["respostas"].append(
                {"bloco": rr["bloco"], "pergunta": rr["pergunta"], "resposta": rr["resposta"]}
            )
        return personas

    @staticmethod
    def _personas_unicas(respostas_rows: list) -> dict[str, dict]:
        """`persona_id` → dados decodificados, primeira ocorrência de cada.

        A mesma persona aparece em várias linhas (uma por resposta); o dado dela é
        idêntico em todas. JSON inválido vira dict vazio — degrade silencioso, para
        que uma persona corrompida não derrube o painel inteiro.
        """
        seen: dict[str, dict] = {}
        for row in respostas_rows:
            pid = row.get("persona_id")
            if not pid or pid in seen:
                continue
            try:
                raw = row.get("persona_dados")
                seen[pid] = json.loads(raw) if raw else {}
            except Exception:
                seen[pid] = {}
        return seen

    # Chips demográficos: o front calcula as distribuições a partir de
    # `personas[].info`, então aqui eles são apenas MARCADORES (value="") indicando
    # que a dimensão existe na amostra.
    #
    # ⚠️ O terceiro elemento é o TESTE DE PRESENÇA, e ele NÃO é o mesmo para os três.
    # `idade` aceita qualquer valor não-nulo — inclusive 0 — enquanto `genero` e
    # `escolaridade` exigem valor truthy, descartando string vazia. Assimetria do
    # código original; unificar os três num só predicado mudaria quais chips
    # aparecem em persona com idade 0 ou gênero "".
    _DIMENSOES_DEMOGRAFICAS = (
        ("sexo", "Gênero", lambda info: bool(info.get("genero"))),
        ("idade", "Faixa etária", lambda info: info.get("idade") is not None),
        ("escolaridade", "Escolaridade", lambda info: bool(info.get("escolaridade"))),
    )

    def _chips_demograficos(self, seen: dict[str, dict]) -> list[dict]:
        """Um marcador por dimensão demográfica presente em ALGUMA persona."""
        presentes: set[str] = set()
        for dados in seen.values():
            info = self._persona_info_from_dados(json.dumps(dados)) if dados else {}
            for chip_id, _, tem_valor in self._DIMENSOES_DEMOGRAFICAS:
                if tem_valor(info):
                    presentes.add(chip_id)

        return [
            {
                "id": chip_id,
                "label": rotulo,
                "value": "",
                "type": "freetext",
                "category": "demographic",
                "source": "schema",
            }
            for chip_id, rotulo, _ in self._DIMENSOES_DEMOGRAFICAS
            if chip_id in presentes
        ]

    # Categoria do briefing → categoria do contrato do front.
    _MAPA_CATEGORIAS = {"comportamentais": "behavioral", "contextuais": "contextual"}

    @staticmethod
    def _atributos_mapeaveis(cat: dict):
        """Emite `(id, categoria_do_contrato, rótulo)` dos atributos de uma categoria.

        Não emite nada para categoria fora de `_MAPA_CATEGORIAS` (ex.: demográficos,
        que viram chips por outro caminho) nem para atributo sem id.
        """
        mapeada = EntrevistaService._MAPA_CATEGORIAS.get(cat.get("id", ""))
        if not mapeada:
            return
        for attr in cat.get("atributos", []):
            aid = attr.get("id")
            if aid:
                yield aid, mapeada, attr.get("nome", aid)

    @staticmethod
    def _definicoes_de_atributos(seen: dict[str, dict]) -> tuple[dict[str, str], dict[str, str]]:
        """(id → categoria, id → rótulo) a partir do briefing.

        Lê a definição da PRIMEIRA persona que tiver uma: as definições são as mesmas
        para todo o grupo, e percorrer as demais só repetiria trabalho.
        """
        for dados in seen.values():
            perfil = dados.get("perfil_basico", {}) if dados else {}
            categorias = (perfil.get("atributos_definidos") or {}).get("categorias", [])
            if not categorias:
                continue

            categorias_por_id: dict[str, str] = {}
            rotulos: dict[str, str] = {}
            for cat in categorias:
                for aid, mapeada, rotulo in EntrevistaService._atributos_mapeaveis(cat):
                    categorias_por_id[aid] = mapeada
                    rotulos[aid] = rotulo
            return categorias_por_id, rotulos
        return {}, {}

    @staticmethod
    def _distribuicao_de_tags(
        seen: dict[str, dict], attr_category: dict[str, str]
    ) -> dict[str, dict[str, int]]:
        """id do atributo → {tag: quantas personas a têm}.

        Atributo sem definição de categoria é ignorado — sem ela não há como
        classificar o chip no contrato do front.
        """
        distribuicao: dict[str, dict[str, int]] = {}
        for dados in seen.values():
            perfil = dados.get("perfil_basico", {}) if dados else {}
            for attr in perfil.get("atributos_comportamentais", []):
                aid = attr.get("id")
                valor = attr.get("valor")
                if aid and valor and aid in attr_category:
                    distribuicao.setdefault(aid, {})
                    distribuicao[aid][valor] = distribuicao[aid].get(valor, 0) + 1
        return distribuicao

    @staticmethod
    def _chip_de_distribuicao(
        attr_id: str,
        dist: dict[str, int],
        total: int,
        attr_category: dict[str, str],
        attr_label: dict[str, str],
    ) -> dict:
        """Chip "Tag1 (60%), Tag2 (40%)", da tag mais frequente para a menos.

        Os percentuais são arredondados um a um, então podem não somar 100 — é o
        comportamento original e o que o front espera.
        """
        partes = [
            f"{tag} ({round(count / total * 100)}%)"
            for tag, count in sorted(dist.items(), key=lambda x: -x[1])
        ]
        return {
            "id": attr_id,
            "label": attr_label.get(attr_id, attr_id),
            "value": ", ".join(partes),
            "type": "list",
            "category": attr_category[attr_id],
            "source": "ai",
        }

    # ── Fluxo v1 (roteiro em texto livre → processa inline) ──────────────────
    async def iniciar_entrevista(
        self,
        texto: str,
        nome: str,
        persona_ids,
        user_id: str,
        tenant_id: Optional[str] = None,
        *,
        llm: LLMClient,
        entrevista_id: Optional[str] = None,
        objetivo: str = "",
    ) -> dict:
        """Fluxo v1 (texto livre): parseia o roteiro, cria a entrevista e processa
        as personas. `objetivo` (opcional) é gravado e vai à entrevista como no v2
        (PC-06). Ao contrário do original (thread daemon + retorno imediato),
        o processamento roda INLINE (aguardado) — assim a persistência é
        determinística e verificável pelos testes/chamadores (não há daemon
        thread no modelo async). Extração de PDF/JSON e escrita do upload são
        responsabilidade do adapter HTTP (`texto` chega já extraído).
        """
        if not texto or not texto.strip():
            raise PayloadVazio("Não foi possível extrair conteúdo do arquivo.")

        perguntas = roteiro.parse_roteiro(texto)
        if not perguntas:
            raise RoteiroVazio(
                "Nenhuma pergunta encontrada no roteiro. Use linhas com '?' ou "
                "numere as perguntas (1. 2. 3.)."
            )

        if isinstance(persona_ids, str):
            selected_ids = [pid.strip() for pid in persona_ids.split(",") if pid.strip()] or None
        else:
            selected_ids = [pid.strip() for pid in (persona_ids or []) if pid and pid.strip()] or None

        entrevista_id = entrevista_id or str(uuid.uuid4())
        now = datetime.now().isoformat()
        async with self._uow as u:
            await u.entrevistas.criar(Entrevista(
                id=entrevista_id, nome=nome, arquivo_path=None, status="pendente",
                criado_em=now, roteiro=perguntas, user_id=user_id, tenant_id=tenant_id,
                objetivo=(objetivo or "").strip() or None,
            ))
            await u.commit()

        await self._processar_personas(
            entrevista_id, perguntas, selected_ids, user_id, tenant_id, llm,
            contexto=ContextoDaPesquisa.de(objetivo),
        )

        return {
            "entrevista_id": entrevista_id,
            "perguntas_encontradas": len(perguntas),
            "blocos": list({p["bloco"] for p in perguntas}),
        }

    async def _processar_personas(
        self,
        entrevista_id: str,
        perguntas: list[dict],
        selected_ids: Optional[list[str]],
        user_id: str,
        tenant_id: Optional[str],
        llm: LLMClient,
        *,
        contexto: Optional[ContextoDaPesquisa] = None,
    ) -> int:
        """Processa todas as personas em paralelo (limitado por max_workers),
        aguardando a conclusão. Base não-streaming do fluxo v1. Retorna ok_count."""
        async with self._uow as u:
            personas = await _personas_da_entrevista(u, entrevista_id, tenant_id, selected_ids)
        total = len(personas)

        async with self._uow as u:
            await u.entrevistas.atualizar_status(entrevista_id, total_personas=total, status=STATUS_PROCESSANDO)
            await u.commit()

        if not personas:
            async with self._uow as u:
                await u.entrevistas.atualizar_status(entrevista_id, status=STATUS_CONCLUIDO, processadas=0)
                await u.commit()
            return 0

        is_reasoning = llm.is_reasoning()
        camada = make_camada(llm)
        sem = asyncio.Semaphore(min(self._max_workers, total))

        async def _run(posicao: int, persona: Persona) -> dict:
            async with sem:
                return await self._processar_uma_persona(
                    persona, entrevista_id, perguntas, is_reasoning, llm, camada,
                    contexto=contexto, posicao=posicao, total=total,
                )

        results = await asyncio.gather(
            *[_run(i, p) for i, p in enumerate(personas, start=1)]
        )
        ok_count = sum(1 for r in results if r.get("ok"))

        async with self._uow as u:
            await u.entrevistas.atualizar_status(
                entrevista_id, status=_status_final(ok_count, total), processadas=ok_count
            )
            await u.commit()
        return ok_count

    # ── Fluxo v2 (roteiro estruturado → SSE de progresso) ────────────────────
    async def _iniciar_entrevista_v2_events(
        self,
        perguntas: list[dict],
        nome: str,
        persona_ids: Optional[list[str]],
        user_id: str,
        tenant_id: Optional[str] = None,
        *,
        llm: LLMClient,
        objetivo: str = "",
        entrevista_id: Optional[str] = None,
        foco: Optional[str] = None,
        introducao: Optional[str] = None,
        guia: Optional[dict] = None,
    ) -> AsyncGenerator[dict, None]:
        """Eventos do fluxo v2. Contrato com o front (inalterado nos campos antigos):

        - `progress` por persona: `ok` é True só quando TODOS os blocos voltaram;
          `blocos_com_erro` (novo, lista de títulos) diz quais ficaram sem resposta;
        - `done`: `processadas` conta as personas sem erro; `com_erro` (novo) as demais;
        - a entrevista termina `concluido` ou, com alguma persona em erro,
          `concluido_com_erros` — o status de cada persona traz o detalhe.
        """
        selected_ids = [pid.strip() for pid in (persona_ids or []) if pid and pid.strip()] or None

        entrevista_id = entrevista_id or str(uuid.uuid4())
        now = datetime.now().isoformat()
        enviado = ContextoDaPesquisa.de(objetivo, foco, introducao, guia)
        async with self._uow as u:
            # Promove o rascunho aberto no setup, quando o id foi adotado dele. O que o
            # body não trouxe (foco, introdução, guia) fica como o rascunho gravou na
            # geração do roteiro, e é desse resultado que a entrevista lê o contexto.
            gravada = await u.entrevistas.promover_ou_criar(Entrevista(
                id=entrevista_id, nome=nome, arquivo_path=None, status="pendente",
                criado_em=now, roteiro=perguntas, objetivo=objetivo or None,
                user_id=user_id, tenant_id=tenant_id,
                questionario=blocos_do_roteiro(perguntas),
                foco=enviado.foco or None,
                introducao=enviado.introducao or None,
                guia=enviado.guia,
            ))
            await u.commit()
            contexto = ContextoDaPesquisa.da_entrevista(gravada) if gravada else enviado
            personas = await _personas_da_entrevista(u, entrevista_id, tenant_id, selected_ids)

        total = len(personas)
        blocos = list(dict.fromkeys(p["bloco"] for p in perguntas))  # ordem preservada

        yield {
            "type": "iniciada",
            "entrevista_id": entrevista_id,
            "perguntas_encontradas": len(perguntas),
            "blocos": blocos,
            "total_personas": total,
        }

        if not personas:
            async with self._uow as u:
                await u.entrevistas.atualizar_status(
                    entrevista_id, status=STATUS_CONCLUIDO, total_personas=0, processadas=0
                )
                await u.commit()
            yield {"type": "error", "detail": "Nenhuma persona encontrada para a entrevista."}
            return

        async with self._uow as u:
            await u.entrevistas.atualizar_status(entrevista_id, total_personas=total, status=STATUS_PROCESSANDO)
            await u.commit()

        is_reasoning = llm.is_reasoning()
        camada = make_camada(llm)

        # Workers concorrentes (Semaphore) publicando (persona, resultado) numa
        # fila; o consumidor drena em ordem de conclusão e emite `progress`.
        queue: asyncio.Queue = asyncio.Queue()
        sem = asyncio.Semaphore(min(self._max_workers, total))

        async def _run(posicao: int, persona: Persona) -> None:
            async with sem:
                res = await self._processar_uma_persona(
                    persona, entrevista_id, perguntas, is_reasoning, llm, camada,
                    contexto=contexto, posicao=posicao, total=total,
                )
            await queue.put((persona, res))

        # `create_task` copia o contexto corrente (escopo de uso + log de chamadas
        # reabertos por `stream_com_escopo_de_uso` neste `__anext__`).
        tasks = [
            asyncio.create_task(_run(i, p)) for i, p in enumerate(personas, start=1)
        ]

        ok_count = 0
        done_count = 0
        for _ in range(total):
            persona, res = await queue.get()
            ok = bool(res.get("ok"))
            if ok:
                ok_count += 1
            done_count += 1
            yield {
                "type": "progress",
                "persona_id": persona.id,
                "persona_nome": persona.nome,
                "ok": ok,
                "blocos_com_erro": res.get("blocos_com_erro") or [],
                "current": done_count,
                "total": total,
                "pct": round(done_count / total * 100) if total else 0,
            }

        await asyncio.gather(*tasks)

        async with self._uow as u:
            await u.entrevistas.atualizar_status(
                entrevista_id, status=_status_final(ok_count, total), processadas=ok_count
            )
            await u.commit()
        yield {"type": "done", "total": total, "processadas": ok_count, "com_erro": total - ok_count}

    async def iniciar_entrevista_v2_stream(
        self,
        perguntas: list[dict],
        nome: str,
        persona_ids: Optional[list[str]],
        user_id: str,
        tenant_id: Optional[str] = None,
        *,
        llm: LLMClient,
        entrevista_id: Optional[str] = None,
    ) -> AsyncGenerator[str, None]:
        """Generator SSE do fluxo v2: persiste a entrevista e processa as personas
        em paralelo, streamando o progresso (eventos `iniciada` / `progress` /
        `done` / `error`). A validação do `questionario` acontece ANTES (no
        handler HTTP), preservando o 422 real."""
        async for ev in self._iniciar_entrevista_v2_events(
            perguntas, nome, persona_ids, user_id, tenant_id, llm=llm,
            entrevista_id=entrevista_id,
        ):
            yield _sse(ev)

    async def entrevista_existe(self, entrevista_id: str, tenant_id: Optional[str] = None) -> bool:
        """Terceira condição da adoção do `pesquisa_id` (RN-008): a PK está livre?

        Sem isso, um id que por qualquer motivo já é entrevista viraria `500` por
        violação de PK no `INSERT` — e a rota promete nunca falhar por causa do
        id que veio no body. O rascunho do próprio tenant não conta: o início o
        promove.
        """
        async with self._uow as u:
            return await u.entrevistas.existe(entrevista_id, tenant_id)

    # ── Rascunho (setup da pesquisa) ─────────────────────────────────────────
    async def abrir_rascunho(
        self,
        entrevista_id: str,
        tenant_id: str,
        user_id: str,
        grupo_id: Optional[str],
        lote_id: Optional[str] = None,
    ) -> None:
        """A pesquisa nasce como rascunho no setup, com o id que o servidor cunhou.
        O questionário chega depois, na geração ou na edição."""
        async with self._uow as u:
            await u.entrevistas.criar(Entrevista(
                id=entrevista_id, status=STATUS_RASCUNHO,
                criado_em=datetime.now().isoformat(),
                user_id=user_id, tenant_id=tenant_id, grupo_id=grupo_id,
                lote_id=lote_id,
            ))
            await u.commit()

    async def salvar_questionario_rascunho(
        self,
        entrevista_id: str,
        tenant_id: str,
        questionario: list[dict],
        *,
        roteiro_gerado: Optional[dict] = None,
    ) -> bool:
        """Sobrescreve o questionário do rascunho; não há histórico.

        `roteiro_gerado` (`{foco, introducao, guia}`) vem da geração do roteiro e é
        gravado junto; a edição manual não o passa e não mexe nele.
        """
        async with self._uow as u:
            if roteiro_gerado is None:
                salvo = await u.entrevistas.salvar_questionario_rascunho(
                    entrevista_id, tenant_id, questionario
                )
            else:
                salvo = await u.entrevistas.salvar_questionario_rascunho(
                    entrevista_id, tenant_id, questionario, roteiro_gerado=roteiro_gerado
                )
            await u.commit()
        return salvo

    async def descartar_rascunho(self, entrevista_id: str, tenant_id: str) -> bool:
        async with self._uow as u:
            descartado = await u.entrevistas.descartar_rascunho(entrevista_id, tenant_id)
            await u.commit()
        return descartado

    async def listar_questionarios_de_pesquisas(self, tenant_id: str) -> list[dict]:
        """O questionário de cada pesquisa iniciada do tenant, para reaproveitar
        no setup. Pesquisa antiga sem `questionario` usa o `roteiro` convertido;
        a que não render nenhum bloco fica fora."""
        async with self._uow as u:
            entrevistas = await u.entrevistas.listar_com_questionario(tenant_id)
            grupos = await u.entrevistas.grupos_das_entrevistas([e.id for e in entrevistas])
        itens = []
        for e in entrevistas:
            blocos = e.questionario or blocos_do_roteiro(e.roteiro)
            if not blocos:
                continue
            itens.append({
                "id": e.id, "nome": e.nome, "criado_em": e.criado_em,
                "grupo": grupos.get(e.id), "blocos": blocos,
            })
        return itens

    # ── Progresso ────────────────────────────────────────────────────────────
    async def progresso_entrevista(self, entrevista_id: str, user_id: str) -> dict:
        async with self._uow as u:
            out = await u.entrevistas.progresso(entrevista_id, user_id)
        if not out:
            raise EntrevistaNaoEncontrada(MSG_ENTREVISTA_NAO_ENCONTRADA)
        return out

    # ── Resultados (paridade de shape com o original) ────────────────────────
    @staticmethod
    def _ordenar_blocos_por_roteiro(blocos_db: list, roteiro_val) -> list:
        """Ordena os blocos das respostas seguindo a sequência do roteiro salvo
        (`Entrevista.roteiro`, `[{bloco, pergunta}, ...]`), para que a tela
        /research espelhe a mesma ordem definida na tela de formulários. Blocos
        presentes nas respostas mas ausentes do roteiro vão ao fim (defensivo).
        Sem roteiro válido, mantém a ordem recebida do banco.

        Diferença do original: o repo já entrega o roteiro DESSERIALIZADO
        (list/dict), não uma string JSON — então aceitamos ambos.
        """
        if not roteiro_val:
            return blocos_db
        if isinstance(roteiro_val, str):
            try:
                perguntas = json.loads(roteiro_val)
            except (ValueError, TypeError):
                return blocos_db
        else:
            perguntas = roteiro_val
        if not isinstance(perguntas, list):
            return blocos_db
        ordem = list(dict.fromkeys(
            p.get("bloco") for p in perguntas
            if isinstance(p, dict) and p.get("bloco")
        ))
        presentes = set(blocos_db)
        ordenados = [b for b in ordem if b in presentes]
        extras = [b for b in blocos_db if b not in ordem]
        return ordenados + extras

    async def _agregar_resultados(self, entrevista_id: str) -> dict:
        """Agrega as respostas da entrevista por persona + síntese. Base comum de
        `resultados_entrevista` e `resultados_por_persona`. Busca os dados apenas
        pelo id da entrevista — a AUTORIZAÇÃO (posse por tenant/user) é
        responsabilidade do chamador. 404 apenas se a entrevista não existe.

        Perf: as leituras independentes rodam EM PARALELO, cada uma na sua própria
        sessão (`_uow_factory`), pois a `AsyncSession` não é concorrente. As
        contagens (`respostas`/`perguntas`) e os `blocos` são DERIVADOS das linhas
        de respostas, sem queries extras. `get_sinteses`+`get_citacoes` foram
        fundidos numa leitura só (`get_sinteses_e_citacoes`)."""

        async def _fetch_row():
            async with self._uow_factory() as u:
                return await u.entrevistas.obter_por_id(entrevista_id)

        async def _fetch_respostas():
            async with self._uow_factory() as u:
                return await u.entrevistas.respostas_por_persona(entrevista_id)

        async def _fetch_sinteses_citacoes():
            async with self._uow_factory() as u:
                return await u.sinteses.get_sinteses_e_citacoes(entrevista_id)

        async def _fetch_sinteses_perguntas():
            async with self._uow_factory() as u:
                return await u.sinteses.get_sinteses_perguntas(entrevista_id)

        async def _fetch_sintese_geral():
            async with self._uow_factory() as u:
                return await u.sinteses.get_sintese_geral(entrevista_id)

        (
            row,
            respostas_rows,
            (sintese, citacoes_por_bloco),
            sintese_perguntas_rows,
            sintese_geral,
        ) = await asyncio.gather(
            _timed("obter_por_id", _fetch_row()),
            _timed("respostas_por_persona", _fetch_respostas()),
            _timed("sinteses+citacoes", _fetch_sinteses_citacoes()),
            _timed("get_sinteses_perguntas", _fetch_sinteses_perguntas()),
            _timed("get_sintese_geral", _fetch_sintese_geral()),
        )
        if not row:
            raise EntrevistaNaoEncontrada(MSG_ENTREVISTA_NAO_ENCONTRADA)

        # Derivadas das linhas de respostas — poupa 3 round-trips (count_respostas,
        # blocos, count_perguntas_distintas).
        total_respostas = len(respostas_rows)
        perguntas_count = len({r["pergunta"] for r in respostas_rows if r.get("pergunta")})
        blocos_distintos = sorted({r["bloco"] for r in respostas_rows if r.get("bloco")})
        blocos = self._ordenar_blocos_por_roteiro(blocos_distintos, row.roteiro)

        sintese_perguntas = [
            {"bloco": sp.bloco, "pergunta": sp.pergunta, "sintese": sp.sintese}
            for sp in sintese_perguntas_rows
        ]

        personas_dict = {}
        for rr in respostas_rows:
            pid = rr["persona_id"]
            if pid not in personas_dict:
                dados_persona = safe_json_load(rr.get("persona_dados")) or {}
                personas_dict[pid] = {
                    "persona_id": pid,
                    "nome": rr.get("persona_nome") or "Persona desconhecida",
                    "info": self._persona_info_from_dados(rr.get("persona_dados")),
                    "atributos_comportamentais": atributos_comportamentais_frontend(dados_persona),
                    "atributos_demograficos": atributos_demograficos_frontend(dados_persona),
                    "atributos_firmograficos": atributos_firmograficos_frontend(dados_persona),
                    "respostas": [],
                }
            personas_dict[pid]["respostas"].append({
                "bloco": rr["bloco"],
                "pergunta": rr["pergunta"],
                "resposta": rr["resposta"],
            })

        return {
            "row": row,
            "stats": {
                "personas": row.total_personas or 0,
                "blocos": len(blocos),
                "perguntas": perguntas_count,
                "respostas": total_respostas,
            },
            "blocos": blocos,
            "sintese": sintese,
            "sintese_perguntas": sintese_perguntas,
            "citacoes_por_bloco": citacoes_por_bloco,
            "sintese_geral": sintese_geral,
            "personas": list(personas_dict.values()),
            "respostas_rows": respostas_rows,
        }

    async def _agregar_resultados_v2(self, entrevista_id: str) -> dict:
        """Igual a `_agregar_resultados`, mas num ÚNICO round-trip: chama a função
        `personas.f_resultado_entrevista(id)` e reconstrói o MESMO dict de saída.
        Substitui as 5 leituras paralelas por 1 chamada. Autorização é do chamador
        (a função busca só por id; a linha traz `tenant_id`/`deletado_em` p/ o gate).

        Paridade com o caminho v1: `respostas_rows` recebe `persona_dados` (JSON como
        texto) do mapa deduplicado de personas — o `dados` não trafega repetido por
        resposta; a ordenação (persona_nome, criado_em) vem da própria função."""
        data = await _timed(
            "f_resultado_entrevista", self._fetch_resultado_agregado(entrevista_id)
        )
        if data is None:
            raise EntrevistaNaoEncontrada(MSG_ENTREVISTA_NAO_ENCONTRADA)

        ent = data["entrevista"]
        row = Entrevista(
            id=ent["id"],
            nome=ent.get("nome"),
            arquivo_path=ent.get("arquivo_path"),
            status=ent.get("status"),
            criado_em=ent.get("criado_em"),
            total_personas=ent.get("total_personas") or 0,
            processadas=ent.get("processadas") or 0,
            roteiro=safe_json_load(ent.get("roteiro")),
            user_id=ent.get("user_id"),
            tenant_id=ent.get("tenant_id"),
            deletado_em=ent.get("deletado_em"),
        )

        respostas_rows = self._respostas_com_dados_da_persona(data)
        sinteses = data.get("sinteses") or []

        sintese = {s["bloco"]: s["sintese"] for s in sinteses}
        citacoes_por_bloco = {
            s["bloco"]: (
                parsed if isinstance(parsed := safe_json_load(s.get("citacoes")), list) else []
            )
            for s in sinteses
        }
        sintese_perguntas = [
            {"bloco": sp["bloco"], "pergunta": sp["pergunta"], "sintese": sp["sintese"]}
            for sp in (data.get("sinteses_perguntas") or [])
        ]
        sintese_geral = safe_json_load(data.get("sintese_geral"))

        total_respostas = len(respostas_rows)
        perguntas_count = len({r["pergunta"] for r in respostas_rows if r.get("pergunta")})
        blocos_distintos = sorted({r["bloco"] for r in respostas_rows if r.get("bloco")})
        blocos = self._ordenar_blocos_por_roteiro(blocos_distintos, row.roteiro)

        personas_dict = self._agrupar_respostas_por_persona(respostas_rows)

        return {
            "row": row,
            "stats": {
                "personas": row.total_personas or 0,
                "blocos": len(blocos),
                "perguntas": perguntas_count,
                "respostas": total_respostas,
            },
            "blocos": blocos,
            "sintese": sintese,
            "sintese_perguntas": sintese_perguntas,
            "citacoes_por_bloco": citacoes_por_bloco,
            "sintese_geral": sintese_geral,
            "personas": list(personas_dict.values()),
            "respostas_rows": respostas_rows,
        }

    async def _fetch_resultado_agregado(self, entrevista_id: str) -> Optional[dict]:
        async with self._uow_factory() as u:
            return await u.entrevistas.resultado_agregado(entrevista_id)

    async def resultados_entrevista(self, entrevista_id: str, tenant_id: str) -> dict:
        """Resultados agregados consumidos pela tela /research: respostas por persona +
        síntese por bloco/pergunta. Sem respostas cruas paginadas.

        Escopo por TENANT: agrega tudo num round-trip (`_agregar_resultados_v2`) e
        autoriza pelo `tenant_id` da própria linha (404 se não pertence ao tenant),
        replicando o filtro `tenant_id + deletado_em IS NULL` de `obter_por_tenant`."""
        _t_total = time.perf_counter()
        agg = await self._agregar_resultados_v2(entrevista_id)
        if agg["row"].tenant_id != tenant_id:
            raise EntrevistaNaoEncontrada(MSG_ENTREVISTA_NAO_ENCONTRADA)
        _t_amostra = time.perf_counter()
        amostra = self._agregar_amostra(agg["respostas_rows"])
        _perf_log.info(
            "[perf] %-26s %8.1f ms", "amostra (CPU)",
            (time.perf_counter() - _t_amostra) * 1000,
        )
        _perf_log.info(
            "[perf] %-26s %8.1f ms  (respostas=%d)", "TOTAL resultados_entrevista",
            (time.perf_counter() - _t_total) * 1000, len(agg["respostas_rows"]),
        )
        return {
            "nome": agg["row"].nome,
            "stats": agg["stats"],
            "blocos": agg["blocos"],
            "sintese": agg["sintese"],
            "sintese_perguntas": agg["sintese_perguntas"],
            "citacoes_por_bloco": agg["citacoes_por_bloco"],
            "sintese_geral": agg["sintese_geral"],  # pode ser None se ainda não gerada
            "personas": agg["personas"],
            "amostra": amostra,
        }

    async def resultados_por_persona(self, entrevista_id: str, user_id: str) -> dict:
        # Autorização por posse (user): _agregar_resultados busca só por id.
        async with self._uow as u:
            if await u.entrevistas.obter(entrevista_id, user_id) is None:
                raise EntrevistaNaoEncontrada(MSG_ENTREVISTA_NAO_ENCONTRADA)
        agg = await self._agregar_resultados(entrevista_id)
        return {
            "nome": agg["row"].nome,
            "status": agg["row"].status,
            "criado_em": agg["row"].criado_em,
            "stats": agg["stats"],
            "blocos": agg["blocos"],
            "sintese": agg["sintese"],
            "sintese_perguntas": agg["sintese_perguntas"],
            "personas": agg["personas"],
        }

    # ── CRUD ──────────────────────────────────────────────────────────────────
    async def excluir_entrevista(self, entrevista_id: str, tenant_id: str) -> dict:
        async with self._uow as u:
            ok = await u.entrevistas.soft_delete(entrevista_id, tenant_id)
            if not ok:
                raise EntrevistaNaoEncontrada(MSG_ENTREVISTA_NAO_ENCONTRADA)
            await u.commit()
        return {"status": "ok", "message": "Entrevista excluída com sucesso."}

    async def obter_entrevista_para_edicao(self, entrevista_id: str, tenant_id: str) -> dict:
        async with self._uow as u:
            det = await u.entrevistas.obter_por_tenant(entrevista_id, tenant_id)
            if det is None:
                raise EntrevistaNaoEncontrada(MSG_ENTREVISTA_NAO_ENCONTRADA)
            grupos = await u.entrevistas.grupos_da_entrevista(entrevista_id)
        return {
            "id": det.id, "nome": det.nome, "status": det.status,
            "criado_em": det.criado_em, "roteiro": det.roteiro,
            "objetivo": det.objetivo,
            "total_personas": det.total_personas, "processadas": det.processadas,
            "grupo": grupos[0] if grupos else None,
            "tags": det.tags,
        }

    async def atualizar_entrevista(
        self,
        entrevista_id: str,
        tenant_id: str,
        *,
        nome: Optional[str] = None,
        roteiro: Optional[dict] = None,
        tags: Optional[list] = None,
    ) -> dict:
        # `tags=[]` conta como campo enviado: é o pedido de limpar.
        if nome is None and roteiro is None and tags is None:
            raise PayloadVazio("Informe ao menos um campo para atualizar.")
        async with self._uow as u:
            atualizada = await u.entrevistas.atualizar(
                entrevista_id, tenant_id, nome=nome, roteiro=roteiro, tags=tags,
                # A coluna nova acompanha o roteiro editado.
                questionario=(
                    blocos_do_roteiro(roteiro) or None
                    if roteiro is not None else None
                ),
            )
            if atualizada is None:
                raise EntrevistaNaoEncontrada(MSG_ENTREVISTA_NAO_ENCONTRADA)
            grupos = await u.entrevistas.grupos_da_entrevista(entrevista_id)
            await u.commit()
        return {
            "id": atualizada.id, "nome": atualizada.nome, "status": atualizada.status,
            "criado_em": atualizada.criado_em, "roteiro": atualizada.roteiro,
            "total_personas": atualizada.total_personas, "processadas": atualizada.processadas,
            "grupo": grupos[0] if grupos else None,
            "tags": atualizada.tags,
        }

    async def listar_entrevistas(self, tenant_id: str) -> list[dict]:
        async with self._uow as u:
            entrevistas = await u.entrevistas.listar(tenant_id)
            # O card mostra o grupo e o público (B2B/B2C); `None` quando não há.
            grupos = await u.entrevistas.grupos_das_entrevistas([e.id for e in entrevistas])
        return [
            {
                "id": e.id, "nome": e.nome, "status": e.status,
                "criado_em": e.criado_em, "total_personas": e.total_personas,
                "processadas": e.processadas, "tags": e.tags,
                "grupo": grupos.get(e.id),
            }
            for e in entrevistas
        ]

    async def dados_para_pdf(self, entrevista_id: str, user_id: str):
        """Tupla (row, respostas, sinteses, sinteses_perguntas) p/ o adapter PDF."""
        async with self._uow as u:
            if await u.entrevistas.obter(entrevista_id, user_id) is None:
                raise EntrevistaNaoEncontrada(MSG_ENTREVISTA_NAO_ENCONTRADA)
            return await u.entrevistas.dados_para_pdf(entrevista_id, user_id)
