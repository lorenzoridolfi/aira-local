"""
Deliverable — entregável final estruturado (navegável, HTML).

A fase de síntese deixa de ser markdown livre. O provider de síntese (local,
robusto) lê SÓ as fases validadas e emite um JSON com os campos analíticos do
entregável. O Python:
  1. mescla esse JSON com a meta (data, time, pergunta, membros);
  2. normaliza campos sem fonte para "não disponível" (anti-confabulação — nunca
     inventa quando uma fase caiu);
  3. renderiza o template Jinja da receita (do CORPUS, no banco) → HTML.

Genérico: serve qualquer receita que declare `readout-template` + um exemplo de
contexto companheiro (`crew_visual_artifacts.context_schema`). Nunca quebra: em erro de
estruturação, cai num HTML de fallback com a prosa crua.
"""

from __future__ import annotations

import json
import logging
import re
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Any, Optional

from jinja2 import ChainableUndefined, DictLoader, Environment

import config
from engine.models import Deliverable, PhaseArtifact, Recipe, Squad, VisualBundle
from llm.provider import LLMProvider
from run_trace import NULL_TRACE, PHASE_DELIVERABLE

logger = logging.getLogger(__name__)

_MISSING = "não disponível"
_MESES = [
    "janeiro", "fevereiro", "março", "abril", "maio", "junho",
    "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
]
_LENSES = ["p1", "p2", "p3", "p4", "p5", "p6"]
# Tentativas por seção: o parse tolerante + 1 retry cobrem o JSON intermitente
# do modelo local sem custo de rede (síntese roda local, sem rate limit).
_SYNTH_RETRIES = 1

# Env Jinja sobre o bundle vindo do banco. Antes era um FileSystemLoader por diretório:
# os partials compartilhados (_readout-base.css, _readout.html) eram resolvidos por
# VIZINHANÇA de arquivo. No banco não existe vizinhança — o bundle traz os partials
# junto e o DictLoader os resolve por nome (ver `store_corpus.VisualBundle`).
#
# `autoescape=True` NÃO é opcional: TODO o contexto do readout é texto não confiável —
# a pergunta do usuário (`meta.question`), os nomes dos membros e os campos analíticos
# vindos do LLM (que o corpus/desafio podem envenenar por prompt injection). Sem escape,
# um `<script>` em qualquer um deles vira script executável no HTML que exportamos e
# embutimos (XSS armazenado; python:S5247). Nenhum template do corpus depende de HTML
# cru: os 40 artefatos visuais não usam `|safe`, e o `{% include %}` do CSS e o
# `{{ caller() }}` dos macros já devolvem Markup — não são re-escapados. Se algum
# template PRECISAR de markup num slot, marque só aquele slot (`|safe`) com a fonte
# sanitizada; nunca volte a desligar o escape do Environment inteiro.


# ── Filtros do corpus ────────────────────────────────────────────────────────
#
# Os templates do corpus podem pedir filtro que o Jinja não traz. Enquanto o env daqui
# não registrava nenhum, o `readout-opportunity-committee.html` passou a usar dois — e o
# efeito não foi erro: foi o `_renderizar` fail-soft trocar o entregável HTML do Comitê de
# Oportunidades por markdown, EM SILÊNCIO, com um `WARNING` como único sinal.
#
# ⚠ Um template do corpus é dado de entrada, não código deste repositório: filtro que ele
# usa e o env não registra é degradação calada, não exceção. Ao acrescentar readout novo,
# confira os filtros dele contra este bloco.
#
# Espelham `src/v2/engine/deliverable.py`. Duplicados de propósito: `src/v2/` é pacote
# ISOLADO (os nomes `config`, `engine`, `llm` colidem com os daqui) e fazer a v1 importar
# da v2 inverteria a única direção de dependência que a spec permite — a v2 é que reusa a
# v1, nunca o contrário. Ver `.specs/features/squad-endpoints-v2/`.

# ⚠ OS QUANTIFICADORES SÃO LIMITADOS DE PROPÓSITO — `python:S5852`, e o custo foi
# MEDIDO, não estimado. Com `\s*`/`\s+` ilimitado, uma entrada de 20 mil espaços que
# não termina em tag nem em pontuação levava **6,5 s** no `_ESPACO_ORFAO_RE` e **2,1 s**
# no `_FONTE_CLEAN_RE`: é busca parcial (`.sub`) sem âncora, então o motor recomeça em
# cada índice e o tempo vira quadrático. Com os tetos abaixo, os mesmos 20 mil espaços
# custam **13 ms** e **5 ms**. A entrada aqui é texto de LLM a partir de prompt do
# usuário — a superfície onde isso vira worker travado, não curiosidade acadêmica.
#
# Os tetos são folgados contra o uso real (tag de fonte tem dezenas de chars, não
# milhares; espaço órfão é 1 espaço ou uma quebra de linha com indentação), e o efeito
# de estourá-los é benigno e testado: a tag não é limpa, o espaço não é comido — nunca
# uma exceção. Ver `tests/test_clean_refs_regex.py`.
_FONTE_CLEAN_RE = re.compile(r"\s{0,20}\[fonte:[^\]]{0,2000}\]")
_PREMISSA_TAG_RE = re.compile(r"\[premissa:\s{0,20}([^\]]{0,2000})\]")
_ESPACO_ORFAO_RE = re.compile(r"\s{1,20}([,.;:])")


def _clean_refs(value: Any) -> Any:
    """Higiene de proveniência NO RENDER, nunca no dado.

    O `deliverable_data` preserva as tags `[fonte: …]`/`[premissa: …]` — o quality-gate
    usa a trilha para grounding e a receita manda a síntese preservá-las. Para o leitor,
    porém, "[fonte: setor-financeiro/x.md]" é caminho interno com cara de debug: a fonte
    sai e a premissa vira parêntese de prosa."""
    if not isinstance(value, str):
        return value
    s = _FONTE_CLEAN_RE.sub("", value)
    s = _PREMISSA_TAG_RE.sub(lambda m: f"(premissa: {m.group(1).strip()})", s)
    s = _ESPACO_ORFAO_RE.sub(r"\1", s)
    return re.sub(r"[ \t]{2,}", " ", s).strip()


# Ordem de LEITURA das lentes do comitê: as 5 do briefing do domínio primeiro, Setorial (a
# extensão declarada da receita) por último. A receita pede a matriz ao modelo na ordem
# canônica DELA (Setorial na frente), e as células são posicionais — reordenar é decisão de
# exibição, não de dado.
_LENS_ORDER = ("cliente", "crescimento", "viabilidade", "parceria", "regulatoria", "setorial")


def _lens_rank(nome: Any) -> int:
    """Posição de leitura pelo NOME do critério. Casamento por radical sem acento (a última
    letra da chave sai) — "Regulatório" e "Regulatória" caem na mesma lente. Nome fora do
    catálogo vai para o fim."""
    crua = unicodedata.normalize("NFD", str(nome or ""))
    chave = "".join(c for c in crua if not unicodedata.combining(c)).lower()
    for i, lente in enumerate(_LENS_ORDER):
        if lente[:-1] in chave:
            return i
    return len(_LENS_ORDER)


def _committee_order(criterios: Any) -> list[tuple[int, Any]]:
    """(índice original, critério) na ordem de leitura das lentes. O índice viaja junto
    porque a célula da matriz é POSICIONAL: sem ele a nota trocaria de coluna. `sorted` é
    estável, então critério fora do catálogo mantém a posição relativa."""
    if not isinstance(criterios, list):
        return []
    return sorted(
        enumerate(criterios),
        key=lambda par: _lens_rank(par[1].get("nome") if isinstance(par[1], dict) else par[1]),
    )


def _jinja_env(bundle) -> Environment:
    env = Environment(
        loader=DictLoader(bundle.templates),
        undefined=ChainableUndefined,
        autoescape=True,
    )
    env.filters["clean_refs"] = _clean_refs
    env.filters["committee_order"] = _committee_order
    return env


# ── JSON do LLM: extração tolerante + normalização anti-confabulação ─────────

def _loads_lenient(candidate: str) -> dict:
    """json.loads com reparo leve do erro mais comum do LLM: vírgula sobrando
    antes de } ou ] (trailing comma). Não tenta consertar truncamento."""
    try:
        return json.loads(candidate)
    except json.JSONDecodeError:
        return json.loads(re.sub(r",(\s*[}\]])", r"\1", candidate))


def _extract_json(text: str) -> dict:
    """Primeiro objeto JSON balanceado do texto (tolera cercas ``` e prosa)."""
    s = (text or "").strip()
    s = re.sub(r"^```(?:json)?", "", s).strip()
    s = re.sub(r"```$", "", s).strip()
    start = s.find("{")
    if start == -1:
        raise ValueError("sem JSON na resposta da síntese")
    depth = 0
    for i in range(start, len(s)):
        if s[i] == "{":
            depth += 1
        elif s[i] == "}":
            depth -= 1
            if depth == 0:
                return _loads_lenient(s[start : i + 1])
    raise ValueError("JSON não balanceado na resposta da síntese")


def _cap(text: str, max_chars: int) -> str:
    """Trunca pelo fim (o começo de cada fase, onde vem a substância, fica)."""
    text = text or ""
    if len(text) <= max_chars:
        return text
    return text[:max_chars].rstrip() + "\n_(…fase truncada p/ caber na janela da síntese)_"


def _cap_prior(text: str) -> str:
    """Cap do prior pra caber na janela de 8192 tokens do modelo local de síntese:
    cap por seção (## fase) + cap total, mantendo TODAS as fases representadas."""
    parts = re.split(r"(?=\n## )", text or "")
    capped = "".join(_cap(p, config.SYNTH_PRIOR_SECTION_MAX_CHARS) for p in parts)
    return _cap(capped, config.SYNTH_PRIOR_MAX_CHARS)


def _skeleton(example: Any) -> Any:
    """Estrutura do exemplo com folhas zeradas — garante todas as chaves esperadas."""
    if isinstance(example, dict):
        return {k: _skeleton(v) for k, v in example.items()}
    if isinstance(example, list):
        return []
    return None


def _merge(base: Any, over: Any) -> Any:
    """Deep-merge: dict mescla por chave; lista/escalares do `over` substituem."""
    if isinstance(base, dict) and isinstance(over, dict):
        out = dict(base)
        for k, v in over.items():
            out[k] = _merge(base.get(k), v) if k in base else v
        return out
    return over if over is not None else base


# ── coerção: alinhar a injeção do LLM à forma esperada (robustez) ─────────────
# Variações comuns na injeção da síntese: número como string ("80", "80%", "4,5"),
# item único onde se espera lista, linha/bullet 100% vazio. Coerção alinha à forma
# do exemplo SEM inventar (o que não casa vira None → normalizado p/ "não disponível").

# Campos escalares numéricos: viram número de verdade (o Jinja testa `is number` no
# scatter e na barra de score, e compara `rank == 1` no destaque do vencedor;
# string "80"/"1" falharia os testes e o ponto/destaque sumiria).
_NUMERIC_KEYS = {"impacto", "viabilidade", "score", "total", "peso", "rank"}
_NUM_RE = re.compile(r"-?\d+(?:[.,]\d+)?")


def _coerce_num(value: Any) -> Optional[float]:
    """Número, ou string numérica ("80", "80%", "4,5", "nota 3") → número (int quando
    inteiro); senão None. Bool nunca vira número."""
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return value
    if isinstance(value, str):
        m = _NUM_RE.search(value.replace(",", "."))
        if m:
            f = float(m.group())
            return int(f) if f.is_integer() else f
    return None


def _is_empty(value: Any) -> bool:
    """Sem conteúdo de verdade: None, string em branco, ou lista/dict cujas folhas
    são todas vazias. Números e bools contam como preenchidos."""
    if value is None:
        return True
    if isinstance(value, str):
        return not value.strip()
    if isinstance(value, dict):
        return all(_is_empty(v) for v in value.values())
    if isinstance(value, list):
        return all(_is_empty(v) for v in value)
    return False


def _coerce_lista(example: list, value: Any) -> list:
    """Alinha uma lista à forma do `example[0]`.

    ⚠️ Duas regras que parecem detalhe e não são: item único onde se espera lista é
    EMBRULHADO (não descartado); e lista NUMÉRICA posicional preserva os `null`, porque
    ali a posição é a coluna da matriz — só listas de objetos/strings descartam itens
    100% vazios, que são lixo."""
    tmpl = example[0] if example else None
    if isinstance(value, list):
        items = value
    elif _is_empty(value):
        items = []
    else:
        items = [value]
    coerced = [_coerce(tmpl, v) for v in items]
    if isinstance(tmpl, bool) or not isinstance(tmpl, (int, float)):
        coerced = [c for c in coerced if not _is_empty(c)]
    return coerced


def _coerce_bool(value: Any) -> bool:
    """Bool tolerante: o modelo responde tanto `true` quanto "sim"/"verdadeiro"."""
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return value.strip().lower() in ("true", "verdadeiro", "sim", "yes", "1")
    return bool(value)


def _e_eco_do_hint(example: Any, value: Any) -> bool:
    """O modelo copiou a instrução do `example` em vez de produzir conteúdo (ex.:
    "Divergências notáveis…, se houve.").

    ⚠️ Só frases (**≥ 30 chars**) contam: valores curtos tipo enum ("favor", "alto")
    coincidem legitimamente com o exemplo, e tratá-los como eco apagaria conteúdo bom."""
    return (
        isinstance(example, str)
        and isinstance(value, str)
        and len(example.strip()) >= 30
        and value.strip() == example.strip()
    )


def _coerce(example: Any, value: Any, key: Optional[str] = None) -> Any:
    """Alinha o que o LLM injetou (`value`) à forma do `example`. Não inventa.

    É o despacho por tipo; cada forma tem a sua regra acima. Devolver `None` aqui é o
    sinal de "sem fonte" — o `_normalize` o converte em `_MISSING` e registra a
    degradação, que é o que a UI mostra como slot não disponível."""
    if key in _NUMERIC_KEYS:
        return _coerce_num(value)
    if isinstance(example, dict):
        src = value if isinstance(value, dict) else {}
        return {k: _coerce(ex, src.get(k), k) for k, ex in example.items()}
    if isinstance(example, list):
        return _coerce_lista(example, value)
    if isinstance(example, bool):
        return _coerce_bool(value)
    if _e_eco_do_hint(example, value):
        return None
    return value


def _normalize(value: Any, missing: list[str], path: str = "") -> Any:
    """None/"" → _MISSING, registrando o path faltante (sinal de degradação)."""
    if value is None or (isinstance(value, str) and not value.strip()):
        if path:
            missing.append(path)
        return _MISSING
    if isinstance(value, dict):
        return {k: _normalize(v, missing, f"{path}.{k}" if path else k) for k, v in value.items()}
    if isinstance(value, list):
        return [_normalize(v, missing, f"{path}[{i}]") for i, v in enumerate(value)]
    return value


# ── meta derivada em Python (não vem do LLM) ─────────────────────────────────

def _build_meta(squad: Squad, challenge: str, member_names: list[str]) -> dict:
    now = datetime.now(timezone.utc)
    return {
        "squad": squad.name,
        "question": challenge,
        "orchestrator": squad.orchestrator_title,
        "date": f"{now.day} de {_MESES[now.month - 1]} de {now.year}",
        "timestamp": now.strftime("%Y-%m-%d %H:%M UTC"),
        "members": [
            {"name": n, "lens": _LENSES[i] if i < len(_LENSES) else "p6"}
            for i, n in enumerate(member_names)
        ],
    }


# ── prompt da síntese ────────────────────────────────────────────────────────

_SYNTH_SYSTEM = (
    "Você estrutura o entregável final de uma sessão de time. Recebe os registros "
    "das fases e devolve SOMENTE um objeto JSON no formato pedido, em pt-BR. "
    "REGRA ABSOLUTA: preencha cada campo apenas com o que os registros realmente "
    "trazem. Se um campo não tem fonte nos registros (porque a fase faltou ou veio "
    "vazia), use null — NUNCA invente, suponha ou complete de cabeça. Não use "
    "travessão (—) no meio de frases. Responda só o JSON, sem comentários."
)


# Dica de extração por chave de topo (genérico: receitas sem entrada usam o
# default). Empurra a riqueza que a chamada monolítica deixava na mesa: liste
# TODOS os itens das listas, não só um exemplo.
_SECTION_HINTS: dict[str, str] = {
    "decisao": (
        "Extraia TODOS os critérios e TODAS as ideias avaliadas: uma linha por "
        "ideia no ranking e na matriz, com as notas que aparecem nos registros. "
        "Para cada ideia do ranking, dê impacto e viabilidade de 0 a 100 DERIVADOS "
        "das notas/argumentos reais daquela ideia nos registros (impacto = tamanho "
        "do efeito; viabilidade = facilidade de executar). Use números DISTINTOS por "
        "ideia que reflitam os registros; NUNCA copie os valores do exemplo. Se os "
        "registros não derem base para estimar, deixe impacto e viabilidade null. "
        "Na matriz, o `total` de cada ideia É a soma de (nota da célula × peso do "
        "critério) — calcule a partir das células e pesos, não copie o total do "
        "exemplo. Duas ideias DISTINTAS não podem ter células e total IDÊNTICOS: "
        "pontue cada uma pela sua própria evidência."
    ),
    "bastidores": (
        "Em listas por participante (ex.: ideias_por_participante, posicoes_iniciais), "
        "inclua CADA participante e TUDO que ele trouxe nos registros. Em "
        "ideias_por_participante, liste APENAS as ideias concretas (descrições de "
        "solução) que cada lente GEROU na fase de divergência — NUNCA títulos de fase "
        "ou de tarefa como 'Crítica por Pares', 'Ranking de Conceitos', 'Planejar o "
        "Teste', 'Critérios-Guia' ou 'Mapeamento de…' (isso é nome de etapa, não "
        "ideia). Em critica_por_participante, inclua a crítica mais afiada de cada "
        "lente que criticou (em especial o avaliador crítico), atribuída pelo nome "
        "dela; se os registros não atribuem crítica a ninguém, deixe a lista vazia."
    ),
    "plano": (
        "Liste todos os responsáveis (por papel/função, nunca pessoas inventadas; "
        "distintos de 'com quem testar'), recursos e riscos citados nos registros. "
        "hipotese_central é a HIPÓTESE FALSIFICÁVEL a testar, no formato 'Acreditamos "
        "que [ação] para [grupo] vai gerar [resultado mensurável]; saberemos que "
        "erramos se [sinal/limiar]', DISTINTA de o_que_medir (que é a métrica/sinal). "
        "Escreva a hipótese real que os registros trazem; NUNCA repita o texto do "
        "exemplo nem deixe a métrica de o_que_medir no lugar dela."
    ),
    "sintese": "Seja concreto e específico ao caso; corte platitude.",
    "veredito": "Seja específico ao caso; preserve o racional e a dissidência reais.",
    "stakeholders": "Inclua TODOS os stakeholders citados, um por item.",
    # decision-council
    "mapa_posicoes": (
        "Para cada conselheiro/lente, a posição (favor, contra ou dividido) em cada "
        "aspecto-chave e a posição geral, a partir das análises independentes e do peer "
        "review. Use só os aspectos que de fato apareceram nos registros."
    ),
    # structured-debate
    "papeis": (
        "Extraia os NOMES de quem fez cada papel: proponente, oponente e mediador, "
        "a partir dos registros das rodadas. Não invente nomes."
    ),
    "tese": (
        "Diga se a tese foi sustentada, refutada ou parcial e qual argumento decidiu o "
        "veredito, conforme o mediador concluiu. resultado é um destes: sustentada, "
        "refutada, parcial."
    ),
    "argumentos": (
        "Liste os argumentos que SOBREVIVERAM ao ataque e os que CAÍRAM (um por item), "
        "com as ressalvas do veredito, a partir do registro do debate."
    ),
    "debate": (
        "Resuma cada turno (defesa, contestacao, replica, mediacao) fiel ao que foi dito; "
        "replica null quando não houve um terceiro turno."
    ),
    # synthetic-focus-group
    "mapa_convergencia": (
        "Liste as áreas de acordo e os pontos de tensão que persistiram (um por item), "
        "a partir das rodadas de negociação."
    ),
    # opportunity-committee
    "brief": (
        "O brief nasce do enquadramento e da leitura setorial. desafio_qualificado é o "
        "desafio REESCRITO com precisão após a leitura, não a pergunta original. "
        "contexto_de_mercado sintetiza players, movimentos competitivos e o contexto "
        "regulatório que os registros citam. Em criterios_sucesso e restricoes_criticas, "
        "liste TODOS os critérios e restrições que os registros trazem (inclusive os do "
        "briefing e de ajustes do facilitador), um por item; sem fonte, listas vazias."
    ),
    "conceitos": (
        "Um item por conceito clusterizado/priorizado nos registros, na ordem do ranking "
        "(rank 1 = vencedor; score da matriz de priorização). descricao e justificativa "
        "vêm do texto real daquele conceito. maturidade usa exatamente um destes valores, "
        "conforme a avaliação de refinamento: exploratório, validável ou pronto para "
        "piloto. sizing usa a estimativa E a premissa central citadas nos registros, "
        "NUNCA números sem fonte. proximo_passo é a ação concreta citada para aquele "
        "conceito. Campo sem fonte nos registros fica null."
    ),
    "riscos": (
        "Uma linha em por_conceito para CADA conceito avaliado no refinamento e na "
        "priorização, com o risco regulatório e o de mercado mais críticos DAQUELE "
        "conceito (concretos e específicos, nunca genéricos). tecnico só quando os "
        "registros citam risco técnico/operacional; nivel é alto, medio ou baixo conforme "
        "a avaliação; mitigacao usa a mitigação real ('isso seria mitigado se…'). Em "
        "premissas_criticas, liste TODAS as premissas declaradas pelos agentes nos "
        "registros (em substituição a dado ausente), uma por item."
    ),
    "recomendacao": (
        "principal é a recomendação executiva em UMA frase (onde investir esforço e "
        "capital agora), coerente com o ranking e com a confirmação do facilitador; "
        "racional resume o argumento real que a sustenta. Em recomendados e descartados, "
        "aloque cada conceito avaliado em exatamente um dos dois grupos, com "
        "condicao/motivo específicos daquele conceito. proximos_passos: até 4 ações "
        "concretas citadas nos registros, uma por item."
    ),
}

# Hint de `bastidores` do opportunity-committee: o schema dessa receita tem campos
# próprios (leitura_setorial, voz_cliente…) e o hint genérico de `bastidores` acima
# (ideias_por_participante etc.) instruiria campos que NÃO existem aqui — instrução
# ativa que confunde o modelo local. Selecionado por forma em _hint_for.
_HINT_BASTIDORES_COMITE = (
    "Cada campo resume UMA fase da sessão: leitura_setorial (contexto competitivo e "
    "regulatório da leitura do setor), voz_cliente (grupos-alvo e dores), "
    "inventario_conceitos (o que cada lente gerou na divergência), pressao (crítica "
    "anonimizada sobre os conceitos), viabilidade (sizing e modelos avaliados). Resuma "
    "fiel ao que cada fase produziu, preservando os pontos mais específicos; campo sem "
    "fase correspondente nos registros fica null."
)


def _hint_for(key: str, schema: Any) -> str:
    """Hint da seção, sensível à forma: chaves compartilhadas entre receitas com
    schemas diferentes (bastidores) escolhem o hint pelo subcampo discriminante."""
    if key == "bastidores" and isinstance(schema, dict) and "leitura_setorial" in schema:
        return _HINT_BASTIDORES_COMITE
    return _SECTION_HINTS.get(key, "")


def _section_prompt(
    challenge: str, fragment: dict, prior: str, members: Optional[list[str]] = None
) -> str:
    keys = list(fragment)
    hint = " ".join(h for k in keys if (h := _hint_for(k, fragment[k]))).strip()
    # Nomes reais das lentes: sem isto o modelo ecoa o placeholder do exemplo
    # ("Nome do participante 1") nos campos de autoria (ideias/crítica por
    # participante). Passar os nomes reais + a proibição do placeholder corrige
    # mesmo em modelos fracos.
    members_line = ""
    if members:
        members_line = (
            " Participantes (lentes) reais desta sessão, nesta ordem: "
            f"{', '.join(members)}. Nos campos de nome/autor (ex.: ideias_por_participante, "
            "critica_por_participante), use EXATAMENTE estes nomes reais — NUNCA rótulos "
            "genéricos como 'Nome do participante 1'."
        )
    return (
        f'Desafio: "{challenge}".\n\n'
        f"Você preenche UMA parte do entregável final: {', '.join(keys)}. "
        f"{hint}{members_line}\n\n"
        f"Registros das fases (única fonte de verdade):\n{prior or '(nenhum)'}\n\n"
        "Devolva SOMENTE um objeto JSON com EXATAMENTE estas chaves e tipos (o "
        "conteúdo abaixo é ilustrativo; substitua pelo que os registros trazem, ou "
        "null se faltar; em listas, inclua TODOS os itens, não só um exemplo):\n"
        f"{json.dumps(fragment, ensure_ascii=False, indent=2)}"
    )


def _pick_fragment(parsed: Any, fragment: dict) -> dict:
    """Extrai do `parsed` só as chaves de topo pedidas. Tolera o modelo devolver
    o miolo de uma seção única sem a chave de topo (embrulha só se as chaves
    batem com o schema, pra não aceitar um objeto alheio)."""
    if not isinstance(parsed, dict):
        return {}
    picked = {k: parsed[k] for k in fragment if k in parsed}
    if picked:
        return picked
    if len(fragment) == 1:
        (key, schema), = fragment.items()
        if isinstance(schema, dict) and parsed and set(parsed) & set(schema):
            return {key: parsed}
    return {}


def _structure_fragment(
    synth_provider: LLMProvider, challenge: str, fragment: dict, prior: str,
    members: Optional[list[str]] = None, trace=None,
) -> dict:
    """Estrutura UM fragmento (uma ou mais chaves de topo) a partir do prior.
    Retorna só as chaves pedidas, ou {} se falhou após as tentativas — falha
    isolada, nunca derruba as outras seções."""
    prompt = _section_prompt(challenge, fragment, prior, members=members)
    keys = list(fragment)
    tracer = trace or NULL_TRACE
    for attempt in range(_SYNTH_RETRIES + 1):
        # Uma tentativa = uma chamada de LLM = um registro. Retentar uma seção custa
        # tempo real, e agrupar as tentativas num registro só esconderia esse custo.
        with tracer.call(
            "synth-fragment", phase_id=PHASE_DELIVERABLE, phase_name="Entregável",
            primitive="deliverable", agent_name=",".join(keys),
            round_name=f"tentativa {attempt + 1}" if attempt else None,
            provider=synth_provider.provider_name,
            model=getattr(synth_provider, "model", None),
        ) as rec:
            rec.prompt_chars = len(_SYNTH_SYSTEM) + len(prompt)
            try:
                raw = synth_provider.complete(_SYNTH_SYSTEM, prompt, on_usage=rec.on_usage)
                rec.response_chars = len(raw)
                picked = _pick_fragment(_extract_json(raw), fragment)
            except Exception as exc:  # JSON inválido / LLM falhou → tenta de novo
                logger.warning(
                    "estruturação de %s falhou (tentativa %d/%d): %s",
                    keys, attempt + 1, _SYNTH_RETRIES + 1, exc,
                )
                rec.fail(exc)
                continue
            if not picked:
                # Respondeu, mas sem as chaves pedidas: a chamada não falhou, o conteúdo
                # é que não serviu. Marcar como falha aqui deixa isso visível no painel
                # de degradação do histórico em vez de virar uma tentativa "ok" muda.
                rec.fail(ValueError(f"resposta sem as chaves {keys}"))
        if picked:
            return picked
    return {}


# Foco por seção: primitivas das fases que alimentam cada chave de topo. Mandar só
# essas fases (em vez do prior inteiro) deixa o prompt menor e MUITO mais preciso no
# numérico — empiricamente, o glm4 local preenche a matriz inteira só com as fases
# da decisão, enquanto com o prior cheio só pontua a vencedora. Seção sem entrada
# (ou sem fase casando) cai no prior completo.
_SECTION_SOURCES: dict[str, tuple[str, ...]] = {
    "decisao": ("parallel-diverge", "converge-cluster", "converge-decision-matrix"),
    # opportunity-committee: cada seção lê só as fases que a alimentam (prompt menor e
    # mais preciso no modelo local). Chaves exclusivas dessa receita — sem colisão.
    "brief": ("frame-challenge", "parallel-inquiry"),
    "conceitos": ("converge-cluster", "anonymous-peer-review", "converge-decision-matrix"),
    "riscos": ("parallel-inquiry", "anonymous-peer-review", "converge-decision-matrix"),
    "recomendacao": ("converge-decision-matrix", "synthesis"),
}


def _focused_prior(fragment: dict, artifacts: list[PhaseArtifact], full_capped: str) -> str:
    """Prior só das fases que alimentam as seções do fragmento (foco → prompt menor
    e mais preciso). Sem mapeamento ou sem fase casando, devolve o prior completo."""
    prims = {p for k in fragment for p in _SECTION_SOURCES.get(k, ())}
    if not prims:
        return full_capped
    parts = [f"\n\n## {a.name}\n{a.text}" for a in artifacts if a.primitive in prims]
    # Cap só no TOTAL (não por fase): o subconjunto focado já é pequeno e cabe na
    # janela; truncar cada fase aqui cortaria as ideias e o modelo só pontuaria a
    # vencedora. Mantém cada fase selecionada inteira até o teto total.
    return _cap("".join(parts), config.SYNTH_PRIOR_MAX_CHARS) or full_capped


# ── builder ──────────────────────────────────────────────────────────────────

def _estruturar_secoes(
    fragments: list[dict], example: Any, *,
    synth_provider: LLMProvider, challenge: str, artifacts: list[PhaseArtifact],
    capped_prior: str, member_names: list[str], trace,
) -> tuple[Any, int]:
    """Estrutura cada seção numa chamada focada e devolve `(análise, nº de seções ok)`.

    ⚠️ O paralelismo NÃO é otimização gratuita: seções são chaves de topo disjuntas, e
    fragmento pequeno é o que faz o modelo local acertar o JSON com muito mais frequência
    E extrair mais de cada fase. Com Ollama (1 modelo) as chamadas só enfileiram, sem
    prejuízo. `tests/test_trace_parallel_ratio.py` mede essa razão — não trocar o
    `ThreadPoolExecutor` por laço sequencial.

    Falha isolada: uma seção que não parseia fica "não disponível" SÓ nela; o entregável
    só colapsa se TODAS falharem (antes, um único JSON ruim derrubava tudo)."""
    analysis = _skeleton(example)
    if not fragments:
        return analysis, 0

    with ThreadPoolExecutor(max_workers=min(4, len(fragments))) as ex:
        results = list(
            ex.map(
                lambda f: _structure_fragment(
                    synth_provider, challenge, f,
                    _focused_prior(f, artifacts, capped_prior), members=member_names,
                    trace=trace,
                ),
                fragments,
            )
        )

    structured = 0
    for frag in results:
        if frag:
            analysis = _merge(analysis, frag)
            structured += 1
    return analysis, structured


def _renderizar(bundle, context: dict, rel: str) -> Optional[str]:
    """Render do template Jinja. `None` = falhou, e o chamador degrada para o markdown —
    a única degradação silenciosa aceita aqui, porque o readout é o último passo de uma
    sessão que já gastou dezenas de chamadas de LLM."""
    try:
        env = _jinja_env(bundle)
        return env.get_template(bundle.entry).render(**context)
    except Exception as exc:
        logger.warning("render do template falhou (%s): %s", rel, exc)
        return None


def build_deliverable(
    *,
    recipe: Recipe,
    squad: Squad,
    challenge: str,
    member_names: list[str],
    prior: str,
    artifacts: list[PhaseArtifact],
    synth_provider: LLMProvider,
    visual: Optional[VisualBundle],
    verification: Optional[dict] = None,
    trace=None,
) -> Optional[Deliverable]:
    """Constrói o entregável final. Retorna None se a receita não tem template
    (o chamador cai no fallback markdown).

    `visual` é o template do readout + partials, JÁ CARREGADO. Antes esta função ia ao
    banco buscá-lo (`loader.load_visual_bundle`) — uma travessia `db_call` no fim de
    cada sessão, dentro da thread do worker. Agora vem do `RunBundle`, carregado junto
    com o resto do corpus numa leitura só. `None` continua significando "sem template":
    o chamador degrada para o markdown, que é a única degradação silenciosa aceita aqui
    (o readout é o último passo de uma sessão que já gastou dezenas de chamadas de LLM).

    `verification` (opcional) é o veredito do quality-gate, computado ANTES da
    renderização: entra no contexto Jinja (templates que o renderizam mostram o
    selo no HTML exportado) e no `data` que a UI nativa consome."""
    rel = recipe.readout_template
    if not rel:
        return None

    panel_ok = sum(a.contributors_ok for a in artifacts)
    panel_total = sum(a.contributors_total for a in artifacts)

    bundle = visual
    if bundle is None:
        logger.warning("template do readout não encontrado no corpus: %s", rel)
        return None

    example = bundle.context_schema or {}
    meta = _build_meta(squad, challenge, member_names)
    missing: list[str] = []

    # Estruturação POR SEÇÃO: cada chave de topo do exemplo (sintese, decisao,
    # bastidores, plano…) vira uma chamada focada — fragmento pequeno, o modelo
    # local acerta o JSON com muito mais frequência E extrai mais de cada fase.
    # Os escalares de topo (título, hmw) vão juntos numa só. Falha isolada: uma
    # seção que não parseia fica "não disponível" SÓ nela; o entregável só
    # colapsa se TODAS falharem (antes, um único JSON ruim derrubava tudo).
    fragments: list[dict] = [{k: v} for k, v in example.items() if isinstance(v, (dict, list))]
    scalars = {k: v for k, v in example.items() if not isinstance(v, (dict, list))}
    if scalars:
        fragments.append(scalars)

    # O modelo local tem janela de 8192 tokens: o prior completo de uma sessão
    # longa estoura (erro 400) e zerava o entregável. Capa por seção + total.
    capped_prior = _cap_prior(prior)

    analysis, structured = _estruturar_secoes(
        fragments, example,
        synth_provider=synth_provider, challenge=challenge, artifacts=artifacts,
        capped_prior=capped_prior, member_names=member_names, trace=trace,
    )

    # Falha de estruturação = NENHUMA seção veio (não mais "qualquer seção").
    synth_failed = bool(fragments) and structured == 0
    if synth_failed:
        logger.warning("estruturação do entregável falhou: todas as %d seções caíram", len(fragments))
    # Coerção: alinha a injeção do LLM à forma do exemplo (número-como-string, item
    # único→lista, descarta linha vazia) antes de normalizar os campos sem fonte.
    analysis = _coerce(example, analysis)
    analysis = _normalize(analysis, missing)

    context = {"meta": meta, **analysis}
    # Veredito do quality-gate: já estruturado (Verdict.model_dump), não passa pela
    # normalização anti-confabulação — ok=False é o sinal de indisponível.
    if verification is not None:
        context["verificacao"] = verification

    html = _renderizar(bundle, context, rel)
    if html is None:
        return None

    # Degradação = painel incompleto (membros que caíram), falha de estruturação,
    # OU um passo de orquestração que caiu (frame/síntese/consolidação/round-robin
    # com phase_ok=False) — senão um readout com prosa de erro passaria como pleno.
    # Slots nulos (ex.: dissent ausente) são legítimos e NÃO contam como degradação.
    phase_failed = any(not a.phase_ok for a in artifacts)
    degraded = synth_failed or phase_failed or (panel_total > 0 and panel_ok < panel_total)
    return Deliverable(
        html=html,
        degraded=degraded,
        panel_ok=panel_ok,
        panel_total=panel_total,
        missing_slots=missing,
        data=context,
    )
