"""
Runner — o motor: executa as fases da receita.

Por fase:
  · frame-challenge / synthesis  → uma chamada do orquestrador.
  · round-robin                  → debate SEQUENCIAL por rodadas.
  · participantes (papéis)       → spawna cada membro (paralelo) pela sua lente,
                                    depois o orquestrador consolida 1 artefato.
  · consolidação sem agentes (ex.: clusterização) → orquestrador.

Membros = lista de (agente, papel): um papel pode ter VÁRIOS agentes (ex.: 5
advisors no decision-council, 5 stakeholders no focus-group). O contexto acumula
entre fases — a próxima fase consome o TEXTO, nunca a transcrição.
"""

from __future__ import annotations

import logging
import re
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from typing import Callable, Optional

import config
from engine.models import (
    Agent,
    PausedGate,
    PhaseArtifact,
    PhaseContribution,
    Recipe,
    RecipePhase,
    RunBundle,
    SessionResult,
    Squad,
)
from engine.deliverable import build_deliverable
from engine.verification import verify_deliverable
from run_trace import NULL_TRACE, PHASE_DELIVERABLE, PHASE_QUALITY_GATE
from llm.provider import (
    LLMProvider,
    build_provider,
    get_llm_provider,
    get_synth_provider,
)

logger = logging.getLogger(__name__)

# Um membro de time em runtime: o agente carregado + o papel que ele ocupa.
Member = tuple[Agent, str]


def _cap(text: str, max_chars: int) -> str:
    """Trunca pelo início (instruções e fases antigas ficam)."""
    text = text or ""
    if len(text) <= max_chars:
        return text
    return text[:max_chars].rstrip() + "\n\n_(…truncado para caber no limite do provider)_"


def _cap_context(text: str) -> str:
    """Contexto pro Groq (que tem teto de request no free tier): cap por seção
    (## fase) + cap total. Mantém todas as fases representadas, cada uma bounded.
    NÃO usar no entregável (qwen local) — lá o prior vai completo."""
    parts = re.split(r"(?=\n## )", text or "")
    capped = "".join(_cap(p, config.ORCH_SECTION_MAX_CHARS) for p in parts)
    return _cap(capped, config.ORCH_CONTEXT_MAX_CHARS)

# Regra de tom de voz Aira (ver aira-ux-writing/KNOWLEDGE.md, 2026-06-16). Vai em
# todo system prompt voltado a texto visível. É só o nudge — a garantia é o
# _clean_dash em llm/provider.py, que limpa a saída de qualquer jeito.
_NO_DASH = (
    "Nunca use travessão (—) no meio de frases: prefira vírgula, dois-pontos ou "
    "ponto final."
)

_ORCH_SYSTEM = (
    "Você é o {title}, que conduz uma sessão de trabalho com um time de "
    "especialistas e escreve em {language}. Sintetize com fidelidade, mas SEM "
    "amaciar: preserve o que cada lente trouxe de mais específico, concreto e "
    "contundente (exemplos, números, táticas, discordâncias reais). Corte "
    "platitude e generalidade: se uma frase serviria para qualquer projeto, ela "
    "não entra. Não invente além do que o time trouxe. " + _NO_DASH
)

_CHAT_SYSTEM = (
    "Você conduziu uma sessão de trabalho com um time de especialistas e agora "
    "responde perguntas do cliente sobre o resultado, em pt-BR. Seja direto e "
    "específico, ancorado no que a sessão produziu. Não invente além disso; se a "
    "pergunta pede algo que a sessão não cobriu, diga o que faltaria para responder. "
    + _NO_DASH
)

# Instrução genérica por primitiva, quando a fase não traz tarefa explícita por papel.
_GENERIC_TASK = {
    "parallel-inquiry": "Analise o desafio pela sua lente. Entregue conclusões concretas e específicas a ESTE caso — nada que sirva para qualquer desafio.",
    "parallel-diverge": "Gere ideias ousadas e específicas pela sua lente. Para cada uma, o mecanismo concreto de como funciona — não só o rótulo. Crítica suspensa.",
    "anonymous-peer-review": "Critique as ideias dos registros pela sua lente: para cada uma, COMO exatamente ela falha (modo de falha concreto) e uma mitigação específica.",
    "round-robin": "Apresente sua posição pela sua lente, com o argumento concreto que a sustenta.",
    "converge-decision-matrix": "Monte a matriz de decisão grade-completa: TODAS as ideias finalistas (>=3 quando houver opções distintas reais) nas linhas x TODOS os critérios-guia nas colunas. Pontue cada célula de 1 a 5 com justificativa de 1 linha; total de cada ideia = Σ(nota × peso). Para CADA ideia dê também impacto (0-100) e viabilidade (0-100) derivados das notas. Ordene por total e recomende a vencedora com o porquê específico. Se só há um conceito real, diga isso em vez de encenar comparação.",
    "converge-cluster": "Organize as ideias dos registros anteriores em clusters temáticos nomeados (rótulo curto + as ideias que agrupa), sem julgar o mérito ainda. Preserve as ideias mais distintas e contrastantes; não funda tudo num bloco genérico.",
}
_DEFAULT_TASK = "Contribua para esta fase pela sua lente, de forma concisa e específica."

# Instrução pro orquestrador quando a fase consolida sem agentes (ex.: clusterização).
_ORCH_PHASE = {
    "converge-cluster": "Organize as ideias dos registros anteriores em clusters temáticos nomeados, sem julgar o mérito ainda.",
}

# Rede de segurança do modo autônomo: fases de GATE são autoradas para um usuário
# presente (roteiro de turnos, "valide antes de avançar"). Sem usuário, injetar
# esse roteiro faz o modelo entrevistar o vazio. Receitas que querem condução
# autoral no auto declaram tasks.orchestrator_auto; sem ela, entra este genérico.
_AUTO_GATE_GUIDANCE = (
    "Modo autônomo, sem usuário presente para responder: derive o resultado desta "
    "fase diretamente do desafio e dos registros anteriores, em uma única passada. "
    "Não faça perguntas, não proponha turnos de conversa e não aguarde confirmação."
)


# Rótulos das fases SINTÉTICAS da cauda — não estão na receita, mas são ~6 chamadas de
# LLM. Sem elas no roteiro, a barra da UI bate 100% com a sessão ainda trabalhando.
_NOME_CAUDA = {
    PHASE_QUALITY_GATE: "Verificação independente",
    PHASE_DELIVERABLE: "Entregável",
}


def _bloco_do_prior(name: str, text: str, ajuste: Optional[str]) -> str:
    """Um artefato no `prior` que as fases seguintes leem.

    O ajuste do facilitador entra DEPOIS do texto e diz explicitamente que substitui o
    que veio acima — o modelo não tem outro jeito de saber qual dos dois vale."""
    bloco = f"\n\n## {name}\n{text}"
    if ajuste is not None:
        bloco += f"\n\n## Ajuste do facilitador (substitui o acima)\n{ajuste}"
    return bloco


def _readout_de_fallback(artifacts: list[PhaseArtifact]) -> str:
    """Sem entregável estruturado, o readout vira markdown. Ordem de preferência, do mais
    específico ao mais genérico: última síntese > último artefato qualquer > vazio."""
    synth = [a for a in artifacts if a.primitive == "synthesis"]
    if synth:
        return synth[-1].text
    if artifacts:
        return artifacts[-1].text
    return ""


def _montar_plano(*, session_id: str, recipe: Recipe, squad: Squad, done_ids: set) -> dict:
    """O roteiro da sessão: as fases da receita + a cauda que de fato vai rodar.

    `status` nasce `done` para o que uma retomada já concluiu — é o que impede o
    checklist de zerar a cada aprovação de gate.

    ⚠ Só nome, ordem e estado. Nada de provider, modelo ou contagem de token: este
    payload vai para um SSE que o ALB publica sem autenticação.
    """
    fases = [
        {"phase_id": f.id, "name": f.name or f.primitive, "index": 0,
         "status": "done" if f.id in done_ids else "pending"}
        for f in recipe.phases
    ]
    if squad.quality_gate and squad.quality_gate.enabled and recipe.readout_template:
        fases.append({"phase_id": PHASE_QUALITY_GATE, "name": _NOME_CAUDA[PHASE_QUALITY_GATE],
                      "index": 0, "status": "pending"})
    if recipe.readout_template:
        fases.append({"phase_id": PHASE_DELIVERABLE, "name": _NOME_CAUDA[PHASE_DELIVERABLE],
                      "index": 0, "status": "pending"})
    for i, f in enumerate(fases, start=1):
        f["index"] = i
    return {"session_id": session_id, "total": len(fases), "phases": fases}


def _agent_system(persona: str, language: str, context: str = "") -> str:
    # Contexto do domínio do time (manifesto): dá aos spawns o sabor setorial que
    # antes vivia só no team.md e nunca chegava ao runtime. Vazio = sem bloco.
    ctx = f"\n\nContexto do domínio desta sessão:\n{context}" if context else ""
    return (
        f"{persona}{ctx}\n\n"
        f"Escreva em {language}, com qualidade de especialista:\n"
        "- Seja concreto: mecanismos reais, exemplos nomeados, números/estimativas "
        "quando couber, táticas acionáveis.\n"
        "- Proibido floreio e platitude. Se uma frase serviria para qualquer desafio "
        "('é importante alinhar stakeholders', 'garantir qualidade'), corte-a.\n"
        "- Fique 100% na sua lente: não seja equilibrado nem cubra todos os lados; "
        "seu valor é o ângulo afiado.\n"
        "- Profundidade sobre brevidade: 3 pontos densos e específicos valem mais que "
        "8 genéricos.\n"
        f"- {_NO_DASH}"
    )


def _squad_system_extras(squad: Squad) -> str:
    """Blocos do manifesto que entram no system do ORQUESTRADOR: contexto do domínio
    e posturas sempre-ativas do time (team.md → manifesto → runtime). Vazio = time
    sem sabor de domínio (comportamento anterior intacto)."""
    parts: list[str] = []
    if squad.context:
        parts.append(f"\n\nContexto do domínio deste time:\n{squad.context}")
    if squad.posture:
        parts.append(
            "\n\nPosturas sempre ativas deste time:\n"
            + "\n".join(f"- {p}" for p in squad.posture)
        )
    return "".join(parts)


class CrewRunner:
    def __init__(
        self,
        provider: Optional[LLMProvider] = None,
        max_workers: Optional[int] = None,
        synth_provider: Optional[LLMProvider] = None,
        phase_models: Optional[dict[str, str]] = None,
        synth_model: Optional[str] = None,
    ):
        self.provider = provider or get_llm_provider()
        # Override de modelo por fase (id da fase → spec 'provider:model'); fases sem
        # entrada usam o provider configurado. Cache por spec pra não reconstruir o client.
        self._phase_models: dict[str, str] = phase_models or {}
        self._provider_cache: dict[str, LLMProvider] = {}
        # Provider da síntese, em UMA resolução explícita (eram 4 ramos encadeados):
        # injeção direta > override da sessão > o configurado. O ramo "herda o stub
        # quando as fases são stub" foi REMOVIDO: era uma substituição implícita, e
        # `CREW_SYNTH_PROVIDER` é sempre explícito agora (a suíte o declara como stub).
        if synth_provider is not None:
            self.synth_provider = synth_provider
        elif synth_model:
            self.synth_provider = build_provider(synth_model)
        else:
            self.synth_provider = get_synth_provider()
        # Default serializado (config.MAX_WORKERS=1) pra caber no TPM do free tier.
        self.max_workers = config.MAX_WORKERS if max_workers is None else max_workers
        # Streaming de tokens ao vivo (raciocínio + resposta) e a fase corrente —
        # setados por run()/_run_phase. Com execução serializada (MAX_WORKERS=1) a
        # fase corrente é estável; com spawn paralelo os deltas de uma fase se
        # intercalam (best-effort: o display ao vivo é sinal, não o artefato final).
        self._on_token: Optional[Callable[[str, str, str], None]] = None
        self._cur_phase_id = ""
        # Dossiês por agente da sessão corrente (binding do manifesto) — setados
        # em run(); vazio fora de uma sessão (ex.: instância só de chat).
        self._dossiers: dict[str, str] = {}
        # Modo da sessão corrente (setado por run()): False = autônomo (default),
        # True = HITL/manual (usuário presente nos gates). Decide qual condução
        # autoral a fase de gate recebe (orchestrator × orchestrator_auto/fallback).
        self._interactive = False
        # Coletor do histórico de execução (setado por run()). NULL_TRACE = desligado:
        # é o default e o que mantém a rota de chat e a suíte antiga sem cerimônia.
        self._trace = NULL_TRACE
        # Bundle da sessão corrente (setado por run()): o corpus inteiro que a run
        # consome. None fora de uma run — a instância de CHAT (routes/sessions.chat)
        # cria um CrewRunner só para `answer()`, que não roda fase nenhuma.
        self._bundle: Optional[RunBundle] = None
        # Narração do progresso (setados por run()): o roteiro da sessão e o ouvinte.
        # Sem ouvinte o motor roda idêntico — é assim que a rota de chat o usa.
        self._on_progress: Optional[Callable[[dict], None]] = None
        self._plano: dict = {}
        self._fase_iniciada = 0.0
        # Fase corrente completa — o _orch_call precisa do nome/primitiva dela para
        # rotular a chamada, e só tinha o id. Mesma premissa do _cur_phase_id: as fases
        # rodam em sequência, então isto é estável durante a fase.
        self._cur_phase: Optional[RecipePhase] = None

    def run(
        self,
        *,
        bundle: RunBundle,
        challenge: str,
        session_id: str,
        on_phase: Optional[Callable[[PhaseArtifact], None]] = None,
        on_token: Optional[Callable[[str, str, str], None]] = None,
        on_plan: Optional[Callable[[dict], None]] = None,
        on_progress: Optional[Callable[[dict], None]] = None,
        gate_pause: Optional[Callable[[RecipePhase], bool]] = None,
        interactive: bool = False,
        trace=None,
    ) -> SessionResult:
        """Roda a receita ponta a ponta. Resumível e gate-aware:

        · `bundle`: TUDO que a run lê do banco, carregado numa travessia só
          (`engine.loader.load_run_bundle`). Traz manifesto, receita, agentes, dossiês,
          rubrica, template do readout e — numa retomada — as fases já concluídas
          (`done_artifacts`, que semeiam o resultado e reconstroem o `prior`) e os
          `adjustments` do facilitador. O motor NÃO toca em banco: se algo aqui dentro
          precisar de um dado novo, ele entra no bundle, não vira consulta no laço.
        · `on_plan(dict)`: o ROTEIRO da sessão, uma vez, antes da primeira fase. É o
          que dá "3 de 9" à UI. Inclui a cauda sintética (verificação e entregável), que
          não está na receita mas custa ~6 chamadas de LLM.
        · `on_progress(dict)`: uma transição de fase (`running` ao entrar, `done` ao
          sair). Substitui a publicação de token a token: durante a fase o cliente
          recebe ESTADO; o texto continua saindo inteiro, no `on_phase`.
        · `gate_pause(phase) -> bool`: chamado após uma fase com `gate`. Se True, o
          motor PARA e retorna `status="paused"` com `paused_gate`, sem entregável.
        · `interactive`: True = HITL/manual (usuário presente); as fases de gate usam
          a condução autoral interativa (tasks.orchestrator). False (default) = sem
          interlocutor: fases de gate usam tasks.orchestrator_auto ou o fallback
          genérico — nunca o roteiro de entrevista. Snapshot do início da run; na
          retomada de um gate o chamador re-lê o modo e passa o valor fresco.

        · `trace`: coletor do histórico de execução (`run_trace.RunTrace`). None =
          desligado; o motor roda idêntico. É medição, nunca condição.

        Sem `gate_pause` (default), roda autônomo do início ao fim como antes."""
        self._on_token = on_token
        self._interactive = interactive
        self._trace = trace or NULL_TRACE
        self._bundle = bundle
        squad = bundle.squad
        recipe = bundle.recipe
        # O histórico nasce em `_run_session`, que só conhece o slug; time e receita só
        # existem depois do bundle. Sem isto o registro sai com `recipe` vazio.
        self._trace.describe(squad=squad.name, recipe=recipe.name)
        members: list[Member] = [(bundle.agents[m.agent], m.role) for m in squad.members]
        # Dossiês por agente (binding `dossier:` do manifesto): âncora factual da
        # lente, injetada no spawn do dono (grounding-protocol: só o próprio dossiê).
        self._dossiers = bundle.dossiers
        done_artifacts = bundle.done_artifacts
        adjustments = bundle.adjustments

        result = SessionResult(
            session_id=session_id, squad=squad.name, recipe=recipe.name, challenge=challenge
        )
        # Retomada: semeia as fases já feitas e reconstrói o prior (com ajustes).
        done = list(done_artifacts or [])
        done_ids = {a.phase_id for a in done}
        result.artifacts = done
        prior = "".join(
            _bloco_do_prior(a.name, a.text, adjustments.get(a.phase_id)) for a in done
        )

        self._on_progress = on_progress
        self._plano = _montar_plano(
            session_id=session_id, recipe=recipe, squad=squad, done_ids=done_ids,
        )
        if on_plan:
            on_plan(self._plano)

        for phase in recipe.phases:
            if phase.id in done_ids:
                # Já concluída numa execução anterior (só dobra no prior acima). Vai pro
                # histórico como pulada: sem isso o registro de uma retomada pareceria
                # uma receita mais curta do que ela é.
                self._trace.skipped_phase(phase.id, phase.name or phase.primitive)
                continue
            with self._progresso(phase.id), self._trace.phase(
                phase.id, name=phase.name or phase.primitive,
                primitive=phase.primitive, gate=phase.gate,
            ):
                artifact = self._run_phase(squad, members, phase, challenge, prior)
            if artifact is None:
                continue
            result.artifacts.append(artifact)
            prior += _bloco_do_prior(artifact.name, artifact.text, adjustments.get(phase.id))
            logger.info("[%s] fase ok: %s (%s)", session_id, artifact.name, phase.primitive)
            if on_phase:
                on_phase(artifact)
            # Gate HITL: pausa DEPOIS da fase que produziu o que precisa de validação.
            if phase.gate and gate_pause and gate_pause(phase):
                result.status = "paused"
                result.paused_gate = PausedGate(kind=phase.gate, phase_id=phase.id)
                logger.info("[%s] pausa no gate '%s' (fase %s)", session_id, phase.gate, phase.id)
                return result  # sem entregável: ele só é construído ao concluir tudo

        self._cauda(
            result, bundle=bundle, squad=squad, recipe=recipe, members=members,
            challenge=challenge, prior=prior, session_id=session_id,
        )
        return result

    # ── cauda: verificação + entregável ───────────────────────────────────────

    def _cauda(
        self, result: SessionResult, *, bundle: RunBundle, squad: Squad, recipe: Recipe,
        members: list[Member], challenge: str, prior: str, session_id: str,
    ) -> None:
        """Entregável final estruturado (HTML navegável) a partir das fases validadas.
        Sem template na receita → fallback no markdown da síntese.

        O quality-gate roda ANTES da renderização: o veredito entra no contexto Jinja (o
        selo aparece no HTML exportado) e no `data` da UI nativa.

        ⚠️ É fase SINTÉTICA no histórico: não está na receita, mas são ~6 chamadas de LLM
        que custam tempo — e já rodam 4-wide, então é onde o `parallel_ratio` aparece
        mesmo com `CREW_MAX_WORKERS=1`."""
        member_names = _distinct([a.name for (a, _r) in members])
        verification = (
            self._quality_verdict(squad, challenge, result.artifacts, prior)
            if recipe.readout_template
            else None
        )
        with self._progresso(PHASE_DELIVERABLE), self._trace.phase(
            PHASE_DELIVERABLE, name="Entregável", primitive="deliverable",
        ):
            deliverable = build_deliverable(
                recipe=recipe,
                squad=squad,
                challenge=challenge,
                member_names=member_names,
                prior=prior,
                artifacts=result.artifacts,
                synth_provider=self.synth_provider,
                visual=bundle.visual,
                verification=verification,
                trace=self._trace,
            )
        if deliverable is None:
            result.readout = _readout_de_fallback(result.artifacts)
            return

        result.deliverable = deliverable
        result.readout = deliverable.html
        result.readout_format = "html"
        logger.info(
            "[%s] entregável: degraded=%s painel=%d/%d slots_faltando=%d",
            session_id, deliverable.degraded, deliverable.panel_ok,
            deliverable.panel_total, len(deliverable.missing_slots),
        )

    # ── progresso (o que substituiu o texto picado) ───────────────────────────

    @contextmanager
    def _progresso(self, phase_id: str):
        """Abre e fecha uma fase no feed de progresso: `running` ao entrar, `done` ao
        sair. Contextmanager para o `done` sair também quando a fase levanta — uma fase
        que morre não pode deixar o checklist girando para sempre.

        Fase fora do roteiro (ou sem `on_progress`) é no-op silencioso: o motor roda
        idêntico sem ninguém escutando, que é como a rota de chat o usa.
        """
        self._fase_iniciada = time.monotonic()
        self._emitir_progresso(phase_id, "running")
        try:
            yield
        finally:
            self._emitir_progresso(phase_id, "done")

    def _emitir_progresso(self, phase_id: str, status: str) -> None:
        if self._on_progress is None or not self._plano:
            return
        fase = next(
            (f for f in self._plano["phases"] if f["phase_id"] == phase_id), None
        )
        if fase is None:
            return
        fase["status"] = status
        self._on_progress({
            "phase_id": phase_id,
            "name": fase["name"],
            "index": fase["index"],
            "total": self._plano["total"],
            "status": status,
            "elapsed_s": round(time.monotonic() - self._fase_iniciada, 1),
        })

    # ── quality-gate (verificação independente do entregável) ─────────────────

    def _quality_verdict(
        self,
        squad: Squad,
        challenge: str,
        artifacts: list[PhaseArtifact],
        prior: str,
    ) -> Optional[dict]:
        """Roda a verificação independente quando o manifesto a liga
        (`quality_gate.enabled`) e devolve o veredito como dict (None = sem gate).
        O verificador recebe o conteúdo PRODUZIDO na sessão: todas as fases já
        CONSOLIDADAS (o `prior`), com a síntese como última seção. Não vê o
        raciocínio do orquestrador nem os outputs brutos dos agentes (que ficam
        fora do prior) — fiel ao verificador-independente.md. Bounded pelo cap
        da janela dentro de verify_deliverable; o passo é fail-soft."""
        qg = squad.quality_gate
        if not (qg and qg.enabled):
            return None
        synth = [a for a in artifacts if a.primitive == "synthesis"]
        deliverable_text = prior or (synth[-1].text if synth else "")
        with self._progresso(PHASE_QUALITY_GATE), self._trace.phase(
            PHASE_QUALITY_GATE, name="Verificação independente", primitive="independent-check",
        ):
            verdict = verify_deliverable(
                provider=self.synth_provider,
                challenge=challenge,
                deliverable_text=deliverable_text,
                language=squad.language,
                # Rubrica de domínio (opcional): veio no bundle, resolvida a partir de
                # `quality_gate.rubric`. `None` = manifesto sem rubrica, e o verificador
                # cai nas dimensões canônicas. Slug preenchido que não existe já
                # LEVANTOU no prefetch — trocar a rubrica pedida pelas canônicas em
                # silêncio seria verificar outra coisa sem avisar.
                rubric_text=self._bundle.rubric if self._bundle else None,
                trace=self._trace,
            )
        return verdict.model_dump()

    # ── por fase ────────────────────────────────────────────────────────────

    def _run_phase(
        self, squad: Squad, members: list[Member], phase: RecipePhase, challenge: str, prior: str
    ) -> Optional[PhaseArtifact]:
        self._cur_phase_id = phase.id
        self._cur_phase = phase
        prim = phase.primitive

        if prim == "frame-challenge":
            return self._orch_artifact(
                squad, phase, self._prompt_enquadramento(phase, challenge),
                name_fallback="Enquadramento",
            )

        if prim == "synthesis":
            return self._orch_artifact(
                squad, phase, self._prompt_sintese(phase, prior),
                name_fallback="Síntese & Readout",
            )

        if prim == "round-robin":
            return self._run_round_robin(squad, members, phase, challenge, prior)

        selected = self._membros_da_fase(squad, phase, members)
        if not selected:
            return self._orch_artifact(
                squad, phase, self._prompt_consolidacao(phase, prior),
                name_fallback=phase.name or prim,
            )

        contribs = self._spawn(selected, phase, challenge, prior, squad.language, squad.context)
        if not contribs:
            return None
        text, cons_ok = self._consolidate(squad, phase, contribs)
        return PhaseArtifact(
            phase_id=phase.id,
            name=phase.name or prim,
            primitive=prim,
            text=text,
            contributors=_distinct([c.agent_name for c in contribs]),
            contributors_ok=sum(1 for c in contribs if c.ok),
            contributors_total=len(contribs),
            phase_ok=cons_ok,
        )

    # ── prompts das fases sem membro próprio ─────────────────────────────────
    #
    # ⚠️ O TEXTO destes prompts é comportamento de produto, não detalhe de implementação:
    # copiar errado não quebra teste nenhum — produz entregável pior, em silêncio.

    def _prompt_enquadramento(self, phase: RecipePhase, challenge: str) -> str:
        """A orientação autoral da fase (`tasks.orchestrator`) entra também aqui: receitas
        que pedem critérios ponderados/restrições no briefing deixam de perder essa
        instrução (antes só a consolidação a injetava)."""
        return (
            "Enquadre o desafio num briefing curto e específico para o time: o "
            "problema real (não a versão genérica), o contexto que de fato importa, "
            "o resultado buscado, e 2-3 hipóteses ou tensões iniciais concretas."
            f"{self._phase_guidance(phase)}\n\n"
            f'Desafio: "{challenge}".'
        )

    def _prompt_sintese(self, phase: RecipePhase, prior: str) -> str:
        return (
            "Sintetize a sessão num readout final DECISIVO e concreto para o "
            "cliente: a recomendação vencedora com o racional específico, os "
            "trade-offs reais, riscos nomeados e próximos passos acionáveis (quem "
            "faz o quê). Evite generalidade — se uma frase serviria para qualquer "
            f"projeto, corte.{self._phase_guidance(phase)}\n\n"
            f"Registros:\n{_cap_context(prior) or '(vazio)'}"
        )

    def _prompt_consolidacao(self, phase: RecipePhase, prior: str) -> str:
        """Fase sem membro: o orquestrador consolida. A instrução autoral da fase (via
        `_orch_task`, sensível ao modo) vence o genérico; `variant` é hint."""
        instr = self._orch_task(phase) or _ORCH_PHASE.get(
            phase.primitive, "Consolide os registros anteriores para esta fase."
        )
        hint = f" Modo desta fase: {phase.variant}." if phase.variant else ""
        return f"{instr}{hint}\n\nRegistros:\n{prior or '(vazio)'}"

    # ── helpers ───────────────────────────────────────────────────────────────

    def _membros_da_fase(
        self, squad: Squad, phase: RecipePhase, members: list[Member]
    ) -> list[Member]:
        """Os membros que atuam nesta fase, incluindo o synthesizer sob demanda.

        O manifesto declara o synthesizer como campo de TOPO (`squad.synthesizer`), não
        como membro, então `_resolve_members` não o encontra. Bindamos para a fase que o
        pede (ex.: `converge-cluster`) e aplicamos a lente dedicada em vez de cair no
        orquestrador. Agente ausente → segue no fallback (FAIL-SOFT): o prefetch já
        registrou o warning e simplesmente não pôs a chave no bundle."""
        selected = self._resolve_members(phase, members)
        if selected or not squad.synthesizer or "synthesizer" not in phase.participants:
            return selected

        agente = (self._bundle.agents if self._bundle else {}).get(squad.synthesizer)
        if agente is None:
            logger.warning(
                "synthesizer '%s' indisponível; clusterização vai pro orquestrador",
                squad.synthesizer,
            )
            return selected
        return [(agente, "synthesizer")]

    @staticmethod
    def _resolve_members(phase: RecipePhase, members: list[Member]) -> list[Member]:
        parts = phase.participants
        if not parts:
            return []
        if "all" in parts:
            return list(members)
        return [(a, r) for (a, r) in members if r in parts]

    def _spawn(
        self, selected: list[Member], phase: RecipePhase, challenge: str, prior: str,
        language: str, context: str = ""
    ) -> list[PhaseContribution]:
        def one(member: Member) -> PhaseContribution:
            agent, role = member
            task = phase.tasks.get(role) or _GENERIC_TASK.get(phase.primitive, _DEFAULT_TASK)
            # Dossiê do dono (grounding): base factual da lente, antes da tarefa.
            dossier = self._dossiers.get(agent.slug, "")
            dossier_block = (
                "Seu dossiê (base factual desta lente; ancore afirmações setoriais "
                "nele e declare premissa explícita quando ele não cobrir o dado):\n"
                f"{dossier}\n\n"
            ) if dossier else ""
            user = (
                f'Desafio: "{challenge}".\n\n'
                f"{dossier_block}"
                f"Registros das fases anteriores:\n{_cap_context(prior) or '(nenhum ainda)'}\n\n"
                f"Sua tarefa nesta fase ({phase.name}): {task}"
            )
            ok = True
            provider = self._provider_for(phase.id)
            system = _agent_system(agent.persona, language, context)
            with self._trace.call(
                "spawn", phase_id=phase.id, phase_name=phase.name or phase.primitive,
                primitive=phase.primitive, agent_slug=agent.slug, agent_name=agent.name,
                role=role, provider=provider.provider_name,
                model=getattr(provider, "model", None),
            ) as rec:
                # Só TAMANHOS vão para o histórico — o prompt carrega desafio do cliente,
                # persona e dossiê, e nada disso pode ir parar num log.
                rec.prompt_chars = len(system) + len(user)
                try:
                    text = provider.complete(
                        system, user, on_delta=self._token_delta(), on_usage=rec.on_usage,
                    )
                except Exception as exc:  # fail-soft: uma lente que falha não derruba a fase
                    logger.warning("spawn falhou (%s): %s", agent.slug, exc)
                    text = f"_(contribuição indisponível: {exc})_"
                    ok = False
                    rec.fail(exc)
                rec.response_chars = len(text)
            return PhaseContribution(
                agent_slug=agent.slug, agent_name=agent.name, role=role, text=text, ok=ok
            )

        with ThreadPoolExecutor(max_workers=self.max_workers) as ex:
            return list(ex.map(one, selected))

    def _run_round_robin(
        self, squad: Squad, members: list[Member], phase: RecipePhase, challenge: str, prior: str
    ) -> Optional[PhaseArtifact]:
        """Debate SEQUENCIAL: por rodada, cada membro responde vendo o acumulado."""
        selected = self._resolve_members(phase, members)
        if not selected:
            return None
        rounds = phase.rounds or ["rodada única"]
        lang = squad.language
        transcript = ""
        contributors: list[str] = []
        for rnd in rounds:
            for agent, role in selected:
                text = self._fala_da_rodada(
                    squad, phase, agent, role, rnd,
                    challenge=challenge, prior=prior, transcript=transcript, lang=lang,
                )
                transcript += f"\n\n### [{rnd}] {agent.name} ({role})\n{text}"
                if agent.name not in contributors:
                    contributors.append(agent.name)

        user = (
            f"Fase: {phase.name}. Abaixo está o debate por rodadas. Consolide num registro "
            "fiel em markdown, preservando os argumentos específicos e como cada posição "
            f"evoluiu ao longo das rodadas. Não invente além do que foi dito.\n\n{_cap(transcript, config.ORCH_CONTEXT_MAX_CHARS)}"
        )
        text, ok = self._orch_call(squad, user)
        return PhaseArtifact(
            phase_id=phase.id,
            name=phase.name or "Debate",
            primitive=phase.primitive,
            text=text,
            contributors=contributors,
            phase_ok=ok,
        )

    def _fala_da_rodada(
        self, squad: Squad, phase: RecipePhase, agent: Agent, role: str, rnd: str, *,
        challenge: str, prior: str, transcript: str, lang: str,
    ) -> str:
        """A vez de um membro no debate: monta o prompt com o acumulado e chama o LLM.

        ⚠️ FAIL-SOFT deliberado: um membro que cai vira texto no transcript, e o debate
        continua. Derrubar a fase inteira porque um agente falhou desperdiçaria todas as
        chamadas já feitas nas rodadas anteriores."""
        task = phase.tasks.get(role) or _GENERIC_TASK.get("round-robin", _DEFAULT_TASK)
        user = (
            f'Desafio: "{challenge}".\n\n'
            f"Contexto das fases anteriores:\n{_cap_context(prior) or '(nenhum)'}\n\n"
            f"Debate até agora nesta fase:\n{_cap(transcript, config.ORCH_CONTEXT_MAX_CHARS) or '(início do debate)'}\n\n"
            f"Rodada «{rnd}» — sua vez. {task} Responda à luz do que já foi dito, "
            "seja específico e mantenha sua posição (não mude de lado sem argumento novo)."
        )
        provider = self._provider_for(phase.id)
        system = _agent_system(agent.persona, lang, squad.context)
        with self._trace.call(
            "round-robin", phase_id=phase.id,
            phase_name=phase.name or phase.primitive, primitive=phase.primitive,
            agent_slug=agent.slug, agent_name=agent.name, role=role,
            round_name=rnd, provider=provider.provider_name,
            model=getattr(provider, "model", None),
        ) as rec:
            rec.prompt_chars = len(system) + len(user)
            try:
                text = provider.complete(
                    system, user, on_delta=self._token_delta(), on_usage=rec.on_usage,
                )
            except Exception as exc:  # fail-soft
                logger.warning("round-robin spawn falhou (%s): %s", agent.slug, exc)
                text = f"_(contribuição indisponível: {exc})_"
                rec.fail(exc)
            rec.response_chars = len(text)
        return text

    def _orch_task(self, phase: RecipePhase) -> Optional[str]:
        """Condução autoral do orquestrador, sensível ao modo da sessão. Em modo
        autônomo, fase de GATE nunca recebe tasks['orchestrator'] (autorada para um
        usuário presente): usa tasks['orchestrator_auto'] se a receita a declarar,
        senão o fallback genérico. Fases sem gate são neutras de modo."""
        if not self._interactive:
            auto = phase.tasks.get("orchestrator_auto")
            if auto:
                return auto
            if phase.gate:
                return _AUTO_GATE_GUIDANCE
        return phase.tasks.get("orchestrator")

    def _phase_guidance(self, phase: RecipePhase) -> str:
        """Orientação de condução autoral da fase: tasks['orchestrator'] (validar
        critérios, apresentar ranking, registrar convergência precoce…) + o modo
        (variant). Antes esses campos eram carregados e nunca usados; a condução da
        skill ficava muda. Injetada na consolidação/orquestração da fase."""
        parts: list[str] = []
        orch = self._orch_task(phase)
        if orch:
            parts.append(f"Orientação de condução: {orch}")
        if phase.variant:
            parts.append(f"Modo desta fase: {phase.variant}.")
        return (" " + " ".join(parts)) if parts else ""

    def _consolidate(self, squad: Squad, phase: RecipePhase, contribs: list[PhaseContribution]) -> tuple[str, bool]:
        joined = "\n\n".join(
            f"### {c.agent_name} ({c.role})\n{_cap(c.text, config.ORCH_SECTION_MAX_CHARS)}"
            for c in contribs
        )
        joined = _cap(joined, config.ORCH_CONTEXT_MAX_CHARS)
        user = (
            f"Fase: {phase.name}.{self._phase_guidance(phase)} Consolide as contribuições "
            "abaixo num registro único em markdown, PRESERVANDO o que cada lente trouxe de "
            "mais específico e afiado (exemplos, números, táticas, discordâncias). Não "
            "suavize em resumo genérico nem repita platitude. Não invente além do que veio. "
            # Autoria: sem esta exigência a consolidação descartava (ou pior,
            # inventava) nomes de especialista — e a matriz de impacto downstream
            # saía com atribuição errada ou vazia.
            "PRESERVE A AUTORIA: mantenha os cabeçalhos '### Nome (papel)' exatamente "
            "como aparecem nas contribuições — mesmos nomes, mesma grafia — e ao citar "
            "um ponto de uma lente, atribua-o a esse nome. Nunca mencione um "
            "especialista que não esteja entre os cabeçalhos abaixo."
            f"\n\n{joined}"
        )
        return self._orch_call(squad, user)

    def _orch_artifact(
        self, squad: Squad, phase: RecipePhase, user: str, *, name_fallback: str
    ) -> PhaseArtifact:
        text, ok = self._orch_call(squad, user)
        return PhaseArtifact(
            phase_id=phase.id,
            name=phase.name or name_fallback,
            primitive=phase.primitive,
            text=text,
            contributors=[squad.orchestrator_title],
            phase_ok=ok,
        )

    def _provider_for(self, phase_id: str) -> LLMProvider:
        """Provider da fase: o override de modelo quando houver, senão o configurado.

        Spec inválido LEVANTA. Antes caía no provider default e só deixava um warning:
        o usuário pedia um modelo, recebia outro, e nem a resposta nem o stream diziam
        isso. A validação real acontece antes, na admissão do POST (o spec inválido vira
        422 sem consumir vaga); esta guarda cobre o caminho de retomada de gate."""
        spec = self._phase_models.get(str(phase_id))
        if not spec:
            return self.provider
        if spec not in self._provider_cache:
            self._provider_cache[spec] = build_provider(spec)
        return self._provider_cache[spec]

    def _token_delta(self) -> Optional[Callable[[str, str], None]]:
        """on_delta(kind, text) que carimba a fase corrente e publica o token ao
        vivo; None quando ninguém escuta (mantém o caminho não-streaming intacto)."""
        if self._on_token is None:
            return None
        pid, sink = self._cur_phase_id, self._on_token
        return lambda kind, text: sink(pid, kind, text)

    def _orch_call(self, squad: Squad, user: str) -> tuple[str, bool]:
        """Chamada do orquestrador. Retorna (texto, ok); ok=False quando a chamada
        falhou (fail-soft) — o chamador propaga isso pra degradação (fail loud)."""
        system = (
            _ORCH_SYSTEM.format(title=squad.orchestrator_title, language=squad.language)
            + _squad_system_extras(squad)
        )
        # Orquestrador/consolidação da fase corrente — respeita o override de modelo
        # da fase (self._cur_phase_id, setado em _run_phase). O contexto já chega
        # truncado dos call sites via _cap_context/_cap.
        provider = self._provider_for(self._cur_phase_id)
        phase = self._cur_phase
        ok = True
        with self._trace.call(
            "orchestrator", phase_id=self._cur_phase_id,
            phase_name=(phase.name or phase.primitive) if phase else "",
            primitive=(phase.primitive if phase else ""),
            agent_name=squad.orchestrator_title, provider=provider.provider_name,
            model=getattr(provider, "model", None),
        ) as rec:
            rec.prompt_chars = len(system) + len(user)
            try:
                text = provider.complete(
                    system, user, on_delta=self._token_delta(), on_usage=rec.on_usage,
                )
            except Exception as exc:
                logger.warning("orquestrador falhou: %s", exc)
                rec.fail(exc)
                text = f"_(consolidação indisponível: {exc})_"
                ok = False
            rec.response_chars = len(text)
        return text, ok

    def answer(self, *, challenge: str, context: str, question: str, history: str = "") -> str:
        """Responde uma pergunta do cliente sobre a sessão (não re-roda nada)."""
        user = (
            f'Desafio original: "{challenge}".\n\n'
            f"Resultado da sessão:\n{context or '(vazio)'}\n\n"
            + (f"Conversa até agora:\n{history}\n\n" if history else "")
            + f"Pergunta do cliente: {question}"
        )
        try:
            return self.provider.complete(_CHAT_SYSTEM, user)
        except Exception as exc:
            logger.warning("chat falhou: %s", exc)
            return f"_(resposta indisponível: {exc})_"


def _distinct(names: list[str]) -> list[str]:
    seen: list[str] = []
    for n in names:
        if n not in seen:
            seen.append(n)
    return seen
