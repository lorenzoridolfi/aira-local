"""
Verificação independente do entregável (quality-gate).

Porta o system-agent `verificador-independente` do crew_v1.4 ao motor: depois que o
entregável é construído, um agente de CONTEXTO FRESCO (não viu o processo, só o
entregável) aplica uma rubrica dimensão a dimensão e devolve um veredito estruturado
(`pass | pass-com-ressalvas | fail`). É opt-in por manifesto (`Squad.quality_gate`).

Fail-soft: provider que cai ou JSON que não parseia vira `ok=False` — a UI mostra
"verificação indisponível" em vez de quebrar; o entregável segue válido.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import unicodedata
from collections import Counter

from v2 import config
from v2.engine.deliverable import _cap_prior, _extract_json
from v2.engine.models import Verdict, VerdictClaim, VerdictDimension, VerdictItem
from llm.provider import NO_DASH_RULE, LLMProvider, medindo, raise_if_terminal
from llm.usage import OP_GROUNDING, OP_QUALITY_GATE, UsageIdentity

logger = logging.getLogger(__name__)

# ── Veredito determinístico (P1) ─────────────────────────────────────────────
# O veredito final vem DESTA regra, aplicada às dimensões e itens que o juiz
# devolveu — nunca do campo livre do LLM (que vira só `veredito_llm`, a
# justificativa). Mapa configurável: mude aqui para endurecer/afrouxar a régua.
VERDICT_RULES = {
    # status de dimensão que reprova o entregável. Inclui "não avaliado": a
    # rubrica instrui o juiz a registrar 'falha' quando falta base; um juiz que
    # devolve o rótulo literal não pode sair mais leve do que quem seguiu a
    # instrução — dimensão sem base de avaliação reprova.
    "fail_dimension_statuses": frozenset({"falha", "não avaliado", "nao avaliado"}),
    # severidade de item que reprova
    "fail_item_severities": frozenset({"alta"}),
    # status de dimensão considerado limpo; qualquer outro fora dos dois
    # conjuntos acima (ressalva, rótulos inesperados) rebaixa para
    # pass-com-ressalvas — nunca passa limpo
    "ok_dimension_statuses": frozenset({"ok"}),
}

# Ordem de severidade dos vereditos: decide o desempate do voto majoritário
# (empate → o mais severo) e a semântica "pior vence".
_VERDICT_ORDER = ("fail", "pass-com-ressalvas", "pass")

# Temperatura do juiz: baixa no passe único (variância mínima); com amostragem
# múltipla, um pouco de temperatura para as amostras discordarem de verdade
# (amostras idênticas tornam o voto majoritário inútil).
JUDGE_TEMPERATURE = 0.0
JUDGE_SAMPLE_TEMPERATURE = 0.3


def norm_dimensao(nome: str) -> str:
    """Chave estável para casar o nome de dimensão que o JUIZ devolveu com a linha
    da rubrica que o declarou. Sem acento, minúscula, e corta o rabo depois de `:`
    ou `·`.

    O corte não é zelo: `_build_user` lista as dimensões como `- {nome}: {ajuda}`,
    e o modelo devolve a linha inteira no campo `dimensao`. Medido sobre o banco:
    59 grafias distintas para 22 dimensões declaradas — ~60 ocorrências com o texto
    de ajuda colado e 25 com acento perdido (`Consistencia interna`). Enquanto
    ninguém casava por nome isso era inofensivo; com a severidade declarada valendo
    (`_severidade_das_dimensoes`), o nome virou load-bearing."""
    base = unicodedata.normalize("NFKD", str(nome or ""))
    base = base.encode("ascii", "ignore").decode()
    base = re.split(r"[:·]", base, maxsplit=1)[0]
    return re.sub(r"\s+", " ", base).strip().lower()


# Linha de tabela da rubrica: | dimensão | … | severidade |
#
# Estava INLINE, idêntica, dentro de `_severidade_das_dimensoes` e de
# `_dimensoes_da_rubrica` — duas cópias que teriam de mudar juntas. Subiu para cá com os
# quantificadores limitados (`python:S5852`): `([^|]+?)\s*` e o `.*` do meio são
# repetições ilimitadas seguidas de padrão que pode falhar, e a rubrica é texto de
# receita — entrada externa. Tetos folgados: nome de dimensão até 200, resto da linha
# até 2000.
_LINHA_DE_RUBRICA_RE = re.compile(
    r"\|\s{0,20}([^|]{1,200}?)\s{0,20}\|.{0,2000}\|\s{0,20}(alta|m[ée]dia|baixa)\s{0,20}\|\s{0,20}$",
    re.IGNORECASE,
)


def _severidade_das_dimensoes(rubric_text: str | None) -> dict[str, str]:
    """Lê a coluna "Severidade se violada" da rubrica → {nome normalizado: severidade}.

    A coluna sempre existiu no markdown e NUNCA era consultada: `derive_verdict`
    reprovava por qualquer dimensão em falha, com ou sem gravidade declarada. As 6
    canônicas não aparecem na tabela (são o piso do contrato) e entram como `alta`
    no chamador."""
    out: dict[str, str] = {}
    for linha in (rubric_text or "").splitlines():
        m = _LINHA_DE_RUBRICA_RE.match(linha.strip())
        if m:
            out[norm_dimensao(m.group(1))] = m.group(2).replace("é", "e").lower()
    return out


def derive_verdict(
    dimensoes, itens, rules: dict = VERDICT_RULES, severidades: dict[str, str] | None = None
) -> str:
    """Veredito derivado por regra explícita (função pura):
      · ≥1 item com severidade de falha (alta)       → fail
      · dimensão em falha cuja severidade DECLARADA  → fail
        na rubrica é de falha (alta)
      · qualquer dimensão fora do status ok, ou      → pass-com-ressalvas
        qualquer item restante (media/baixa)
      · tudo ok, sem itens                           → pass

    `severidades` mapeia nome normalizado → severidade declarada. **Ausente ou nome
    desconhecido = `alta`**: o lado seguro do erro é reprovar, e mantém o
    comportamento histórico de quem chama sem o mapa (testes, kit).

    Aceita VerdictDimension/VerdictItem ou dicts (tolerante)."""
    def _status(d) -> str:
        raw = d.status if hasattr(d, "status") else d.get("status", "")
        return str(raw).strip().lower()

    def _nome(d) -> str:
        raw = d.dimensao if hasattr(d, "dimensao") else d.get("dimensao", "")
        return norm_dimensao(raw)

    def _sev(i) -> str:
        raw = i.severidade if hasattr(i, "severidade") else i.get("severidade", "")
        return str(raw).strip().lower()

    sev_map = severidades or {}
    statuses = [_status(d) for d in (dimensoes or [])]
    sevs = [_sev(i) for i in (itens or [])]
    if any(s in rules["fail_item_severities"] for s in sevs):
        return "fail"
    # Dimensão em falha só reprova se a severidade DECLARADA na rubrica for de
    # falha. Nome fora do mapa → `alta`: nunca afrouxa por ignorância.
    if any(
        _status(d) in rules["fail_dimension_statuses"]
        and sev_map.get(_nome(d), "alta") in rules["fail_item_severities"]
        for d in dimensoes or []
    ):
        return "fail"
    if any(s not in rules["ok_dimension_statuses"] for s in statuses) or sevs:
        return "pass-com-ressalvas"
    return "pass"


def _majority(verdicts: list[str]) -> str:
    """Voto majoritário entre vereditos derivados; empate → o mais severo."""
    counts = Counter(verdicts)
    top = max(counts.values())
    tied = {v for v, n in counts.items() if n == top}
    for v in _VERDICT_ORDER:
        if v in tied:
            return v
    return verdicts[0]

# As 6 dimensões canônicas da primitiva independent-check (engine/system-agents/
# verificador-independente.md). Sem rubrica de domínio no manifesto, são estas que
# o verificador aplica.
CANONICAL_DIMENSIONS = [
    "Completude vs. contrato",
    "Consistência interna",
    "Diversidade de lentes preservada",
    "Grounding e proveniência",
    "Pontos cegos preservados",
    "Acionabilidade",
]

_DIMENSION_HELP = {
    "Completude vs. contrato": "todas as fases/seções prometidas estão presentes e preenchidas",
    "Consistência interna": "as partes não se contradizem; o vencedor é coerente com a matriz/critérios",
    "Diversidade de lentes preservada": "cada lente aparece como autor; nenhuma foi apagada na síntese",
    "Grounding e proveniência": "afirmações ancoradas no que a sessão produziu, sem confabulação",
    "Pontos cegos preservados": "riscos e dissidências não foram suavizados",
    "Acionabilidade": "recomendações e próximos passos são concretos e operáveis",
}

# Apelido local: a redação mora em `llm/provider.NO_DASH_RULE`, ao lado do
# `_clean_dash` que a garante.
_NO_DASH = NO_DASH_RULE

_SYSTEM = (
    "Você é o Verificador Independente de uma sessão de trabalho colaborativa, e "
    "escreve em {language}. Você NÃO participou da sessão: chega com contexto fresco "
    "e vê o entregável como o receptor final o veria. Sua função é tentar QUEBRAR o "
    "entregável, não validá-lo: aplique a rubrica dimensão a dimensão, com ceticismo. "
    "Avalie estrutura e qualidade do entregável, não o mérito das ideias. Devolva "
    "SOMENTE um objeto JSON no formato pedido. " + _NO_DASH
)

_SCHEMA = {
    "veredito": "pass | pass-com-ressalvas | fail",
    "dimensoes": [
        {"dimensao": "<nome da dimensão>", "status": "ok | ressalva | falha", "observacao": "<1-2 linhas>"}
    ],
    "itens": [{"severidade": "alta | media | baixa", "item": "<o que corrigir>",
               "citacao": "<trecho LITERAL do entregável que sustenta isto>"}],
}


# Citar antes de pontuar: a prática corrente para tornar o julgamento auditável,
# e a única forma de o código conferir depois (`_rebaixa_acusacao_sem_lastro`).
# A última frase é a que fecha a porta do defeito real medido em 7ce3ab000new: o
# juiz cobrou metas alegando que "o próprio brief exigia", e nenhum dos termos
# aparecia em qualquer um dos 7 artefatos da sessão.
_REGRA_DE_CITACAO = (
    "REGRA DE CITAÇÃO: todo item que você apontar carrega em `citacao` o trecho "
    "LITERAL do entregável que sustenta a acusação — copiado, não parafraseado. "
    "Item sem citação verificável é rebaixado automaticamente e não reprova nada. "
    "E NUNCA afirme que o desafio, o briefing ou os registros EXIGEM algo sem "
    "citar o trecho onde isso está escrito: não encontrou o trecho, a exigência "
    "não existe — não a invente para sustentar um apontamento.\n\n"
)


def _pede(
    provider: LLMProvider, system: str, user: str, user_texto: str,
    rf: dict | None, temp: float,
) -> str:
    """Uma passada do juiz. Com schema quando dá; sem ele quando o provider recusa.

    O fallback troca o prompt JUNTO com o formato: o `user` do caminho
    estruturado não descreve as chaves (o schema descrevia), então repetir a
    chamada só tirando o `response_format` pediria um JSON cujo contrato o
    modelo nunca leu. Por isso o texto de prosa é reconstruído no chamador e
    entregue aqui pronto.

    Recusa do provider é a ÚNICA coisa capturada; erro de rede/crédito sobe para
    o guard de amostra do chamador, que é quem sabe que aquilo é uma amostra
    perdida e não um provider sem schema.
    """
    if rf is None:
        return provider.complete(system, user, temperature=temp)
    try:
        return provider.complete(system, user, temperature=temp, response_format=rf)
    except Exception as exc:  # ver o porquê logo abaixo
        # Captura por COMPORTAMENTO, não por classe. A versão anterior pegava
        # `(TypeError, ValueError)` e o comentário afirmava "ValueError: o
        # endpoint recusou o schema" — mas o provider de produção é o
        # `OpenAICompatProvider` sobre o SDK `openai`, e um 400 chega como
        # `openai.BadRequestError`, cuja MRO é APIStatusError → APIError →
        # OpenAIError → Exception. Não herda de nenhum dos dois. A recusa
        # escapava, o guard de amostra do chamador a engolia, e com `samples=1`
        # (todo o modo fast) `parsed_samples` ficava vazio: o gate INTEIRO
        # sumia e o entregável saía marcado degradado.
        #
        # Provider morto continua subindo: `raise_if_terminal` reconhece crédito
        # esgotado, chave inválida e afins, e aí repetir no texto seria só gastar
        # a segunda chamada para falhar igual.
        raise_if_terminal(exc, onde="juiz do quality-gate")
        logger.info("juiz: provider recusou json_schema (%s); contrato de texto", exc)
        return provider.complete(system, user_texto, temperature=temp)


def _dimensoes_da_rubrica(rubric_text: str | None) -> list[str]:
    """Os nomes de dimensão declarados na tabela da rubrica de domínio.

    Irmã de `_severidade_das_dimensoes`, que lê a MESMA tabela mas devolve o
    nome normalizado (para casar) — aqui o nome sai como está escrito, porque é
    o que o juiz tem de emitir.

    Existe por causa de um defeito real: `runner._build_verify_fn` chama
    `verify_deliverable` com `rubric_text=` e SEM `dimensions=`. Um enum montado
    só com as 6 canônicas proibiria o juiz de devolver as 16 dimensões de
    domínio da `readout-workshop` — e `strict: true` não deixa passar. O gate
    encolheria de 22 para 6 dimensões em silêncio.
    """
    nomes: list[str] = []
    for linha in (rubric_text or "").splitlines():
        m = _LINHA_DE_RUBRICA_RE.match(linha.strip())
        if m:
            nome = m.group(1).strip()
            if nome and nome not in nomes:
                nomes.append(nome)
    return nomes


def _response_format(dimensions: list[str]) -> dict:
    """O schema do juiz para `response_format`, com o nome da dimensão em `enum`.

    É o mesmo contrato que `_SCHEMA` descreve em prosa, com uma diferença que
    resolve um defeito medido: `dimensao` deixa de ser string livre e vira
    conjunto fechado. Com isso o vazamento do texto de ajuda para dentro do nome
    (60 de 731 nomes no banco, 8,2%) fica IMPOSSÍVEL por construção, em vez de
    ser proibido por uma frase e consertado depois por `norm_dimensao`.

    `strict: True` exige `required` completo e `additionalProperties: False`.
    """
    obs = "1-2 linhas, específicas"
    return {
        "type": "json_schema",
        "json_schema": {
            "name": "veredito_do_verificador",
            "strict": True,
            "schema": {
                "type": "object",
                "properties": {
                    "veredito": {
                        "type": "string",
                        "enum": ["pass", "pass-com-ressalvas", "fail"],
                    },
                    "dimensoes": {
                        "type": "array",
                        "description": "TODAS as dimensões da rubrica, uma vez cada",
                        "items": {
                            "type": "object",
                            "properties": {
                                "dimensao": {"type": "string", "enum": list(dimensions)},
                                "status": {
                                    "type": "string",
                                    "enum": ["ok", "ressalva", "falha"],
                                },
                                "observacao": {"type": "string", "description": obs},
                            },
                            "required": ["dimensao", "status", "observacao"],
                            "additionalProperties": False,
                        },
                    },
                    "itens": {
                        "type": "array",
                        "description": (
                            "só se houver ressalva ou falha"
                        ),
                        "items": {
                            "type": "object",
                            "properties": {
                                "severidade": {
                                    "type": "string",
                                    "enum": ["alta", "media", "baixa"],
                                },
                                "item": {"type": "string", "description": "o que corrigir"},
                                "citacao": {
                                    "type": "string",
                                    "description": (
                                        "trecho LITERAL do entregável que sustenta isto"
                                    ),
                                },
                            },
                            "required": ["severidade", "item", "citacao"],
                            "additionalProperties": False,
                        },
                    },
                },
                "required": ["veredito", "dimensoes", "itens"],
                "additionalProperties": False,
            },
        },
    }


def _build_user(
    challenge: str,
    deliverable_text: str,
    dimensions: list[str],
    rubric_text: str | None,
    structured: bool = False,
) -> str:
    # `- {nome}` numa linha e a ajuda RECUADA na seguinte, em vez de
    # `- {nome}: {ajuda}` numa linha só. O formato colado fazia o modelo devolver a
    # linha inteira no campo `dimensao` ("Completude vs. contrato: todas as fases
    # prometidas estão presentes…"): ~60 ocorrências no banco. `norm_dimensao` já
    # corta o rabo, mas gerar a grafia certa é melhor do que consertá-la depois —
    # a observação do juiz também é renderizada no selo, com o nome dentro.
    dims = "\n".join(
        (f"- {d}\n    (o que verificar: {_DIMENSION_HELP[d]})" if d in _DIMENSION_HELP else f"- {d}")
        for d in dimensions
    )
    # No caminho estruturado o `enum` do schema já fecha o conjunto de nomes: a
    # frase abaixo vira remendo sem defeito para remendar, e remendo custa tokens
    # em toda chamada. Ela fica SÓ no caminho de texto, que é onde o vazamento
    # pode acontecer.
    if not structured:
        dims += (
            "\n\nEm `dimensao`, copie o nome EXATAMENTE como listado acima, sem a linha "
            "de 'o que verificar' e sem reescrever."
        )
    rubric = f"\n\nRubrica de domínio adicional a aplicar:\n{rubric_text}\n" if rubric_text else ""
    # Cap por seção (## …) + total, como na síntese — NUNCA um slice bruto que
    # corta a última seção inteira: o verificador reprovava o entregável por um
    # "texto que termina abruptamente" que era defeito do próprio input.
    body = _cap_prior(deliverable_text or "")
    # O contrato de FORMA (chaves, tipos, enums) viaja no schema quando ele
    # existe; repeti-lo em prosa é redundância que pode divergir. O que fica na
    # prosa é o contrato de TRABALHO — o que avaliar e como —, que schema nenhum
    # expressa.
    fecho = (
        "Liste TODAS as dimensões avaliadas; inclua itens por severidade só se "
        "houver ressalva ou falha."
        if structured
        else "Devolva SOMENTE este JSON (liste TODAS as dimensões avaliadas; inclua "
        "itens por severidade só se houver ressalva ou falha):\n"
        f"{json.dumps(_SCHEMA, ensure_ascii=False, indent=2)}"
    )
    pedido = (
        "Aplique cada dimensão abaixo, atribuindo ok/ressalva/falha e uma observação "
        "curta e específica (registre status 'falha' com observação 'não avaliado' se "
        f"faltar base):\n{dims}{rubric}\n\n"
        + _REGRA_DE_CITACAO + fecho
    )
    return (
        f'Desafio original da sessão: "{challenge}".\n\n'
        "Entregável a verificar (a única coisa que você vê, como o receptor final veria):\n"
        f'"""\n{body}\n"""\n\n' + pedido
    )


# ── Grounding (P3): afirmações-chave × artefatos da sessão ───────────────────

_GROUNDING_SYSTEM = (
    "Você audita o LASTRO de um entregável, em {language}. Recebe afirmações-chave "
    "do entregável e os registros reais das fases da sessão (a única fonte de "
    "verdade). Para cada afirmação, julgue apenas se os registros a SUSTENTAM: "
    "'suportada' (lastro claro nos registros), 'parcial' (lastro incompleto, ou "
    "apenas premissa declarada), 'sem-lastro' (nada nos registros a sustenta). "
    "Não julgue o mérito da afirmação, só o lastro. Devolva SOMENTE o JSON pedido. "
    + _NO_DASH
)

_GROUNDING_SCHEMA = {
    "claims": [
        {
            "claim": "<a afirmação, copiada>",
            "suporte": "suportada | parcial | sem-lastro",
            "fonte": "<fase/trecho dos registros que dá o lastro, ou vazio>",
        }
    ]
}


def corpus_para_grounding(artifacts_text: str, secoes: list[str] | None) -> str:
    """O recorte dos artefatos que o verificador de grounding realmente lê.

    Uma função, dois consumidores: o `ground_claims` monta o prompt com ela, e
    quem julga a acusação dele precisa saber o que ele viu. Duas cópias da regra
    dariam a resposta certa hoje e divergiriam no primeiro ajuste de teto — que
    é como o env Jinja próprio do kit driftou.
    """
    return _cap_prior(artifacts_text, secoes)


def ground_claims(
    *,
    provider: LLMProvider,
    claims: list[str],
    artifacts_text: str,
    language: str = "pt-BR",
    sessao: str = "",
    secoes: list[str] | None = None,
    usage_id: UsageIdentity | None = None,
) -> list[VerdictClaim]:
    """Confere cada afirmação-chave contra os artefatos da sessão. Retorna a lista
    de VerdictClaim (suportada | parcial | sem-lastro); em qualquer falha devolve
    [] (fail-soft: grounding indisponível nunca derruba a entrega)."""
    if not claims or not (artifacts_text or "").strip():
        return []
    system = _GROUNDING_SYSTEM.format(language=language)
    numbered = "\n".join(f"{i + 1}. {c}" for i, c in enumerate(claims))
    # Mesmo cap da síntese/verificação: por seção + total, nunca slice bruto.
    #
    # Com `secoes` — os cabeçalhos REAIS que o chamador escreveu. Sem eles o
    # split cai no heurístico `
## `, que casa nos headings INTERNOS de cada
    # artefato (`## Resumo`, `## Por lente`): 51 pedaços para 7 fases, nenhum
    # perto do teto de seção, e a redistribuição de fatia — que existe para
    # manter todas as fases representadas — NUNCA roda. O único corte que sobra
    # é o total, que apara pelo fim e apaga as últimas fases inteiras.
    #
    # É o mesmo defeito que `69c5a80` consertou do lado da síntese; este lado
    # ficou para trás. Hoje é armadilha desarmada (no perfil cloud nada estoura
    # o teto), e é por isso que passou despercebido.
    body = corpus_para_grounding(artifacts_text, secoes)
    # Corpus primeiro, afirmações depois — a mesma ordem, e pelo mesmo motivo,
    # que `deliverable._section_prompt`. O corpus é ESTÁVEL na sessão (são os
    # artefatos, os mesmos ~24k tokens nas duas chamadas de grounding) e as
    # `claims` são o que varia entre elas; com as claims na frente, o prefixo
    # divergia na primeira linha e o cache de prefixo — que exige 1.024 tokens
    # idênticos desde o byte zero — não podia render nada. Invertido, a segunda
    # passada lê o corpus do cache em vez de reprocessá-lo. E instrução no fim é
    # o que a doc recomenda em contexto longo. Nada some: é a mesma informação.
    user = (
        "Registros das fases da sessão (única fonte de verdade):\n"
        f'"""\n{body}\n"""\n\n'
        f"Afirmações-chave do entregável:\n{numbered}\n\n"
        "Julgue o lastro de CADA afirmação listada (todas, na mesma ordem) e "
        "devolva SOMENTE este JSON:\n"
        f"{json.dumps(_GROUNDING_SCHEMA, ensure_ascii=False, indent=2)}"
    )
    try:
        with medindo(
            usage_id=usage_id.com_operacao(OP_GROUNDING) if usage_id else None,
            session=sessao, bloco="grounding", claims=len(claims),
        ):
            bruto = provider.complete(system, user, temperature=JUDGE_TEMPERATURE)
        parsed = _extract_json(bruto)
        out: list[VerdictClaim] = []
        for c in parsed.get("claims") or []:
            if isinstance(c, dict) and str(c.get("claim", "")).strip():
                out.append(
                    VerdictClaim(
                        claim=str(c.get("claim", "")).strip(),
                        suporte=str(c.get("suporte", "")).strip().lower(),
                        fonte=str(c.get("fonte", "")).strip(),
                    )
                )
        return out
    except Exception as exc:  # fail-soft: nunca derruba a sessão
        logger.warning("checagem de grounding falhou: %s", exc)
        return []


def _to_verdict(parsed: dict) -> Verdict:
    dimensoes: list[VerdictDimension] = []
    for d in parsed.get("dimensoes") or []:
        if isinstance(d, dict) and str(d.get("dimensao", "")).strip():
            dimensoes.append(
                VerdictDimension(
                    dimensao=str(d.get("dimensao", "")).strip(),
                    status=str(d.get("status", "")).strip().lower(),
                    observacao=str(d.get("observacao", "")).strip(),
                )
            )
    itens: list[VerdictItem] = []
    for it in parsed.get("itens") or []:
        if isinstance(it, dict) and str(it.get("item", "")).strip():
            itens.append(
                VerdictItem(
                    severidade=str(it.get("severidade", "")).strip().lower(),
                    item=str(it.get("item", "")).strip(),
                    citacao=str(it.get("citacao", "")).strip(),
                )
            )
    return Verdict(
        veredito=str(parsed.get("veredito", "")).strip().lower(),
        dimensoes=dimensoes,
        itens=itens,
        ok=True,
    )


# ── lastro do ACUSADOR (não só do acusado) ───────────────────────────────────
# Exigíamos que o entregável citasse a origem do que afirma (`[fonte:]`,
# `VerdictClaim.fonte`) e deixávamos o juiz acusar sem citar nada — sendo que o
# apontamento dele vale MAIS: um item `alta` reprova o entregável sozinho
# (derive_verdict). Medido sobre as 74 sessões gravadas: 72% dos itens `alta` são
# prosa livre do juiz, e em 14% das sessões um único deles decidiu o veredito.
#
# Isto não é pedido de bom comportamento no prompt: é conferência em código, o
# mesmo padrão do `_fonte_defect` que já vale para as tags do entregável.

_MIN_CITACAO = 12  # abaixo disto não dá para conferir nada


def _norm_txt(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", s.lower()).strip()


def _citacao_confere(citacao: str, corpus_norm: str) -> bool:
    """A citação existe no material julgado? Tolerante a reescrita leve.

    Casamento literal primeiro; se falhar, exige que ≥80% dos termos distintivos
    da citação estejam no corpus — o juiz costuma normalizar espaço, cortar com
    reticências ou aparar a pontuação, e reprovar por isso seria rigor inútil.
    """
    c = _norm_txt(citacao)
    if len(c) < _MIN_CITACAO:
        return False
    if c in corpus_norm:
        return True
    termos = set(re.findall(r"[a-z0-9]{5,}", c))
    if not termos:
        return False
    presentes = sum(1 for t in termos if t in corpus_norm)
    return presentes / len(termos) >= 0.8


def _sequencia(texto: str) -> str:
    """O texto reduzido às palavras que carregam conteúdo, em ordem.

    Sem acento, minúsculo, e fora as de até 3 letras — artigo, preposição e
    conjunção variam entre quem escreveu o artefato e quem redigiu o entregável
    sem que o conteúdo mude. Os DOIS lados da comparação passam por aqui: filtrar
    só a afirmação e procurá-la no texto cru nunca casa, porque o corpus mantém
    os "de"/"e" que a afirmação perdeu.
    """
    return " ".join(w for w in re.findall(r"[a-z0-9]+", _norm_txt(texto)) if len(w) > 3)


def _maior_corrida(claim: str, corpus_seq: str) -> int:
    """A maior sequência CONTÍGUA de palavras da afirmação achada no corpus.

    `corpus_seq` já vem de `_sequencia`. Contiguidade, e não sobreposição de
    vocabulário, porque `_citacao_confere` (80% dos termos distintivos) foi feito
    para citação curta e é permissivo demais aqui: medido nas 45 acusações do
    acervo, ele liberaria 39 — inclusive as legítimas. Afirmação e artefatos são
    do mesmo domínio e da mesma sessão, então o vocabulário coincide quase
    sempre; o que distingue cópia de paráfrase é a ordem.
    """
    palavras = _sequencia(claim).split()
    melhor = 0
    for i in range(len(palavras)):
        n = melhor + 1
        while i + n <= len(palavras) and " ".join(palavras[i:i + n]) in corpus_seq:
            melhor = n
            n += 1
    return melhor


# Piso de contiguidade para dizer "isto está nos registros". Cinco palavras de
# conteúdo seguidas não saem de coincidência de domínio; o caso medido tinha
# nove. Não é limiar de qualidade da acusação — só decide se o TRECHO existe, e
# só é consultado quando houve corte.
_CORRIDA_MINIMA = 5


def _o_corte_escondeu(claim: str, inteiro: str, visto: str) -> bool:
    """A afirmação está nos artefatos e NÃO no recorte que o verificador leu?

    É prova, não estimativa: as duas contagens saem do mesmo corpus, e a única
    diferença entre elas é o cap. Medido no acervo, 44 das 45 acusações têm
    cobertura idêntica nos dois — esta função devolve False para todas elas e
    True só onde o corte é a causa. É o que a impede de virar uma porta dos
    fundos para enfraquecer o grounding.
    """
    no_inteiro = _maior_corrida(claim, _sequencia(inteiro))
    if no_inteiro < _CORRIDA_MINIMA:
        return False
    return _maior_corrida(claim, _sequencia(visto)) < no_inteiro


def _rebaixa_acusacao_sem_lastro(verdict: Verdict, corpus: str) -> Verdict:
    """Item `alta` sem citação verificável perde o poder de reprovar sozinho.

    REBAIXA para `media`, não descarta: apontamento legítimo mal citado continua
    visível ao operador e ao reparo; o que ele perde é decidir o veredito.
    Descartar esconderia defeito real por erro de formatação do juiz.

    Se NENHUM item da amostra traz citação, o modelo ignorou o campo — aí não
    rebaixa nada e registra o aviso. Desarmar o gate em silêncio porque o juiz
    não colaborou seria pior do que o problema que isto resolve.
    """
    itens = verdict.itens or []
    altas = [i for i in itens if (i.severidade or "").strip().lower() == "alta"]
    # O denominador é gravado ANTES do early-return: sem ele, `citacoes_conferiveis
    # = None` fica indistinguível entre "ninguém citou" e "não havia acusação
    # grave para conferir" — que são resultados opostos.
    verdict.itens_alta = len(altas)
    if not altas:
        return verdict
    if not any((i.citacao or "").strip() for i in itens):
        logger.warning(
            "verificador não devolveu citação em nenhum item; conferência de "
            "lastro do acusador desligada nesta amostra (%d itens alta intactos)",
            len(altas),
        )
        # `None` e não `0`: "a defesa não rodou" não é "a defesa não achou nada".
        verdict.citacoes_conferiveis = None
        return verdict

    corpus_norm = _norm_txt(corpus)
    rebaixados = 0
    confere = 0
    for it in altas:
        if _citacao_confere(it.citacao, corpus_norm):
            confere += 1
        else:
            it.severidade = "media"
            it.item = f"{it.item} [rebaixado: citação não confere com o material julgado]"
            rebaixados += 1
    verdict.itens_rebaixados = rebaixados
    verdict.citacoes_conferiveis = confere
    if rebaixados:
        logger.info(
            "quality-gate: %d de %d itens 'alta' rebaixados por citação sem lastro",
            rebaixados, len(altas),
        )
    return verdict


def _grava_prompt_do_juiz(sessao: str, system: str, user: str, *, rf, dims_enum: list,
                          rubric_text: str | None, samples: int) -> None:
    """O prompt do JUIZ na auditoria — a outra metade do F1.

    `deliverable`, `quality_gate` e `repair` não gravavam `system`/`user`: 625
    eventos sem um único campo `user`, e o bloco que a telemetria diz ser 47% do
    tempo da sessão ficava invisível para qualquer medição de token. Os números
    daquela revisão sobre custo de entrega são PISO, não total, por causa disso.
    """
    if sessao:
        try:
            from v2.engine import audit

            if audit.enabled():
                audit.record(
                    sessao, "gate_prompt", system=system, user=user,
                    sha=hashlib.sha256((system + user).encode("utf-8")).hexdigest()[:16],
                    chars_in=len(system) + len(user),
                    # `dims_enum`, não `dims`: o enum é o que o schema RESTRINGE,
                    # e é ele que carrega as dimensões da rubrica de domínio —
                    # `dims` são só as canônicas quando ninguém passa `dimensions=`.
                    # Contar a lista errada esconderia justamente o defeito que o
                    # commit c7ad1f1 consertou (o gate encolhendo de 22 para 6).
                    estruturado=rf is not None, dimensoes=len(dims_enum),
                    rubrica_chars=len(rubric_text or ""),
                    samples=samples,
                )
        except Exception:
            logger.debug("registro do prompt do juiz falhou", exc_info=True)


def _le_uma_amostra(*, provider, system, user, user_texto, rf, temp, sessao: str,
                    amostra: int, total: int, pode_reler: bool,
                    usage_id: UsageIdentity | None = None):
    """Uma amostra do juiz, com no máximo UMA releitura. Devolve (verdict, gastou).

    A releitura separa duas falhas que o guard tratava igual: a resposta CHEGOU e
    não deu para ler, ou o provider caiu. Só a primeira retenta, e a distinção é
    por ONDE estourou, não por classe — `raise_if_terminal` é deliberadamente não
    chamada no gate, então crédito esgotado chega aqui como exceção comum, e
    retentar cego dobraria a chamada num provider morto.

    A releitura repete o MESMO experimento: mesma temperatura, mesmo prompt. Não é
    inútil porque a falha não é determinística — sondando 4 sessões salvas duas
    vezes cada, 5 de 6 repetições de uma tentativa que havia falhado passaram, e o
    controle que havia passado falhou. Subir a temperatura só na releitura daria um
    veredito tirado de outra distribuição que a do gate calibrado.
    """
    for tentativa in (1, 2):
        # ⚠ O escopo cobre AS DUAS tentativas do laço, uma por vez. A releitura é uma
        # chamada de provider de verdade e custa token: ela sai como evento PRÓPRIO, e
        # não somada à primeira. Sem isso, o orçamento de releitura — que existe
        # justamente porque essa chamada extra tem preço — ficaria invisível no ledger.
        with medindo(usage_id=usage_id.com_operacao(OP_QUALITY_GATE) if usage_id else None,
                     session=sessao, bloco="quality_gate", amostra=amostra,
                     modo="full", estruturado=rf is not None, tentativa=tentativa):
            bruto = _pede(provider, system, user, user_texto, rf, temp)
        try:
            return _to_verdict(_extract_json(bruto)), tentativa - 1
        except Exception as exc:  # resposta ilegível
            if tentativa == 2 or not pode_reler:
                raise
            logger.warning(
                "juiz: resposta ilegível na amostra %d/%d (%s); relendo "
                "uma vez (orçamento da verificação)", amostra, total, exc,
            )
    raise AssertionError("inalcançável: o laço sempre retorna ou levanta")


def _colhe_amostras(*, provider, system, user, user_texto, rf, samples: int,
                    sessao: str, deliverable_text: str,
                    usage_id: UsageIdentity | None = None):
    """Roda o juiz `samples` vezes e devolve (amostras lidas, perdas, releituras).

    Fail-soft por amostra: qualquer falha (provider, JSON inválido, forma
    inesperada) vira amostra perdida, honrando o contrato "nunca levanta".
    """
    n = max(1, samples)
    temp = JUDGE_TEMPERATURE if n == 1 else JUDGE_SAMPLE_TEMPERATURE
    parsed_samples: list[Verdict] = []
    perdidas: list[str] = []
    # Orçamento de releitura: UM por verificação, não um por amostra. O teto do
    # custo extra é então exatamente uma chamada, e ele cai no caso que importa —
    # a produção roda `samples=1` (`runner.py`, `qg.samples=1` nos dois squads no
    # ar), onde uma perda é o gate INTEIRO. Por amostra, um formato que o modelo
    # errasse sistematicamente dobraria a conta de todo passe.
    releitura = 1
    relidas = 0
    for i in range(n):
        try:
            # complete + parse + coerção, TODO dentro do guard: qualquer falha
            # (provider, JSON inválido, forma inesperada) vira amostra perdida —
            # fail-soft por amostra, honra o contrato "nunca levanta".
            # A conferência de lastro entra AQUI, por amostra e ANTES da
            # derivação — e depois de `_to_verdict`, que parseia só o JSON do
            # juiz. É o que mantém intactos os itens gerados por CÓDIGO (régua de
            # fonte, matriz ausente), que entram adiante e não precisam citar
            # porque são determinísticos: 28% dos `alta` do corpus.
            # O corpus é o ENTREGÁVEL, e só ele: é a única coisa que o juiz viu
            # (`_build_user` recebe `deliverable_text`; `artifacts_text` vai
            # apenas para o passo de grounding, que é outra chamada). Somar os
            # artefatos aqui aceitava como "citação verificada" um trecho que o
            # juiz não tinha como copiar — que é justamente o sinal de invenção
            # que esta conferência existe para pegar. Medido sobre 102 sessões
            # (`.tasks/Crew_Data/medir_poder_da_citacao.py`): frases de OUTRA
            # sessão passam em 0,5% dos casos contra o entregável sozinho e em
            # 3,7% contra entregável + artefatos — 7x mais frouxo, e a frouxidão
            # só existia no modo `full` (no `fast`, `artifacts_text` já é None).
            #
            # A releitura separa duas falhas que o guard tratava igual: a
            # resposta CHEGOU e não deu para ler (`_extract_json`/`_to_verdict`),
            # ou o provider caiu. Só a primeira retenta, e a distinção é por
            # ONDE estourou, não por classe — `raise_if_terminal` é
            # deliberadamente não chamada no gate (ver a nota em
            # `provider.raise_if_terminal`: antes do entregável, morrer; depois
            # dele, degradar), então crédito esgotado chega aqui como exceção
            # comum. Retentar cego dobraria a chamada num provider morto, que é
            # exatamente quando ela não ajuda.
            #
            # A releitura repete o MESMO experimento: mesma temperatura, mesmo
            # prompt. Não é inútil porque a falha não é determinística — sondando
            # 4 sessões salvas duas vezes cada, 5 de 6 repetições de uma tentativa
            # que havia falhado passaram, e o controle que havia passado falhou.
            # Subir a temperatura só na releitura daria um veredito tirado de
            # outra distribuição que a do gate calibrado, para um ganho que a
            # medição diz não ser necessário.
            lido, gastou = _le_uma_amostra(
                provider=provider, system=system, user=user, user_texto=user_texto,
                rf=rf, temp=temp, sessao=sessao, amostra=i + 1, total=n,
                pode_reler=releitura > 0, usage_id=usage_id,
            )
            releitura -= gastou
            relidas += gastou
            parsed_samples.append(
                _rebaixa_acusacao_sem_lastro(lido, corpus=deliverable_text)
            )
        except Exception as exc:  # fail-soft: nunca derruba a sessão
            logger.warning("verificação independente falhou (amostra %d/%d): %s", i + 1, n, exc)
            perdidas.append(f"{type(exc).__name__}: {exc}")
    return parsed_samples, perdidas, relidas


def _consolida_amostras(parsed_samples: list, perdidas: list[str], relidas: int,
                        rules: dict, severidades: dict):
    """Voto majoritário sobre o veredito DERIVADO de cada amostra.

    A amostra representante (a primeira que casa com a maioria) fornece dimensões
    e itens; a dispersão entre amostras é somada porque medir o gate não pode
    exigir re-rodar o gate.

    `severidades` vem pronto do chamador — é o mapa da rubrica do time, e ele
    também governa o `derive_verdict` final, depois do grounding. Recomputá-lo
    aqui criaria uma segunda régua, que é como o kit driftou.
    """
    derived = [derive_verdict(v.dimensoes, v.itens, rules, severidades) for v in parsed_samples]
    winner = _majority(derived)
    verdict = parsed_samples[derived.index(winner)]
    verdict.veredito_llm = verdict.veredito  # o julgamento do LLM vira justificativa
    # O voto majoritário guardava só o vencedor, e a pergunta que sobra é a
    # DISPERSÃO: com a camada de item 35% estável entre passes (contra 73% da de
    # dimensão) e o selo decidido pela de item, saber se as amostras concordaram
    # vale tanto quanto o veredito. Some o que as outras amostras viram e some
    # também o rebaixamento delas — senão medir o gate exigiria re-rodar o gate.
    verdict.vereditos_por_amostra = derived
    verdict.itens_por_amostra = [len(v.itens or []) for v in parsed_samples]
    verdict.itens_rebaixados = sum(v.itens_rebaixados for v in parsed_samples)
    # `itens_alta` é da amostra REPRESENTANTE, não a soma entre amostras — ao
    # contrário de `itens_rebaixados`, que é agregado de propósito.
    #
    # Somar aqui foi erro de cópia, e ele mentiu na primeira leitura que usou o
    # campo: a sessão 8a27c493157c gravou `itens_alta: 5` com amostras de 5/4/4
    # itens, e a representante tinha DOIS `alta` (`repair.itens_alta_antes: 2`
    # confirmava por outro caminho). O relatório leu "o juiz apontou 5 alta".
    #
    # A representante é a semântica certa porque é a função do campo: o veredito
    # que vale é o dela, e o que se pergunta é se ELE tinha acusação grave para
    # lastrear. Um total entre amostras não responde isso.
    verdict.itens_alta = sum(
        1 for i in (verdict.itens or []) if (i.severidade or "").strip().lower() == "alta"
    )
    # Quantas das `n` pedidas não chegaram até aqui. É o que separa "as amostras
    # concordaram" de "só sobrou uma para concordar consigo mesma".
    verdict.amostras_perdidas = len(perdidas)
    verdict.amostras_perdidas_motivo = perdidas[0] if perdidas else ""
    verdict.amostras_relidas = relidas
    confs = [v.citacoes_conferiveis for v in parsed_samples if v.citacoes_conferiveis is not None]
    verdict.citacoes_conferiveis = sum(confs) if confs else None

    # Carimba a severidade declarada em CADA dimensão, com o mesmo default
    # fail-closed do `derive_verdict` (nome fora do mapa = `alta`). Sem isto,
    # quem precisa saber se uma dimensão em falha realmente reprova teria de
    # remontar o mapa da rubrica — e foi exatamente essa cópia faltante que fez
    # o rótulo de degradação nomear "Rastreabilidade dos trilhos" (`média`, não
    # reprova) como causa de uma reprovação que veio de um item `alta`.
    for d in verdict.dimensoes:
        d.severidade = severidades.get(norm_dimensao(d.dimensao), "alta")
    return verdict


def _item_sem_lastro(claim: str, *, rebaixado: bool) -> VerdictItem:
    """O item que o grounding acusa — `alta`, ou `media` quando o corte escondeu.

    O rebaixamento é PROVA, não heurística: a afirmação está nos artefatos e não
    está no recorte que o verificador recebeu. "Não achei" num corpus parcial não
    é "não existe", e um acusador que não viu o material não pode reprovar
    sozinho. Mesma doutrina de `_rebaixa_acusacao_sem_lastro`, aplicada ao
    acusador de CÓDIGO — e rebaixa em vez de descartar, porque a afirmação pode
    estar mal amarrada mesmo estando lá.
    """
    sufixo = (
        " [rebaixado: a afirmação está nos registros, no trecho "
        "que o corte tirou do verificador]"
    ) if rebaixado else ""
    return VerdictItem(
        severidade="media" if rebaixado else "alta",
        item=f"afirmação sem lastro nos registros da sessão: «{claim}»{sufixo}",
    )


def _acusa_claims(verdict, graded: list, artifacts_text: str,
                  artifacts_secoes: list | None) -> None:
    """Transforma cada claim sem lastro num item do veredito."""
    verdict.grounding_ok = not any(c.suporte == "sem-lastro" for c in graded)
    # O que o verificador REALMENTE viu, para saber se a acusação dele tem
    # lastro. Recomputado com a MESMA função que o `ground_claims` usa — não uma
    # segunda régua, que é como o kit driftou.
    corpus_visto = corpus_para_grounding(artifacts_text, artifacts_secoes)
    verdict.corpus_grounding_cortado = max(
        0, len(artifacts_text or "") - len(corpus_visto)
    )
    for c in graded:
        if c.suporte != "sem-lastro":
            continue
        rebaixa = bool(verdict.corpus_grounding_cortado) and _o_corte_escondeu(
            c.claim, artifacts_text, corpus_visto
        )
        verdict.claims_rebaixadas_por_corte += int(rebaixa)
        verdict.itens.append(_item_sem_lastro(c.claim, rebaixado=rebaixa))
    # Este contador entra DEPOIS de `itens_alta` já estar fechado. Sem ele, uma
    # sessão reprovada pelo grounding gravava `veredito: fail` ao lado de
    # `itens_alta: 0`, e o `logs.md` lia esse zero como "não havia acusação
    # grave" — o contrário do que aconteceu.
    #
    # Em campo SEPARADO, não somado a `itens_alta`: aquele é o denominador da
    # conferência de lastro, e código não cita. Somar faria a defesa parecer
    # quebrada toda vez que o grounding acusasse.
    #
    # Conta o que FICOU `alta`: a rebaixada por corte não decide selo, e
    # somá-la aqui faria o log dizer que o grounding reprovou quando ele foi
    # justamente desarmado.
    verdict.itens_alta_grounding = sum(
        1 for c in graded if c.suporte == "sem-lastro"
    ) - verdict.claims_rebaixadas_por_corte


def _aplica_grounding(verdict, *, provider, claims, artifacts_text, artifacts_secoes,
                      language: str, sessao: str,
                      usage_id: UsageIdentity | None = None) -> None:
    """Claim sem lastro nos registros vira item de severidade alta, ANTES da
    derivação — é assim que ele alimenta a regra do selo.

    Sem claims ou sem os registros da sessão não há contra o que conferir, e
    conferir contra nada produziria "não encontrei" para toda afirmação.
    """
    if not (claims and artifacts_text):
        return
    graded = ground_claims(
        sessao=sessao, secoes=artifacts_secoes, provider=provider,
        claims=claims, artifacts_text=artifacts_text, language=language,
        usage_id=usage_id,
    )
    verdict.claims = graded
    if graded:
        _acusa_claims(verdict, graded, artifacts_text, artifacts_secoes)


def verify_deliverable(
    *,
    provider: LLMProvider,
    challenge: str,
    deliverable_text: str,
    language: str = "pt-BR",
    dimensions: list[str] | None = None,
    rubric_text: str | None = None,
    claims: list[str] | None = None,
    artifacts_text: str | None = None,
    # Os cabeçalhos REAIS de `artifacts_text`, na ordem. Sem eles o cap do
    # grounding cai no split heurístico e a redistribuição de fatia não roda —
    # ver a nota longa em `ground_claims`.
    artifacts_secoes: list[str] | None = None,
    samples: int = 1,
    rules: dict = VERDICT_RULES,
    sessao: str = "",
    usage_id: UsageIdentity | None = None,
) -> Verdict:
    """Roda a verificação independente sobre o `deliverable_text` (a síntese final).

    O veredito final é DERIVADO por regra (derive_verdict) das dimensões e itens;
    o campo livre do LLM vira `veredito_llm` (justificativa). Com `samples` > 1,
    o juiz roda N vezes e o veredito derivado decide por voto majoritário
    (empate → o mais severo). Com `claims` + `artifacts_text`, o passo de
    grounding confere cada afirmação contra os artefatos; claim sem lastro vira
    item de severidade alta ANTES da derivação (alimenta a regra).

    Retorna um Verdict estruturado; qualquer falha total (provider/parse em todas
    as amostras) devolve `Verdict(ok=False)` sem levantar — o chamador segue.

    `usage_id` é a identidade do ledger de custo, e acompanha o `sessao` que já viajava
    por estas mesmas cinco assinaturas. A `operation` NÃO vem pronta: cada passo a deriva
    (`squad_quality_gate` no juiz, `squad_grounding` na conferência de lastro), porque são
    duas chamadas de LLM distintas, com prompts e custos de ordem diferente — o corpus do
    grounding são os artefatos inteiros. `None` = não medir."""
    dims = dimensions or CANONICAL_DIMENSIONS
    system = _SYSTEM.format(language=language)
    # Caminho ESTRUTURADO, mesma régua do spawn de matriz (runner._spawn):
    # só quando o provider ANUNCIA suporte. Quem não anuncia (stub, SDK da
    # Anthropic, providers de terceiros) segue no contrato de prosa sem perder
    # nada. `rf=None` é o sinal dos dois lados — schema e redação andam juntos,
    # senão o prompt promete uma forma e a chamada pede outra.
    # O enum tem de cobrir TUDO o que o juiz pode legitimamente devolver: as
    # canônicas MAIS as dimensões da rubrica de domínio, que viajam no
    # `rubric_text` e não em `dimensions`. Ver `_dimensoes_da_rubrica`.
    dims_enum = list(dims)
    for nome in _dimensoes_da_rubrica(rubric_text):
        if nome not in dims_enum:
            dims_enum.append(nome)
    anuncia = getattr(provider, "supports_json_schema", None)
    rf = (
        _response_format(dims_enum)
        if config.GATE_JSON_SCHEMA != "off" and callable(anuncia) and anuncia()
        else None
    )
    user_texto = _build_user(
        challenge, deliverable_text, dims, rubric_text, structured=False
    )
    user = (
        _build_user(
            challenge, deliverable_text, dims, rubric_text, structured=True
        )
        if rf is not None
        else user_texto
    )
    # O prompt do JUIZ na auditoria — a outra metade do F1. `deliverable`,
    # `quality_gate` e `repair` não gravavam `system`/`user`: 625 eventos sem um
    # único campo `user`, e o bloco que a telemetria diz ser 47% do tempo da
    # sessão ficava invisível para qualquer medição de token. Os números desta
    # revisão sobre custo de entrega são PISO, não total, por causa disso.
    #
    # Import tardio de propósito: `engine/verification` não passa a depender de
    # `engine/audit` no topo do módulo — mesma razão do import dentro de
    # `provider.medindo()`.
    _grava_prompt_do_juiz(
        sessao, system, user, rf=rf, dims_enum=dims_enum,
        rubric_text=rubric_text, samples=samples,
    )
    parsed_samples, perdidas, relidas = _colhe_amostras(
        provider=provider, system=system, user=user, user_texto=user_texto,
        rf=rf, samples=samples, sessao=sessao,
        deliverable_text=deliverable_text, usage_id=usage_id,
    )
    if not parsed_samples:
        v = Verdict(veredito="não disponível", ok=False)
        v.amostras_perdidas = len(perdidas)
        v.amostras_perdidas_motivo = perdidas[0] if perdidas else ""
        v.amostras_relidas = relidas
        return v
    # `alta` do derive_verdict — a régua histórica.
    severidades = {norm_dimensao(d): "alta" for d in CANONICAL_DIMENSIONS}
    severidades.update(_severidade_das_dimensoes(rubric_text))
    verdict = _consolida_amostras(
        parsed_samples, perdidas, relidas, rules, severidades
    )

    _aplica_grounding(
        verdict, provider=provider, claims=claims,
        artifacts_text=artifacts_text, artifacts_secoes=artifacts_secoes,
        language=language, sessao=sessao, usage_id=usage_id,
    )

    verdict.veredito = derive_verdict(verdict.dimensoes, verdict.itens, rules, severidades)
    return verdict
