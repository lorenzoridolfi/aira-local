"""
Deliverable — entregável final estruturado (navegável, HTML).

A fase de síntese deixa de ser markdown livre. O provider de síntese (local,
robusto) lê SÓ as fases validadas e emite um JSON com os campos analíticos do
entregável. O Python:
  1. mescla esse JSON com a meta (data, time, pergunta, membros);
  2. normaliza campos sem fonte para "não disponível" (anti-confabulação — nunca
     inventa quando uma fase caiu);
  3. renderiza o template Jinja da receita (do skill) → HTML.

Genérico: serve qualquer receita que declare `readout-template` + um exemplo de
contexto companheiro (`<template>.context.json`). Nunca quebra: em erro de
estruturação, cai num HTML de fallback com a prosa crua.
"""

from __future__ import annotations

import hashlib
import inspect
import json
import logging
import os
import re
import time
import unicodedata
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from functools import partial
from datetime import datetime, timezone
from typing import Any

from jinja2 import ChainableUndefined, Environment, FileSystemLoader

from v2 import config
from v2.engine import audit, dossier, timing
from v2.engine.models import Deliverable, PhaseArtifact, Recipe, Squad
from llm.provider import NO_DASH_RULE, LLMProvider, medindo, raise_if_terminal
from llm.usage import OP_SYNTHESIS, UsageIdentity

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

# Env Jinja por searchpath (o diretório do template). O FileSystemLoader resolve
# {% include %}/{% import %} dos partials compartilhados (_readout-base.css, _readout.html)
# vizinhos ao template — base de componentes/variáveis reutilizáveis dos readouts.
_jinja_envs: dict[str, Environment] = {}

# Higiene de proveniência NO RENDER, nunca no dado: o deliverable_data preserva
# as tags [fonte:…]/[premissa:…] (o quality-gate usa a trilha para grounding e a
# receita manda a síntese preservá-las). Para o leitor, porém, "[fonte:
# setor-financeiro/x.md]" é caminho interno com cara de debug — o filtro remove
# a fonte e converte a premissa em parêntese de prosa. Aplicado por template,
# nos slots de prosa (o comitê usa; os demais podem aderir).
# _FONTE_CLEAN_RE, não _FONTE_TAG_RE: aquele nome pertence à régua de fonte
# (mais abaixo), que captura o CONTEÚDO da tag. Este apaga a tag inteira com o
# espaço à esquerda — a mesma regex do cleanRefs do front (lib/readout.ts).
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
    if not isinstance(value, str):
        return value
    s = _FONTE_CLEAN_RE.sub("", value)
    s = _PREMISSA_TAG_RE.sub(lambda m: f"(premissa: {m.group(1).strip()})", s)
    s = _ESPACO_ORFAO_RE.sub(r"\1", s)
    return re.sub(r"[ \t]{2,}", " ", s).strip()


# Ordem de LEITURA das lentes do comitê de oportunidades: as 5 do briefing do
# domínio primeiro, Setorial (a extensão declarada da receita) por último. A
# receita pede a matriz ao modelo na ordem canônica DELA (Setorial na frente),
# e as células são posicionais — reordenar é decisão de exibição, não de dado.
# Espelha COMMITTEE_LENS_ORDER do front (frontend/.../lib/readout.ts): as duas
# superfícies divergirem na ordem das colunas seria defeito de leitura.
_LENS_ORDER = ("cliente", "crescimento", "viabilidade", "parceria", "regulatoria", "setorial")


def _lens_rank(nome: Any) -> int:
    """Posição de leitura pelo NOME do critério. Casamento por radical sem
    acento (a última letra da chave sai) — "Regulatório" e "Regulatória" caem na
    mesma lente. Nome fora do catálogo vai para o fim."""
    crua = unicodedata.normalize("NFD", str(nome or ""))
    chave = "".join(c for c in crua if not unicodedata.combining(c)).lower()
    for i, lente in enumerate(_LENS_ORDER):
        if lente[:-1] in chave:
            return i
    return len(_LENS_ORDER)


def _committee_order(criterios: Any) -> list[tuple[int, Any]]:
    """(índice original, critério) na ordem de leitura das lentes. O índice
    viaja junto porque a célula da matriz é POSICIONAL: sem ele a nota trocaria
    de coluna. `sorted` é estável, então critério fora do catálogo mantém a
    posição relativa."""
    if not isinstance(criterios, list):
        return []
    return sorted(
        enumerate(criterios),
        key=lambda par: _lens_rank(par[1].get("nome") if isinstance(par[1], dict) else par[1]),
    )


def _jinja_env(searchpath: str) -> Environment:
    env = _jinja_envs.get(searchpath)
    if env is None:
        env = Environment(
            loader=FileSystemLoader(searchpath),
            undefined=ChainableUndefined,
            # O contexto vem do JSON da síntese, que carrega texto do LLM e, por
            # tabela, o desafio escrito pelo usuário: conteúdo não confiável indo
            # para HTML. Sem escape, um `<script>` no desafio atravessa até o
            # entregável (S5247 / bandit B701). Ligar é seguro aqui porque nenhum
            # template usa `|safe` e o Python não monta HTML no contexto — medido
            # renderizando os 7 readouts com e sem: a saída só muda onde o escape
            # atua (`P&L` → `P&amp;L`), sem perder marcação.
            autoescape=True,
        )
        env.filters["clean_refs"] = _clean_refs
        env.filters["committee_order"] = _committee_order
        _jinja_envs[searchpath] = env
    return env


# ── arquivos do skill ────────────────────────────────────────────────────────

def _skill_path(rel: str) -> str:
    return os.path.join(config.CREW_SKILL_DIR, *rel.split("/"))


def _load_context_example(rel: str) -> dict | None:
    """Companheiro do template: readout-x.html → readout-x.context.json."""
    path = _skill_path(re.sub(r"\.html$", ".context.json", rel))
    if not os.path.exists(path):
        return None
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def _fontes_do_disco() -> set[str]:
    """Todo arquivo de dossiê existente, nas duas formas citáveis.

    Alimenta a régua de fonte (`_fonte_defect`): distingue 'existe mas não foi
    injetada neste spawn' de 'não existe em dossiê nenhum'. Fail-soft: disco
    ausente/inacessível vira conjunto vazio, nunca exceção.
    """
    out: set[str] = set()
    base = os.path.join(config.CREW_SKILL_DIR, "library", "knowledge", "dossiers")
    try:
        for slug in os.listdir(base):
            d = os.path.join(base, slug)
            if not os.path.isdir(d):
                continue
            for fn in os.listdir(d):
                if fn.endswith(".md"):
                    out.add(fn)
                    out.add(f"{slug}/{fn}")
    except OSError:
        return set()
    return out


# ── JSON do LLM: extração tolerante + normalização anti-confabulação ─────────

def _loads_lenient(candidate: str) -> dict:
    """json.loads com reparo leve do erro mais comum do LLM: vírgula sobrando
    antes de } ou ] (trailing comma). Não tenta consertar truncamento."""
    try:
        return json.loads(candidate)
    except json.JSONDecodeError:
        return json.loads(re.sub(r",(\s*[}\]])", r"\1", candidate))


def _fim_do_objeto(s: str, start: int) -> int | None:
    """Índice da chave que FECHA o objeto aberto em `start`, ou None se não fecha.

    A varredura ignora o que está dentro de string, e é isso que a torna correta:
    o juiz CITA trechos do entregável, que já é `json.dumps`, então o texto vem
    cheio de chaves. Contá-las quebrava dos dois lados — `{` sem par levava a
    "JSON não balanceado" (2 de 8 sondagens), e `}` sem par devolvia uma fatia
    TRUNCADA, que é o risco maior: bastaria o JSON seguir válido depois do corte
    para o motor aceitar meia resposta.
    """
    profundidade = 0
    na_string = False
    escapado = False
    for i in range(start, len(s)):
        c = s[i]
        if escapado:
            # Consome o char escapado sem interpretá-lo. `\\"` dentro de uma
            # citação é exatamente o que aparece quando o juiz cita um trecho do
            # entregável, que já é JSON.
            escapado = False
        elif c == "\\":
            escapado = True
        elif c == '"':
            na_string = not na_string
        elif na_string:
            continue
        elif c == "{":
            profundidade += 1
        elif c == "}":
            profundidade -= 1
            if profundidade == 0:
                return i
    return None


def _extract_json(text: str) -> dict:
    """Primeiro objeto JSON balanceado do texto (tolera cercas ``` e prosa).

    A varredura de chaves ignorava STRING: todo `{` e `}` dentro de um valor
    mexia na profundidade. Com `strict: true` a API garante JSON válido, e mesmo
    assim o parser recusava — porque o juiz CITA trechos do entregável, e o
    entregável que ele recebe é `_projection`, que é `json.dumps`. O texto citado
    vem cheio de chaves, e uma citação cortada no meio traz uma sem par.

    Os dois lados quebravam, e o segundo é pior:
      · `{` sem par → a profundidade nunca volta a zero → `ValueError: JSON não
        balanceado`. É o erro que apareceu em 2 de 8 sondagens (25%), sempre
        numa sessão diferente — intermitente porque depende de o juiz ter citado
        uma chave ou não;
      · `}` sem par → a profundidade chega a zero CEDO e a função devolve uma
        fatia truncada, que estoura no `_loads_lenient` com outra mensagem. O
        recorte silencioso é o risco maior: bastaria o JSON continuar válido
        depois do corte para o motor aceitar meia resposta.

    Custo real, medido: a produção roda o gate com `samples=1`
    (`runner.py:1117`, `qg.samples=1` nos dois squads no ar) e o laço de amostra
    não tem retentativa — uma perda dessas devolve `Verdict(ok=False)` e a sessão
    sai com `veredito: "não disponível"`. Verificação que NÃO aconteceu, gravada
    onde se lê um selo. O A/B do juiz mediu 4 de 12 assim.

    Duas mudanças. Primeiro `json.loads` na resposta INTEIRA: no caminho
    estruturado a resposta É o objeto, e a varredura nunca deveria ter sido o
    caminho principal. Depois, o fallback de prosa passa a pular strings — quem
    responde com JSON embrulhado em texto tinha o mesmo defeito e ninguém
    olhava.
    """
    s = (text or "").strip()
    s = re.sub(r"^```(?:json)?", "", s).strip()
    s = re.sub(r"```$", "", s).strip()
    # Caminho estruturado: a resposta inteira é o objeto. Tentar isto primeiro
    # torna o parser imune a qualquer coisa que o modelo tenha escrito DENTRO de
    # uma string, que é a classe inteira do defeito.
    if s.startswith("{"):
        try:
            return _loads_lenient(s)
        except ValueError:  # json.JSONDecodeError DERIVA de ValueError
            pass  # cai na varredura: pode ser JSON seguido de prosa
    start = s.find("{")
    if start == -1:
        raise ValueError("sem JSON na resposta da síntese")
    fim = _fim_do_objeto(s, start)
    if fim is None:
        raise ValueError("JSON não balanceado na resposta da síntese")
    return _loads_lenient(s[start:fim + 1])


def _cap(text: str, max_chars: int) -> str:
    """Trunca pelo fim (o começo de cada fase, onde vem a substância, fica)."""
    text = text or ""
    if len(text) <= max_chars:
        return text
    return text[:max_chars].rstrip() + "\n[…]"


def _cap_prior(text: str, secoes: list[str] | None = None) -> str:
    """Cap do prior: por seção + total, mantendo TODAS as fases representadas.

    `secoes` são os cabeçalhos REAIS (os nomes das fases). Sem eles a separação
    volta ao heurístico `\\n## `, e aí a promessa do parágrafo acima é falsa: o
    texto de cada artefato traz os próprios `## ` dentro (`## Resumo`,
    `## Por lente`, `## Registro das contribuições`), então o split devolve 51
    pedaços para 7 fases, nenhum chega perto do teto de seção, e o único corte
    que sobra é o TOTAL — que apara pelo fim e apaga a última fase inteira em
    vez de apertar todas por igual.

    O projeto já pagou por esse erro uma vez, no outro lado do motor:
    `runner._briefing` reparseava o prior atrás da primeira seção `## `, casava
    no primeiro heading INTERNO, e o bloco "Briefing da sessão" de toda
    consolidação saía com 24 chars (medido em 23f3e8d41b47). A correção lá foi
    parar de reparsear e usar o valor estruturado; aqui é a mesma coisa —
    `build_deliverable` já recebe `artifacts`, os nomes das fases estão à mão.

    Hoje o corte total não dispara em nenhuma das 104 sessões gravadas, então
    isto é armadilha desarmada, não bug consertado. O teto vem do perfil de
    provider (`switch-provider.ps1`): 24.000 chars no local, 120.000 no cloud.
    """
    text = text or ""
    alt = "|".join(re.escape(s) for s in (secoes or []) if s)
    if alt:
        # Fronteira exata: `\n## <nome da fase>\n`, como `_compose_prior` escreve.
        parts = re.split(rf"(?=\n## (?:{alt})\r?\n)", text)
    else:
        parts = re.split(r"(?=\n## )", text)

    capped = [_cap(p, config.SYNTH_PRIOR_SECTION_MAX_CHARS) for p in parts]
    # Fatia justa, e só quando precisa. Cortar cada fase no teto de seção não
    # garante o total: com 7 fases e o perfil local (5.000 por seção, 24.000 no
    # todo) a soma passa, e aí quem apara é o corte total — que apara pelo FIM e
    # apaga as últimas fases inteiras. Redistribuir mantém todas representadas,
    # que é o que o docstring promete.
    #
    # É a mesma decisão que `runner._join_contribs` já tinha tomado do outro
    # lado ("o cap por contribuição é uma FATIA da janela, não um número fixo"),
    # com o sinal invertido porque o problema aqui é o oposto: lá se
    # desperdiçava janela, aqui se perdia a cauda.
    #
    # Só com `secoes`: no caminho heurístico os pedaços não são fases (o split
    # casa nos `##` internos dos artefatos) e dividir por 51 esfarelaria tudo.
    if alt and len(capped) > 1:
        total = sum(len(c) for c in capped)
        if total > config.SYNTH_PRIOR_MAX_CHARS:
            fatia = max(1, config.SYNTH_PRIOR_MAX_CHARS // len(capped))
            capped = [_cap(c, fatia) for c in capped]
    # O corte total permanece como rede.
    return _cap("".join(capped), config.SYNTH_PRIOR_MAX_CHARS)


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


def _coerce_num(value: Any) -> float | None:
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


def _coerce_lista(tmpl: Any, value: Any) -> list:
    """Item único onde se espera lista é embrulhado, não descartado.

    Lista numérica POSICIONAL (as células da matriz) preserva nulos — ali a
    posição é a coluna, e descartar um nulo desalinharia a linha inteira. Listas
    de objetos ou de strings descartam item 100% vazio, que é lixo.
    """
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
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return value.strip().lower() in ("true", "verdadeiro", "sim", "yes", "1")
    return bool(value)


def _e_eco_do_hint(example: str, value: Any) -> bool:
    """O modelo copiou a instrução do exemplo em vez de produzir conteúdo.

    Só FRASES (≥30 chars) contam: valor curto tipo enum ("favor", "alto")
    coincide legitimamente com o exemplo.
    """
    return (
        isinstance(value, str)
        and len(example.strip()) >= 30
        and value.strip() == example.strip()
    )


def _coerce_folha_de_prosa(example: str, value: Any) -> Any:
    """Folha de texto: descarta o que não é texto, e o eco do hint.

    Folha de prosa recebendo não-string (int, dict, lista…) é lixo estrutural do
    LLM — visto em sessão real: `bastidores.viabilidade = 6000000` impresso sob o
    título "Análise de viabilidade". Virar `None` (e depois `_MISSING`) é o
    caminho honesto; atravessar verbatim até o template não é.
    """
    if value is not None and not isinstance(value, str):
        return None
    if _e_eco_do_hint(example, value):
        return None
    return value


def _coerce(example: Any, value: Any, key: str | None = None) -> Any:
    """Alinha o que o LLM injetou (`value`) à forma do `example`. Não inventa."""
    # O atalho por chave só vale quando o exemplo não diz o contrário: a MESMA
    # chave é numérica num bloco e prosa noutro (ranking[].viabilidade é número
    # do scatter; bastidores.viabilidade é resumo de fase). Sem o teste do
    # exemplo, um 6000000 do LLM atravessava como "número válido" para dentro
    # de um campo de texto (visto em sessão real do comitê).
    if key in _NUMERIC_KEYS and not isinstance(example, str):
        return _coerce_num(value)
    if isinstance(example, dict):
        src = value if isinstance(value, dict) else {}
        return {k: _coerce(ex, src.get(k), k) for k, ex in example.items()}
    if isinstance(example, list):
        return _coerce_lista(example[0] if example else None, value)
    if isinstance(example, bool):
        return _coerce_bool(value)
    # Folha numérica no exemplo → número de verdade, qualquer que seja a chave
    # (V1.8: conceitos[].esforco e lentes{setorial…regulatoria} são numéricos no
    # schema do opportunity, mas "esforco" é enum de TEXTO nas ações da crise —
    # por isso a coerção olha o exemplo, não um set global de chaves).
    if isinstance(example, (int, float)):
        return _coerce_num(value)
    if isinstance(example, str):
        return _coerce_folha_de_prosa(example, value)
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


# ── campo opcional × campo obrigatório ───────────────────────────────────────
# `_normalize` marca como faltante TODO campo vazio, sem saber que parte do
# contrato é condicional. Dois campos do comitê dizem "se houver" no próprio
# schema, e vazio neles é a resposta CERTA:
#
#   recomendacao.recomendados[].condicao  (só quando o investimento tem trava)
#   recomendacao.plano_de_acao[].parceiro (só quando a ação envolve terceiro)
#
# Não é purismo de contagem: `missing_slots` é a camada 1 da régua de aceite
# (`tools/ab_entregavel.py`), e no A/B de modelo de 2026-08-11 um campo
# condicional SOZINHO produziu separação limpa onde não havia — o modelo barato
# deixava em branco (correto) e o caro preenchia com prosa, então a régua media
# instrução-seguida e chamava de conteúdo. O falso positivo está no log de
# `add83612419d`, em dois `plano_de_acao[].parceiro`. O terceiro campo daquela
# medição, `decisao.nota_discrepancias`, não está mais nesta lista porque saiu
# do contrato inteiro no mesmo dia: `_reconcile_decisao` alinha o score do
# ranking ao total da matriz ANTES do render, então "há divergência entre score
# e ranking?" é pergunta sem resposta possível — o campo só podia dizer "nenhuma"
# ou confabular, e confabulava.
#
# A marca é uma LISTA em `_opcionais` no `.context.json`, não a prosa "se
# houver" do próprio campo: medida sobre os 6 templates, casar prosa erra nos
# dois sentidos — "com responsável se houver" marcaria `primeira_acao` inteira
# (o "se houver" qualifica o responsável, não o campo) e "se houver, ou 'não
# aplicável'" não casaria com `parceiro`, que É opcional. Prosa continua sendo
# o que o MODELO lê; a lista é o que o código lê.
_OPCIONAIS = "_opcionais"


def _e_opcional(path: str, opcionais: frozenset[str]) -> bool:
    """`recomendacao.plano_de_acao[2].parceiro` casa com o padrão sem índice."""
    return re.sub(r"\[\d+\]", "", path) in opcionais


def _paths_opcionais(example: dict) -> frozenset[str]:
    """Os paths declarados opcionais pelo contrato. Ausente/malformado → vazio:
    um template sem a chave mede como sempre mediu."""
    bruto = example.get(_OPCIONAIS)
    if not isinstance(bruto, list):
        return frozenset()
    return frozenset(p for p in bruto if isinstance(p, str) and p.strip())


# ── a fórmula do score, escrita UMA vez ──────────────────────────────────────
# Ela vivia em seis lugares de prompt, cada um com a sua redação ("Σ células",
# "soma das células", "soma das notas") para a mesma aritmética. Seis redações
# são seis chances de divergirem — e uma delas já divergia do dono declarado.
#
# O dono é `library/knowledge/methods/decision-matrix.md`. As menções agora
# REFERENCIAM o dono em vez de reensinar a conta: é o padrão que o benchmark
# registrou (`04-benchmark/` §6) e a mesma regra que já vale para os agentes
# ("identidade mora no componente"). Quem precisa do número concreto formata
# `SCORE_FORMULA_COM_N`, que substitui o nº de critérios — sem reescrever a
# fórmula ao lado.
SCORE_FORMULA = "round(100 × Σ células / (5 × nº de critérios))"
SCORE_FORMULA_COM_N = "round(100 × Σ células / (5 × {n})) = round(100 × Σ células / {den})"
# A alternativa do legado, sempre citada junto: schema com `peso` numérico troca
# a normalização pela soma ponderada.
SCORE_FORMULA_PESOS = "com `peso` numérico declarado no formato, total = Σ (nota × peso)"


# ── coerência entre seções: um único vencedor em todo o entregável ────────────
# As seções são estruturadas por chamadas independentes; sem reconciliação, a
# recomendação, o ranking e o plano podiam nomear conceitos DIFERENTES no mesmo
# documento (visto em sessão real). A defesa tem 3 camadas: (1) a seção que
# define o vencedor (decisao/conceitos) estrutura primeiro e o vencedor é
# injetado no prompt das demais; (2) o numérico da matriz é recomputado em
# Python (total = Σ nota × peso, ranking ordenado, UMA vencedora); (3) headline
# divergente do vencedor dispara um reparo focado das seções de recomendação.

_WINNER_KEYS = ("decisao", "conceitos")
_NAME_TOKEN_RE = re.compile(r"[0-9a-zà-öø-ÿ]+", re.IGNORECASE)
_NAME_STOPWORDS = {
    "de", "da", "do", "das", "dos", "e", "a", "o", "as", "os", "via", "com",
    "para", "por", "em", "no", "na", "um", "uma", "the", "of",
}


def _name_tokens(name: Any) -> list[str]:
    if not isinstance(name, str):
        return []
    return _NAME_TOKEN_RE.findall(name.lower())


def _names_match(a: Any, b: Any) -> bool:
    """Mesmo conceito, tolerando variação de grafia/subtítulo: ≥50% dos tokens
    longos do nome mais curto presentes no outro. Discriminador CURTO divergente
    (Conceito A × Conceito B, v1 × v2) nunca casa — é o que distingue os nomes.

    O discriminador é extraído dos tokens BRUTOS: letra única é discriminador
    mesmo sendo stopword ('Conceito E' × 'Conceito A' — e/a são stopwords PT-BR
    e o filtro as apagava, fazendo E herdar o total de A na reconciliação).
    Stopwords de 2 letras (de, da, os…) seguem ignoradas ('Mapa de X' ↔ 'Mapa X')."""
    ta_raw, tb_raw = _name_tokens(a), _name_tokens(b)
    if not ta_raw or not tb_raw:
        return False
    if ta_raw == tb_raw:
        return True

    def _disc(tokens: list[str]) -> set[str]:
        return {
            t for t in tokens
            if len(t) <= 2 and not (len(t) == 2 and t in _NAME_STOPWORDS)
        }

    if _disc(ta_raw) != _disc(tb_raw):
        return False
    sa = {t for t in ta_raw if t not in _NAME_STOPWORDS}
    sb = {t for t in tb_raw if t not in _NAME_STOPWORDS}
    la, lb = {t for t in sa if len(t) > 2}, {t for t in sb if len(t) > 2}
    if not la or not lb:
        return False
    return len(la & lb) / min(len(la), len(lb)) >= 0.5


def _vencedora_da_decisao(d: dict) -> str | None:
    """Ranking primeiro, matriz depois — as duas fontes numéricas da seção.

    Score numérico vence o flag `vencedora`: pós-reconciliação o score é o total
    determinístico da matriz; o flag é palpite do modelo.
    """
    ranking = [r for r in (d.get("ranking") or []) if isinstance(r, dict)]
    com_score = [r for r in ranking if isinstance(r.get("score"), (int, float))]
    if com_score:
        return max(com_score, key=lambda r: r["score"]).get("ideia")
    for r in ranking:
        if r.get("vencedora") and isinstance(r.get("ideia"), str):
            return r["ideia"]
    matriz = [m for m in (d.get("matriz") or []) if isinstance(m, dict)]
    com_total = [m for m in matriz if isinstance(m.get("total"), (int, float))]
    if com_total:
        return max(com_total, key=lambda m: m["total"]).get("ideia")
    return None


def _winner_name(analysis: dict) -> str | None:
    """Nome do conceito vencedor segundo a seção de decisão (ranking > matriz >
    conceitos rank 1). None quando não há base."""
    d = analysis.get("decisao")
    if isinstance(d, dict):
        nome = _vencedora_da_decisao(d)
        if nome:
            return nome
    for item in analysis.get("conceitos") or []:
        if (
            isinstance(item, dict)
            and item.get("rank") == 1
            and isinstance(item.get("nome"), str)
        ):
            return item["nome"]
    return None


def _total_da_linha(cels: list, pesos: list, criterios: list) -> float | None:
    """O total de uma linha da matriz, pelas DUAS convenções da receita (D1 da
    adoção V1.8):

      · legado: critérios COM peso numérico → total = Σ nota × peso;
      · V1.8 (peso igual): critérios sem peso → score normalizado /100, pela
        fórmula única em `SCORE_FORMULA` (dona declarada:
        library/knowledge/methods/decision-matrix.md, e o caption do template).

    `None` quando não há base para recomputar — células que não casam com os
    critérios não viram total inventado.
    """
    if len(cels) == len(pesos) and pesos and all(
        isinstance(p, (int, float)) for p in pesos
    ):
        return sum(c * p for c, p in zip(cels, pesos))
    if not criterios or len(cels) == len(criterios):
        return round(100 * sum(cels) / (5 * len(cels)))
    return None


def _recomputa_totais(matriz: list, pesos: list, criterios: list) -> None:
    """Os totais vêm do Python, não do que o modelo escreveu — a auditoria real
    pegou total fabricado passando limpo."""
    for row in matriz:
        cels = row.get("celulas") or []
        if not cels or not all(isinstance(c, (int, float)) for c in cels):
            continue
        total = _total_da_linha(cels, pesos, criterios)
        if total is None:
            continue
        row["total"] = int(total) if float(total).is_integer() else round(total, 1)


def _alinha_score_ao_total(ranking: list, matriz: list) -> None:
    """O score do ranking passa a ser o total recomputado da matriz, casando por
    nome. Sem isso, os dois números discordam no mesmo entregável."""
    for r in ranking:
        if not isinstance(r, dict):
            continue
        for row in matriz:
            if isinstance(row.get("total"), (int, float)) and _names_match(
                r.get("ideia"), row.get("ideia")
            ):
                r["score"] = row["total"]
                break


def _chave_de_ordem(r: object) -> tuple:
    """Score desc; item sem score numérico mantém a ordem relativa, no fim.

    DESEMPATE (decisão do designer, 2026-08-05): score empatado resolve por
    impacto MAIOR e, persistindo, por esforço MENOR — os dois já são estimados
    pelo market-analyst na priorização e só alimentavam o scatter. É aritmética,
    então roda aqui e não como mais uma regra que o modelo tem de obedecer. Sem
    impacto/esforço declarados, o item perde o desempate (não o lugar).
    """
    if not isinstance(r, dict) or not isinstance(r.get("score"), (int, float)):
        return (1, 0, 0, 0)
    imp = r.get("impacto")
    esf = r.get("esforco")
    return (
        0,
        -r["score"],
        -imp if isinstance(imp, (int, float)) else 0,
        esf if isinstance(esf, (int, float)) else 0,
    )


def _matriz_na_ordem_do_ranking(matriz: list, ranking: list) -> list:
    """A MATRIZ acompanha a ordem do ranking.

    Medido em b9928a0fa219: no empate 70–70, Concierge/Camada saíram numa ordem
    na matriz e na OPOSTA no ranking e nos cards (que herdam do ranking) — o 4º
    de uma seção era o 5º da outra, e a avaliação externa leu como "rótulos
    trocados". O desempate (impacto/esforço) mora no ranking; a matriz não tem
    esses campos, então a ordem dela vem do casamento por nome. Linha sem par
    fica no fim, na ordem relativa em que veio.
    """
    def _pos_no_ranking(row: dict) -> int:
        for i, r in enumerate(ranking):
            if isinstance(r, dict) and _names_match(r.get("ideia"), row.get("ideia")):
                return i
        return len(ranking)

    return sorted(matriz, key=_pos_no_ranking)


def _marca_uma_vencedora(winner: str, *listas: list) -> None:
    """Exatamente UMA vencedora por lista — a primeira que casa pelo nome."""
    for rows in listas:
        achou = False
        for r in rows:
            if not isinstance(r, dict):
                continue
            e_vencedora = not achou and _names_match(r.get("ideia"), winner)
            r["vencedora"] = e_vencedora
            achou = achou or e_vencedora


def _reconcile_decisao(analysis: dict) -> str | None:
    """Pós-coerção, determinístico: recomputa os totais da matriz em Python, alinha
    o score do ranking ao total da matriz (casando por nome), reordena o ranking
    por score e marca UMA vencedora consistente. Devolve o nome da vencedora."""
    d = analysis.get("decisao")
    if not isinstance(d, dict):
        return _winner_name(analysis)
    criterios = [c for c in (d.get("criterios") or []) if isinstance(c, dict)]
    pesos = [c.get("peso") for c in criterios]
    matriz = [m for m in (d.get("matriz") or []) if isinstance(m, dict)]
    ranking = d.get("ranking") if isinstance(d.get("ranking"), list) else []

    _recomputa_totais(matriz, pesos, criterios)
    _alinha_score_ao_total(ranking, matriz)

    if any(isinstance(r.get("score"), (int, float)) for r in ranking if isinstance(r, dict)):
        ranking.sort(key=_chave_de_ordem)
    # Só reordena lista 100% de linhas válidas — lixo não-dict não é razão para
    # perder linha.
    if ranking and matriz and d.get("matriz") == matriz:
        d["matriz"] = _matriz_na_ordem_do_ranking(matriz, ranking)

    winner = _winner_name(analysis)
    if winner:
        _marca_uma_vencedora(winner, ranking, matriz)
    return winner


def _herda_da_matriz(card: dict, matriz: list, criterios: list) -> None:
    """Score e lentes do card vêm da LINHA da matriz que casa por nome.

    Nada é inventado: só copia o numérico que a decisão já carrega (a fonte de
    verdade), no lugar do palpite re-digitado pelo modelo — q18 saiu com score 92
    no card contra 90 na matriz.
    """
    for row in matriz:
        if not _names_match(card["nome"], row.get("ideia")):
            continue
        if isinstance(row.get("total"), (int, float)):
            card["score"] = row["total"]
        cels = row.get("celulas") or []
        lentes = card.get("lentes")
        # As células só viram lentes quando a contagem fecha dos dois lados —
        # senão o zip embaralharia critério com nota.
        if (
            isinstance(lentes, dict) and lentes
            and len(cels) == len(lentes)
            and (not criterios or len(cels) == len(criterios))
            and all(isinstance(c, (int, float)) for c in cels)
        ):
            card["lentes"] = dict(zip(lentes.keys(), cels))
        return


def _herda_do_ranking(card: dict, ranking: list) -> None:
    """Rank (posição, 1-based), impacto e esforço vêm do ranking já ordenado."""
    for i, r in enumerate(ranking):
        if not _names_match(card["nome"], r.get("ideia")):
            continue
        card["rank"] = i + 1
        for k in ("impacto", "esforco"):
            if isinstance(r.get(k), (int, float)):
                card[k] = r[k]
        return


def _rank_do_card(c: object) -> float:
    """Sem rank vai para o fim, sem perder o lugar relativo."""
    if isinstance(c, dict) and isinstance(c.get("rank"), (int, float)):
        return c["rank"]
    return 9999


def _reconcile_conceitos(analysis: dict) -> None:
    """Pós-reconciliação da decisão, determinístico: alinha cada card de
    `conceitos` à linha correspondente da matriz/ranking (casando por nome) —
    score = total recomputado da matriz, lentes = células (na ordem dos
    critérios), rank/impacto/esforco herdados do ranking.
    Receitas sem `conceitos`+`decisao` não são tocadas."""
    cons = analysis.get("conceitos")
    d = analysis.get("decisao")
    if not isinstance(cons, list) or not isinstance(d, dict):
        return
    criterios = [c for c in (d.get("criterios") or []) if isinstance(c, dict)]
    matriz = [m for m in (d.get("matriz") or []) if isinstance(m, dict)]
    ranking = [r for r in (d.get("ranking") or []) if isinstance(r, dict)]
    for card in cons:
        if not isinstance(card, dict) or not card.get("nome"):
            continue
        _herda_da_matriz(card, matriz, criterios)
        _herda_do_ranking(card, ranking)
    # Ordem dos cards = ordem do ranking (rank 1 primeiro).
    cons.sort(key=_rank_do_card)


# IDs de cluster ("G1, Renovação assistida…") vazam da fase de clustering para a
# síntese: a recomendação nomeia por código+nome enquanto conceitos[].nome e
# riscos.por_conceito[].conceito usam só o nome — o join por oportunidade não
# fecha, e o leitor vê siglas cuja legenda o entregável nunca publica.
_CLUSTER_PREFIX_RE = re.compile(r"^\s*G\d+\s*[,.:;–—-]\s*")
_CLUSTER_ID_RE = re.compile(r"\bG(\d+)\b")


def _cluster_id_sub(texto: str, id_para_nome: dict[str, str]) -> str:
    """Troca "G<n>" solto pelo nome canônico do cluster.

    Quando a prosa JÁ escreveu o nome logo depois do id ("G6 Nome", "G6, Nome"),
    engole o eco em vez de publicar "Nome Nome": trocar só o id foi o que vazou
    pro readout e pro .md em 3a59d1cbbaf3 (5 campos, 4 deles em bastidores).
    Eco de OUTRO cluster é preservado — só some quando é o nome do próprio id.
    """
    if not id_para_nome:
        return texto
    eco = "|".join(
        re.escape(n) for n in sorted(set(id_para_nome.values()), key=len, reverse=True)
    )
    padrao = re.compile(r"\bG(\d+)\b([ \t]*[,.:;–—-]?[ \t]*)(" + eco + r")?")

    def _rep(m: re.Match[str]) -> str:
        nome = id_para_nome.get(m.group(1))
        if nome is None:
            return m.group(0)  # id sem legenda: não adivinha, devolve intacto
        sep, seguido = m.group(2), m.group(3)
        if seguido == nome:
            return nome
        return nome + sep + (seguido or "")

    return padrao.sub(_rep, texto)


def _nomes_canonicos(analysis: dict) -> list[str]:
    """Os nomes que valem: os cards de `conceitos` mais os eliminados da decisão."""
    nomes = [
        c.get("nome") for c in (analysis.get("conceitos") or [])
        if isinstance(c, dict) and isinstance(c.get("nome"), str)
    ]
    d = analysis.get("decisao")
    if isinstance(d, dict):
        nomes += [
            e.get("conceito") for e in (d.get("eliminados") or [])
            if isinstance(e, dict) and isinstance(e.get("conceito"), str)
        ]
    return nomes


def _sem_prefixo_de_cluster(valor: Any, canonicos: list[str],
                            id_para_nome: dict[str, str]) -> Any:
    """Tira o "G<n>," de um campo ESTRUTURADO quando o resto casa com um card —
    e aprende o par id→nome no caminho, que é o que alimenta a troca na prosa.

    Prefixo sem card correspondente fica intacto: não se adivinha.
    """
    if not isinstance(valor, str):
        return valor
    m = _CLUSTER_ID_RE.match(valor.strip())
    sem_prefixo = _CLUSTER_PREFIX_RE.sub("", valor)
    if sem_prefixo == valor:
        return valor
    for nome in canonicos:
        if _names_match(sem_prefixo, nome):
            if m:
                id_para_nome.setdefault(m.group(1), nome)
            return nome
    return valor


def _mapeia_ids_na_prosa(rec: dict, id_para_nome: dict[str, str]) -> None:
    """"G<n>" solto na prosa da recomendação vira o nome canônico.

    Os dois últimos campos são a fase 6, e estão aqui por um motivo específico: a
    primeira ação destrava o VENCEDOR e a hipótese do critério fala dele — um
    "G1" que escape da proibição da receita não pode sobreviver justamente nos
    dois campos em maior destaque do entregável.
    """
    if not id_para_nome:
        return

    def _prosa(texto: Any) -> Any:
        return _cluster_id_sub(texto, id_para_nome) if isinstance(texto, str) else texto

    for campo in ("principal", "racional"):
        rec[campo] = _prosa(rec.get(campo))
    for item in rec.get("plano_de_acao") or []:
        if isinstance(item, dict):
            item["acao"] = _prosa(item.get("acao"))
    for chave, campo in (("primeira_acao", "acao"), ("criterio_de_sucesso", "hipotese")):
        bloco = rec.get(chave)
        if isinstance(bloco, dict):
            bloco[campo] = _prosa(bloco.get(campo))


def _reconcile_recomendacao(analysis: dict) -> None:
    """Pós-reconciliação dos conceitos, determinístico: normaliza os nomes da
    `recomendacao` para o nome canônico dos cards.

    (1) Campos estruturados (recomendados/descartados[].conceito,
    plano_de_acao[].oportunidade) perdem o prefixo "G<n>," quando o restante casa
    com um conceito ou eliminado; (2) as ocorrências prefixadas alimentam um mapa
    ID→nome; (3) na prosa (principal, racional, plano_de_acao[].acao), "G<n>"
    solto vira o nome quando o mapa conhece o ID — ID sem par fica intacto
    (código visível < nome errado). Receitas sem `recomendacao` dict não são
    tocadas.
    """
    rec = analysis.get("recomendacao")
    if not isinstance(rec, dict):
        return
    canonicos = _nomes_canonicos(analysis)
    id_para_nome: dict[str, str] = {}

    for chave, campo in (("recomendados", "conceito"), ("descartados", "conceito"),
                         ("plano_de_acao", "oportunidade")):
        for item in rec.get(chave) or []:
            if isinstance(item, dict):
                item[campo] = _sem_prefixo_de_cluster(
                    item.get(campo), canonicos, id_para_nome
                )

    _mapeia_ids_na_prosa(rec, id_para_nome)


# A legenda id→nome dos clusters, lida dos ARTEFATOS da sessão. A fase 3 grava
# '### <nome do cluster>' seguido de '**id:** G<n>'; a fase transposta grava
# '## G<n>, <nome>'. A regra da receita ("sigla sem legenda é ruído para o
# leitor") só alcança a prosa que a SÍNTESE escreve — o que a extração copia
# das fases 3-5, onde o id é estrutura, chegava ao entregável como G2/G8 soltos
# em justificativas, premissas e bastidores (medido na sessão 53aba4753fef:
# 46 premissas com G-ids e cards nomeados canonicamente citando "G2 lidera").
_LEGEND_ID_LINE_RE = re.compile(r"^\*\*id:\*\*\s*G(\d+)\b", re.IGNORECASE)
# `{1,20}`/`{1,400}`: `S5852`. `(.+?)` seguido de `\s*$` são duas repetições que
# casam o mesmo espaço — o par clássico de tempo quadrático. Título de seção não
# passa de algumas dezenas de chars; 400 é teto folgado.
_LEGEND_HEAD_RE = re.compile(r"^(##+)\s{1,20}(.{1,400}?)\s{0,20}$")
_LEGEND_HEAD_ID_RE = re.compile(r"^G(\d{1,6})\s{0,20}[,.:;–—-]\s{0,20}(.{1,400})$")


def _legenda_do_artefato(texto: str, legenda: dict[str, str]) -> None:
    """Lê os pares id→nome de UM artefato, nos dois formatos que a sessão grava.

    A fase 3 escreve '### <nome>' e, abaixo, '**id:** G<n>'; a fase transposta
    escreve '## G<n>, <nome>' numa linha só. `setdefault` porque a primeira
    aparição manda: o mesmo id reaparece nas fases seguintes e o nome de lá já
    passou por consolidação.
    """
    ultimo_titulo = ""
    for ln in (texto or "").split("\n"):
        cabecalho = _LEGEND_HEAD_RE.match(ln)
        if cabecalho:
            titulo = cabecalho.group(2)
            colado = _LEGEND_HEAD_ID_RE.match(titulo)
            if colado:  # '## G1, Nome' (fase transposta)
                legenda.setdefault(colado.group(1), colado.group(2).strip())
                ultimo_titulo = ""
            else:
                ultimo_titulo = titulo
            continue
        linha_id = _LEGEND_ID_LINE_RE.match(ln.strip())
        if linha_id and ultimo_titulo:  # '### Nome' + '**id:** G1' (fase 3)
            legenda.setdefault(linha_id.group(1), ultimo_titulo)


def _cluster_legend(artifacts: list[PhaseArtifact]) -> dict[str, str]:
    legenda: dict[str, str] = {}
    for a in artifacts:
        _legenda_do_artefato(a.text, legenda)
    return legenda


# Onde a legenda de cluster PODE agir: campos de PROSA, seção por seção.
# Campos de NOME e de join (conceitos[].nome, matriz/ranking[].ideia,
# riscos[].conceito, recomendados/descartados[].conceito, plano[].oportunidade)
# ficam de fora: lá o prefixo "G<n>," tem semântica de join e é tratado pelo
# _reconcile_recomendacao/conceptKey — mapear dentro deles duplicaria o nome.
_PROSA_DE_CONCEITO = ("conceito", "justificativa", "maturidade", "sizing",
                      "proximo_passo", "parceiro_sugerido")
_PROSA_DE_RISCO = ("regulatorio", "mercado", "tecnico", "mitigacao")
_PROSA_DE_PRIMEIRA_ACAO = ("acao", "responsavel", "recursos")
_PROSA_DE_CRITERIO = ("hipotese", "o_que_medir", "comparado_a", "direcao")
_ITENS_DE_RECOMENDACAO = (("recomendados", "condicao"), ("descartados", "motivo"),
                          ("plano_de_acao", "acao"))


def _troca_campos(bloco: object, campos: tuple, sub) -> None:
    """Aplica a troca nos campos nomeados de um dict — no-op para o resto."""
    if isinstance(bloco, dict):
        for k in campos:
            bloco[k] = sub(bloco.get(k))


def _troca_todo_valor(bloco: object, sub) -> None:
    """Seção que é 100% prosa (`brief`, `bastidores`): todo valor passa pela troca."""
    if isinstance(bloco, dict):
        for k, v in bloco.items():
            bloco[k] = sub(v)


def _legenda_nos_riscos(ri: object, sub) -> None:
    if not isinstance(ri, dict):
        return
    for r in ri.get("por_conceito") or []:
        _troca_campos(r, _PROSA_DE_RISCO, sub)
    if isinstance(ri.get("premissas_criticas"), list):
        ri["premissas_criticas"] = [sub(x) for x in ri["premissas_criticas"]]


def _legenda_na_recomendacao(rec: object, sub) -> None:
    if not isinstance(rec, dict):
        return
    _troca_campos(rec, ("principal", "racional"), sub)
    for chave, campo in _ITENS_DE_RECOMENDACAO:
        for item in rec.get(chave) or []:
            _troca_campos(item, (campo,), sub)
    _troca_campos(rec.get("primeira_acao"), _PROSA_DE_PRIMEIRA_ACAO, sub)
    _troca_campos(rec.get("criterio_de_sucesso"), _PROSA_DE_CRITERIO, sub)


def _apply_cluster_legend(analysis: dict, legenda: dict[str, str]) -> None:
    """G<n> solto na PROSA do entregável vira o nome canônico do cluster —
    determinístico, in-place, só onde a legenda conhece o id.

    O que NÃO é tocado está declarado em `_PROSA_DE_*`: campo de nome e de join
    fica de fora, porque lá o prefixo é estrutura, não ruído.
    """
    if not legenda or not isinstance(analysis, dict):
        return

    def sub(t: Any) -> Any:
        return _cluster_id_sub(t, legenda) if isinstance(t, str) else t

    _troca_campos(analysis, ("titulo",), sub)
    _troca_todo_valor(analysis.get("brief"), sub)
    for c in analysis.get("conceitos") or []:
        _troca_campos(c, _PROSA_DE_CONCEITO, sub)
    d_sec = analysis.get("decisao")
    if isinstance(d_sec, dict):
        for e in d_sec.get("eliminados") or []:
            _troca_campos(e, ("motivo",), sub)
    _legenda_nos_riscos(analysis.get("riscos"), sub)
    _legenda_na_recomendacao(analysis.get("recomendacao"), sub)
    _troca_todo_valor(analysis.get("bastidores"), sub)


def _nome_da_linha(row: dict) -> str:
    n = row.get("ideia")
    return n.strip()[:48] if isinstance(n, str) and n.strip() else "?"


def _defeito_dos_pesos(criterios: list) -> list[str]:
    """Peso é OPCIONAL (V1.8: a convenção de peso igual /100 não declara pesos).

    O defeito é só o meio-termo: alguns pesos numéricos e outros não — nem legado
    íntegro, nem peso-igual limpo.
    """
    pesos = [c.get("peso") for c in criterios]
    numericos = [p for p in pesos if isinstance(p, (int, float))]
    if numericos and len(numericos) != len(pesos):
        return ["pesos dos critérios parcialmente numéricos"]
    return []


def _defeito_da_linha(row: dict, criterios: list) -> list[str]:
    """Células e total de UMA linha da matriz.

    A escala importa tanto quanto a presença: célula numérica FORA de 1-5 passava
    pelo dente e o recompute /100 produzia total > 100 (sessão real q18-opp-fast:
    [4,5,8,9,7,6] → 130).
    """
    cels = row.get("celulas") or []
    numericas = bool(cels) and all(isinstance(c, (int, float)) for c in cels)
    fecham = numericas and (not criterios or len(cels) == len(criterios))
    if not fecham or not isinstance(row.get("total"), (int, float)):
        return [f"linha «{_nome_da_linha(row)}» sem células/total numéricos"]
    if not all(1 <= c <= 5 for c in cels):
        return [f"linha «{_nome_da_linha(row)}» com célula fora da escala 1-5"]
    return []


def _matrix_integrity_defect(analysis: dict, expected: bool = False) -> str:
    """Checagem PROGRAMÁTICA (não-LLM) da espinha numérica da decisão: o dente do
    quality-gate não pode depender do juiz enxergar o defeito (a auditoria real
    pegou vencedor com score menor que o vice e total fabricado passando limpos).
    Retorna a descrição curta do defeito, ou "" quando a decisão está íntegra ou a
    receita não tem matriz/ranking de decisão."""
    d = analysis.get("decisao")
    if not isinstance(d, dict):
        return ""
    criterios = [c for c in (d.get("criterios") or []) if isinstance(c, dict)]
    matriz = [m for m in (d.get("matriz") or []) if isinstance(m, dict)]
    ranking = [r for r in (d.get("ranking") or []) if isinstance(r, dict)]
    if not matriz and not ranking:
        # `expected`: o schema da receita declara matriz — decisão VAZIA é a
        # estruturação que falhou, não uma receita sem matriz (sessão
        # 730a62a55dc1: decisao vazia passou com "Completude ok" pelo juiz).
        return "matriz de decisão ausente (nenhuma linha estruturada)" if expected else ""

    defeitos = [
        *_defeito_dos_pesos(criterios),
        *[d for row in matriz for d in _defeito_da_linha(row, criterios)],
        *[f"ranking de «{_nome_da_linha(r)}» sem score numérico"
          for r in ranking if not isinstance(r.get("score"), (int, float))],
    ]
    if not defeitos:
        return ""
    resumo = "; ".join(defeitos[:3]) + ("; …" if len(defeitos) > 3 else "")
    return f"matriz de decisão incompleta ou não numérica ({resumo})"


# ── aviso determinístico: a conta declarada do sizing tem de fechar ──────────
# Nasceu da avaliação externa de 11/08/2026 (P28), em
# `docs/avaliacoes-externas/`: o card do concierge dizia
# "Receita anual estimada de R$ 4,5 milhões … [premissa: 50 mil × 3,0% ×
# R$ 3.000 × 30,0%]" — e a própria premissa dá R$ 1,35 milhão. Os 4,5M eram o
# PRÊMIO, sem o take rate: número errado com a conta certa colada do lado, e
# nem o juiz nem o dente da matriz olham para isso. Quando a premissa declara
# uma cadeia de multiplicação, a conta é conferível por código.
#
# É AVISO (log + campo aditivo no entregável), NÃO dente: promover a
# reprovação muda o que o selo significa e pede A/B — fica registrado no P28.
# Conservador por construção, três vezes: só opina com cadeia de 3+ fatores,
# só quando TODOS os fatores parseiam limpos, e só quando NENHUM valor
# monetário do texto casa com o produto — comparar só com o primeiro R$ do
# texto acusaria sizing legítimo que abre citando o SAM antes da conta.

_PREMISSA_TAG_RE = re.compile(r"\[premissa:\s{0,20}([^\]]{1,2000})\]", re.IGNORECASE)
_CADEIA_SPLIT_RE = re.compile(r"\s{0,20}[×x]\s{0,20}")
_FATOR_RE = re.compile(
    r"^(?:R\$\s*)?(\d{1,3}(?:\.\d{3})+|\d+(?:,\d+)?)\s*"
    r"(mil(?:h(?:ão|ao|ões|oes))?|bi(?:lh(?:ão|ao|ões|oes))?|mi|%)?$",
    re.IGNORECASE,
)
_VALOR_MONETARIO_RE = re.compile(
    r"R\$\s*(\d{1,3}(?:\.\d{3})+|\d+(?:,\d+)?)\s*"
    r"(mil(?:h(?:ão|ao|ões|oes))?|bi(?:lh(?:ão|ao|ões|oes))?|mi)?\b",
    re.IGNORECASE,
)


def _numero_ptbr(bruto: str, sufixo: str | None) -> float:
    """'4,5' + 'milhões' → 4_500_000; '3.000' → 3_000; '3,0' + '%' → 0.03."""
    s = bruto.strip()
    v = float(s.replace(".", "").replace(",", ".")) if ("," in s or "." in s) else float(s)
    suf = (sufixo or "").lower()
    if suf == "%":
        return v / 100.0
    if suf.startswith("milh") or suf == "mi":
        return v * 1_000_000
    if suf.startswith("mil"):
        return v * 1_000
    if suf.startswith("bi"):
        return v * 1_000_000_000
    return v


def _produto_da_cadeia(premissa: str) -> float | None:
    """O produto de uma cadeia `A × B × C…`, ou None se ela não fecha.

    Conservador por construção: exige 3+ fatores (com dois, a chance de
    coincidência é alta demais para acusar) e que TODOS parseiem limpos.
    """
    fatores = _CADEIA_SPLIT_RE.split(premissa.strip())
    if len(fatores) < 3:
        return None
    produto = 1.0
    for f in fatores:
        m = _FATOR_RE.match(f.strip())
        if not m:
            return None
        valor = _numero_ptbr(m.group(1), m.group(2))
        if valor <= 0:
            return None
        produto *= valor
    return produto


def _valores_anunciados(sizing: str) -> list[float]:
    """Os valores monetários do TEXTO do sizing, fora das tags."""
    texto = _PREMISSA_TAG_RE.sub(" ", _FONTE_TAG_RE.sub(" ", sizing))
    return [_numero_ptbr(g1, g2) for g1, g2 in _VALOR_MONETARIO_RE.findall(texto)]


def _avisos_do_conceito(c: dict) -> list[str]:
    """Avisa quando NENHUM valor do texto bate com a conta declarada (±5%)."""
    sizing = c["sizing"]
    anunciados = _valores_anunciados(sizing)
    if not anunciados:
        return []
    avisos: list[str] = []
    for premissa in _PREMISSA_TAG_RE.findall(sizing):
        produto = _produto_da_cadeia(premissa)
        if produto is None:
            continue
        if any(a > 0 and 0.95 <= a / produto <= 1.05 for a in anunciados):
            continue
        nome = str(c.get("nome") or "?").strip()[:48]
        avisos.append(
            f"«{nome}»: a premissa declarada ({premissa.strip()[:80]}) dá "
            f"~R$ {produto:,.0f}".replace(",", ".")
            + ", e nenhum valor do sizing corresponde"
        )
    return avisos


def _sizing_premissa_avisos(analysis: dict) -> list[str]:
    """Sizing cuja [premissa: A × B × C…] não fecha com nenhum valor do texto."""
    cons = analysis.get("conceitos")
    if not isinstance(cons, list):
        return []
    return [
        aviso
        for c in cons
        if isinstance(c, dict) and isinstance(c.get("sizing"), str)
        for aviso in _avisos_do_conceito(c)
    ]


# ── grade do mapa de impactos (crisis-committee): enums e dente determinístico ─
# Contrato do briefing Febraban (readout-crisis-committee.context.json): mapa com
# 5–8 impactos classificáveis na grade horizonte × severidade (+ probabilidade),
# postura num enum de três rótulos, 3–5 ações completas. O juiz LLM local erra
# checagem contável (sessão 6de32719fa6e: reprovou "7 itens" citando a faixa 5–8)
# — o que é contável é conferido por código; o juiz fica com o qualitativo.

_MAPA_HORIZONTES = ("imediato", "curto prazo", "medio-longo prazo")
_MAPA_NIVEIS = ("alta", "media", "baixa")
_POSTURAS = ("Proativa", "Defensiva-Preventiva", "Monitoramento")


def _fold_txt(v: Any) -> str:
    return unicodedata.normalize("NFKD", str(v or "")).encode("ascii", "ignore").decode().lower()


def _canon_enum(value: Any, options: tuple) -> Any:
    """Reduz um valor com prosa em volta ao enum canônico QUANDO exatamente um
    enum aparece nele ("alta, confiança da simulação" → "alta"). Dois enums no
    mesmo valor ("baixa-média") = ambíguo: mantém intacto e o dente acusa."""
    if not isinstance(value, str) or not value.strip():
        return value
    folded = _fold_txt(value)
    hits = [o for o in options if _fold_txt(o) in folded]
    # "medio-longo prazo" contém "longo"… mas nenhum enum contém outro nas nossas
    # listas; ainda assim, descarta hit que é substring de outro hit.
    hits = [h for h in hits if not any(h != o and _fold_txt(h) in _fold_txt(o) for o in hits)]
    return hits[0] if len(hits) == 1 else value


def _normalize_mapa_enums(analysis: dict) -> None:
    """Normalização determinística (sem LLM, in-place) dos enums da grade do
    mapa de impactos e do rótulo de postura — o modelo local devolve o enum
    certo afogado em prosa; extraí-lo por código não inventa dado."""
    for item in analysis.get("mapa_impactos") or []:
        if not isinstance(item, dict):
            continue
        item["horizonte"] = _canon_enum(item.get("horizonte"), _MAPA_HORIZONTES)
        item["severidade"] = _canon_enum(item.get("severidade"), _MAPA_NIVEIS)
        item["probabilidade"] = _canon_enum(item.get("probabilidade"), _MAPA_NIVEIS)
    re_ = analysis.get("recomendacao_estrategica")
    if isinstance(re_, dict):
        re_["postura"] = _canon_enum(re_.get("postura"), _POSTURAS)


_CAMPOS_DA_ACAO = ("acao", "responsavel", "prazo", "esforco")


def _defeitos_da_recomendacao_estrategica(re_: dict) -> list[str]:
    """Postura no enum e 3–5 ações prioritárias completas — o contrato da crise."""
    problems: list[str] = []
    postura = re_.get("postura")
    if (
        isinstance(postura, str) and postura.strip()
        and postura != _MISSING and postura not in _POSTURAS
    ):
        problems.append(
            f"postura «{postura}» fora do enum "
            "(Proativa / Defensiva-Preventiva / Monitoramento)"
        )
    acoes = [a for a in re_.get("acoes_prioritarias") or [] if isinstance(a, dict)]
    if not 3 <= len(acoes) <= 5:
        problems.append(
            f"{len(acoes)} ação(ões) prioritárias — o contrato exige de 3 a 5"
        )
    incompletas = sum(1 for a in acoes if _acao_incompleta(a))
    if incompletas:
        problems.append(
            f"{incompletas} ação(ões) sem ação/responsável/prazo/esforço preenchidos"
        )
    return problems


def _acao_incompleta(a: dict) -> bool:
    return any(
        not str(a.get(k) or "").strip() or a.get(k) == _MISSING
        for k in _CAMPOS_DA_ACAO
    )


def _mapa_integrity_defect(analysis: dict, expected: bool) -> str:
    """Dente determinístico do entregável de crise (análogo do
    _matrix_integrity_defect das receitas de ideação): 5–8 impactos com enums
    válidos na grade, postura no enum, 3–5 ações completas. Roda DEPOIS da
    _normalize_mapa_enums — só sobra defeito que não dá para limpar por código."""
    if not expected:
        return ""
    problems: list[str] = []
    mapa = [i for i in analysis.get("mapa_impactos") or [] if isinstance(i, dict)]
    if not 5 <= len(mapa) <= 8:
        problems.append(
            f"mapa de impactos com {len(mapa)} item(ns) — o contrato exige de 5 a 8"
        )
    fora = [
        str(i.get("area") or f"item {n}")
        for n, i in enumerate(mapa, 1)
        if _fold_txt(i.get("horizonte")) not in [_fold_txt(h) for h in _MAPA_HORIZONTES]
        or _fold_txt(i.get("severidade")) not in [_fold_txt(s) for s in _MAPA_NIVEIS]
        or _fold_txt(i.get("probabilidade")) not in [_fold_txt(s) for s in _MAPA_NIVEIS]
    ]
    if fora:
        problems.append(
            "impacto(s) sem horizonte/severidade/probabilidade classificáveis "
            f"nos enums da grade: {', '.join(fora[:4])}"
        )
    re_ = analysis.get("recomendacao_estrategica")
    if isinstance(re_, dict):
        problems += _defeitos_da_recomendacao_estrategica(re_)
    return "; ".join(problems)


def _member_match(a: Any, b: Any) -> bool:
    """Autoria de membro do painel: casamento ESTRITO por tokens (caixa, acento e
    separadores ignorados; 'Regulador / Compliance' ↔ 'Regulador/Compliance').
    _names_match é fuzzy demais aqui — casa a lente fundida "Estrategista /
    Financeiro" com o membro real "Estrategista de Negócio" pelo token comum."""
    def _fold(tokens: list) -> tuple:
        return tuple(
            unicodedata.normalize("NFKD", t).encode("ascii", "ignore").decode()
            for t in tokens
        )
    ta, tb = _name_tokens(a), _name_tokens(b)
    return bool(ta) and _fold(ta) == _fold(tb)


def _matriz_parity_defect(analysis: dict, member_names: list, expected: bool) -> str:
    """Crisis-committee: a matriz de impacto preserva a autoria — UMA linha por
    membro do painel, com o nome real. Detector determinístico (sem LLM): acusa
    lente faltante, fundida ("Estrategista / Financeiro") ou placeholder
    ("(Inferido da Deliberação)"), que não casam com nenhum membro do manifesto.
    `expected=False` (receita sem matriz_impacto no contrato) nunca acusa."""
    if not expected or not member_names:
        return ""
    rows = [r for r in (analysis.get("matriz_impacto") or []) if isinstance(r, dict)]
    have = [r.get("especialista") for r in rows if r.get("especialista")]
    faltantes = [
        n for n in member_names if not any(_member_match(n, h) for h in have)
    ]
    if not faltantes:
        return ""
    return (
        f"matriz de impacto sem a autoria de {len(faltantes)} lente(s) do painel "
        f"({', '.join(faltantes)}): a matriz deve ter UMA linha por especialista, "
        "com o nome real do membro — nunca lentes fundidas nem inferidas"
    )


def _seed_criterios(d_ex: Any) -> list[dict]:
    """Critérios semeados do schema quando são CONSTANTES canônicas da receita
    (ex.: as 6 lentes do opportunity-committee) — não há o que o LLM decidir.
    Placeholder ("Nome do critério…", "Critério") ou critério com peso numérico
    (legado ponderado, que o LLM precisa preencher) NUNCA são semeados."""
    crit = [c for c in ((d_ex or {}).get("criterios") or []) if isinstance(c, dict)]
    nomes = [c.get("nome") for c in crit]
    if (
        len(nomes) >= 2
        and all(
            isinstance(n, str) and 0 < len(n) <= 30
            and not re.search(r"(?i)nome|crit[ée]rio|exemplo", n)
            for n in nomes
        )
        and not any(isinstance(c.get("peso"), (int, float)) for c in crit)
    ):
        return [{"nome": n} for n in nomes]
    return []


def _conceitos_parity_defect(analysis: dict) -> str:
    """Checagem PROGRAMÁTICA de completude: a seção `conceitos` deve ter um card
    por conceito da decisão (matriz ou, na falta dela, ranking). O modelo local
    devolvia só o vencedor (q18: 1 card para 2-3 conceitos) e o Mapa de
    Oportunidades saía com um ponto só. Dispara reparo direcionado; não degrada
    sozinho (completude residual fica com o juiz)."""
    cons = analysis.get("conceitos")
    d = analysis.get("decisao")
    if not isinstance(cons, list) or not isinstance(d, dict):
        return ""
    rows = [m for m in (d.get("matriz") or []) if isinstance(m, dict) and m.get("ideia")]
    if not rows:
        rows = [r for r in (d.get("ranking") or []) if isinstance(r, dict) and r.get("ideia")]
    if rows and len(cons) < len(rows):
        return (
            f"seção de conceitos incompleta: {len(cons)} card(s) para {len(rows)} "
            "conceito(s) avaliados na decisão; gere UM card por conceito, na ordem "
            "do ranking (rank 1 = vencedor), cada um com os dados DAQUELE conceito"
        )
    return ""


# ── régua de fonte: [fonte: X] apontando pra slice que o agente não recebeu ──
# Medido no corpus histórico: 92 entregáveis, 347 tags [fonte:]/[premissa:]; 205
# com FORMA de dossiê, 189 apontam para arquivo que existe no disco — e só 11
# foram de fato injetadas no spawn que gerou o entregável. 178 (94% das tags de
# dossiê que existem) citam slice que o modelo nunca leu; 16 citam arquivo que
# não existe em dossiê nenhum. O mecanismo era o INDEX.md entrar inteiro no
# prompt legado, listando as 25 slices por nome — o modelo lê o nome e cita
# como se tivesse lido o conteúdo.

# Tag de proveniência COM conteúdo, em qualquer posição do valor. Distinta de
# _LEADING_TAG_RE (abaixo), que só casa no início e serve para APAGAR debris.
_FONTE_TAG_RE = re.compile(r"\[fonte:\s{0,20}([^\]]{1,2000})\]", re.IGNORECASE)


def _colher_fontes(value: Any) -> list[str]:
    """Toda tag [fonte: X] da estrutura, recursivamente."""
    out: list[str] = []
    if isinstance(value, str):
        out += [m.strip() for m in _FONTE_TAG_RE.findall(value)]
    elif isinstance(value, dict):
        for v in value.values():
            out += _colher_fontes(v)
    elif isinstance(value, list):
        for v in value:
            out += _colher_fontes(v)
    return out


def _e_referencia_de_dossie(tag: str) -> bool:
    """Só tag com FORMA de dossiê entra na régua.

    Das 347 tags reais medidas no corpus, 142 são prosa ('texto da norma',
    'projeção de estresse interna'): é o caminho de premissa declarada que o
    card manda usar quando o dossiê não cobre o dado, e não é defeito.

    Critério: termina em '.md' e não tem espaço. Prosa sempre tem espaço;
    'arquivo.md' e 'slug/arquivo.md' nunca têm. Deixa de fora, de propósito e
    conservadoramente, as tags que empacotam dois arquivos numa só
    ('a.md + b.md', 3 casos no corpus) — o espaço as exclui.
    """
    t = tag.strip().strip("`").rstrip(".")
    return t.endswith(".md") and " " not in t


def _classifica_fonte(tag: str, injetadas: set[str], disco: set[str]) -> tuple[str, str]:
    """Uma tag `[fonte: X]` em uma das três classes, mais o nome-base dela.

    · `ok` — estava entre as slices daquele spawn, nada a acusar;
    · `nao_injetada` — existe no acervo, mas o agente não a recebeu (178 dos 347
      casos do corpus histórico, 94% das tags de dossiê que existem);
    · `inexistente` — não existe em dossiê nenhum (16 casos).

    O casamento aceita o caminho inteiro e o nome-base: a tag vem com caminho e o
    inventário às vezes só tem o arquivo.
    """
    chave = tag.strip().strip("`").rstrip(".")
    base = chave.split("/")[-1]
    if chave in injetadas or base in injetadas:
        return "ok", base
    if disco and (chave in disco or base in disco):
        return "nao_injetada", base
    return "inexistente", base


def _fonte_defect(
    analysis: Any,
    fontes_injetadas: set[str] | None,
    fontes_do_disco: set[str] | None = None,
) -> str:
    """Defeito determinístico: [fonte: X] que o agente não podia ter lido.

    Duas classes, medidas no corpus histórico (92 entregáveis, 347 tags):
    · inexistente — o arquivo não existe em dossiê nenhum (16 casos);
    · não injetada — existe, mas não estava entre as slices daquele spawn (178
      casos, 94% das tags de dossiê que existem). O mecanismo era o INDEX.md
      entrar inteiro listando as 25 slices por nome.

    `fontes_injetadas=None` (sessão sem captura de dossiê) desliga a régua: não
    se inventa reprovação sem inventário.
    """
    if fontes_injetadas is None:
        return ""
    disco = fontes_do_disco if fontes_do_disco is not None else set()
    inexistentes: list[str] = []
    nao_injetadas: list[str] = []
    for tag in _colher_fontes(analysis):
        if not _e_referencia_de_dossie(tag):
            continue
        classe, base = _classifica_fonte(tag, fontes_injetadas, disco)
        alvo = {"nao_injetada": nao_injetadas, "inexistente": inexistentes}.get(classe)
        if alvo is not None and base not in alvo:
            alvo.append(base)
    partes = []
    if nao_injetadas:
        partes.append(
            "fonte citada mas não injetada neste spawn: " + ", ".join(nao_injetadas)
        )
    if inexistentes:
        partes.append("fonte inexistente no dossiê: " + ", ".join(inexistentes))
    return "; ".join(partes)


# ── lint de superfície: ruído recorrente do modelo local em texto de cliente ──

# Tag de proveniência no INÍCIO do valor: debris da síntese (a "fonte" é o nome
# de uma FASE, inútil pro leitor: "[fonte: Síntese Executiva] Concentrar…" —
# 30 dos 40 vazamentos da auditoria q18 eram este padrão). Tag INLINE/sufixo é
# lastro legítimo do grounding-protocol ("…75% das PMEs [fonte: pme-mercado-
# 2026.md]") e fica intacta — a rubrica readout-workshop a exige.
_LEADING_TAG_RE = re.compile(r"^\s*(?:\[(?:fonte|premissa):[^\]]*\]\s*)+")

# Chaves cujo valor é NOME de conceito/ideia — as únicas que participam do
# casamento por nome (`_names_match`) entre matriz, ranking e cards. A regra de
# sufixo numerado existe só para proteger esse casamento, e por isso vale só
# aqui: aplicada a toda string, comia texto legítimo.
_CHAVES_DE_NOME = frozenset({
    "nome", "ideia", "conceito", "territorio", "nome_da_recomendacao",
})

# `criterios[].nome` compartilha a chave `nome` com os conceitos, mas critério
# NUNCA entra no casamento por nome — e é onde o peso aparece entre parênteses
# ("Viabilidade regulatória (5)"). Fica de fora pelo caminho.
_CAMINHO_SEM_CLUSTER = ("criterio",)

_LINT_SUBS_NOME: list[tuple[re.Pattern, str]] = [
    # Sufixo numerado de clustering em nome de conceito ("Microcrédito … (4)"):
    # o dígito vira discriminador no casamento de nomes e duplica cards na
    # paridade (sessão 5c0d87939131). Só remove parêntese numérico PURO no fim.
    #
    # Rodava em TODA string do entregável, e nome de conceito não é o único texto
    # que termina em parêntese numérico: medido sobre os 105 entregáveis gravados
    # (`.tasks/Crew_Data/medir_lint_e_fontes.py`), em `d9bce1cd34f2` os cinco
    # `brief.criterios_sucesso` perderam o peso — "Viabilidade regulatória (5)"
    # virou "Viabilidade regulatória". A regra está certa; o alcance é que estava
    # errado.
    (re.compile(r"\s*\(\d+\)\s*$"), ""),
]

_LINT_SUBS: list[tuple[re.Pattern, str]] = [
    # Rótulo de clustering vazando como nome de conceito ("Cluster 1: X" na
    # matriz vs "X" nos cards): quebrava o casamento de nomes da reconciliação
    # (o dígito vira discriminador) e polui o texto de cliente. Só no início, e
    # global de propósito: "Cluster 1:" abrindo QUALQUER campo é debris do
    # modelo, não conteúdo — ao contrário do parêntese numérico no fim.
    (re.compile(r"^\s*Cluster\s+\d+\s*:\s*"), ""),
    # Valor 100% embrulhado em negrito markdown ("**Nome do Conceito**"): o
    # asterisco vaza para nomes na matriz/ranking e quebra o casamento com os
    # cards (q18-opp-full-r4-item3). Só desembrulha o valor inteiro; negrito
    # interno em prosa fica — vale em qualquer campo, é debris de markdown.
    (re.compile(r"^\s*\*\*(.+?)\*\*\s*$"), r"\1"),
    # Tag de proveniência MUTILADA pelo modelo local: "[premissa]:", "[Fonte]:**",
    # "[Preissma]" — rótulo vazio sem conteúdo (a tag legítima tem o conteúdo
    # DENTRO do colchete: "[fonte: x.md]"). Vira só ruído no texto de cliente e
    # derruba o grounding (claims com "[premissa]:" solto = sem-lastro).
    # "hipótese": marcação INVENTADA fora do protocolo ([fonte:]/[premissa:] são
    # as únicas) — medida em 7ce3bd23e0c4, onde "[hipótese]" solto reprovou a
    # dimensão "Rastreabilidade dos trilhos" do quality-gate.
    (re.compile(
        r"\**\[\s*(?:fonte|premissa|preissma|hip[oó]tese)\s*\][\s:*]*",
        re.IGNORECASE,
    ), ""),
    (re.compile(r"\bConcepto\b"), "Conceito"),
    (re.compile(r"\bconcepto\b"), "conceito"),
    (re.compile(r"\bSectorial\b"), "Setorial"),
    (re.compile(r"\bsectorial\b"), "setorial"),
    (re.compile(r"canibalizaçao"), "canibalização"),
    (re.compile(r"\bnull\b", re.IGNORECASE), "não disponível"),
]


def _lint(value: Any, chave: str = "", caminho: str = "") -> Any:
    """Lint de superfície da análise estruturada.

    `chave`/`caminho` carregam o nome do campo (e a trilha até ele) para que as
    regras de clustering rodem SÓ em nome de conceito — ver `_LINT_SUBS_NOME`.
    Uma lista de STRINGS herda a chave do campo que a contém; uma lista de dicts
    (`decisao.ranking[].ideia`) é alcançada pela recursão do dict.
    """
    if isinstance(value, str):
        value = _LEADING_TAG_RE.sub("", value)
        if chave in _CHAVES_DE_NOME and not any(t in caminho for t in _CAMINHO_SEM_CLUSTER):
            for rx, rep in _LINT_SUBS_NOME:
                value = rx.sub(rep, value)
        for rx, rep in _LINT_SUBS:
            value = rx.sub(rep, value)
        # A remoção de tag mutilada deixa o espaço que a precedia órfão antes
        # da pontuação ("proteção [hipótese]." → "proteção ."). Mesma limpeza
        # que _clean_refs já faz no render.
        return _ESPACO_ORFAO_RE.sub(r"\1", value)
    if isinstance(value, dict):
        return {k: _lint(v, k, f"{caminho}.{k}" if caminho else k) for k, v in value.items()}
    if isinstance(value, list):
        return [_lint(v, chave, caminho) for v in value]
    return value


# ── claims fortes do entregável (matéria do grounding, P3) ────────────────────
# Extraídas DETERMINISTICAMENTE da análise estruturada (sem LLM): recomendação,
# scores do ranking e riscos, nas variantes de seção de cada receita. O passo de
# grounding confere cada uma contra os artefatos da sessão.

_CLAIM_CAP = 10


def _claim_txt(v: Any) -> str | None:
    """Texto de verdade, ou None. `_MISSING` é ausência declarada — mandá-la ao
    grounding faria o verificador procurar lastro para campo que ninguém preencheu."""
    return v.strip() if isinstance(v, str) and v.strip() and v.strip() != _MISSING else None


def _claims_da_recomendacao(analysis: dict) -> list[str]:
    """A headline + racional, nas três variantes de nome por receita."""
    out: list[str] = []
    for sec, nome_k, rac_k in (
        ("sintese", "nome_da_recomendacao", "racional"),
        ("recomendacao", "principal", "racional"),
        ("veredito", "opcao_recomendada", "racional"),
    ):
        s_ = analysis.get(sec)
        if not isinstance(s_, dict):
            continue
        nome, rac = _claim_txt(s_.get(nome_k)), _claim_txt(s_.get(rac_k))
        if nome:
            out.append(f"Recomendação: {nome}" + (f". Racional: {rac}" if rac else ""))
    return out


def _claims_da_recomendacao_estrategica(analysis: dict) -> list[str]:
    """A peça central do entregável de crise: postura + síntese, e o custo de
    inação — o número que o cliente vai citar."""
    re_ = analysis.get("recomendacao_estrategica")
    if not isinstance(re_, dict):
        return []
    out: list[str] = []
    postura, sint = _claim_txt(re_.get("postura")), _claim_txt(re_.get("sintese_executiva"))
    if postura or sint:
        out.append(
            "Recomendação estratégica"
            + (f" ({postura})" if postura else "")
            + (f": {sint}" if sint else "")
        )
    custo = _claim_txt(re_.get("custo_de_inacao"))
    if custo:
        out.append(f"Custo de inação: {custo}")
    return out


def _claims_dos_scores(analysis: dict) -> list[str]:
    """Os scores do ranking — o numérico que o cliente vai citar."""
    d = analysis.get("decisao")
    if not isinstance(d, dict):
        return []
    return [
        f"Score na matriz: «{r['ideia']}» = {r['score']}"
        for r in d.get("ranking") or []
        if isinstance(r, dict) and _claim_txt(r.get("ideia"))
        and isinstance(r.get("score"), (int, float))
    ]


def _claims_dos_sizings(analysis: dict) -> list[str]:
    """Sizing declarado de cada conceito (o `sizing` é string numas receitas e
    dict com `estimativa` noutras)."""
    conceitos = analysis.get("conceitos")
    if not isinstance(conceitos, list):
        return []
    out: list[str] = []
    for c in conceitos:
        if not isinstance(c, dict) or not _claim_txt(c.get("nome")):
            continue
        szg = c.get("sizing")
        sizing = _claim_txt(szg.get("estimativa")) if isinstance(szg, dict) else _claim_txt(szg)
        if sizing:
            out.append(f"Sizing de «{c['nome']}»: {sizing}")
    return out


def _texto_do_risco(r: Any) -> str | None:
    """O risco é string numas receitas e dict com `risco` noutras."""
    return _claim_txt(r.get("risco")) if isinstance(r, dict) else _claim_txt(r)


def _claims_do_plano(analysis: dict) -> list[str]:
    """`plano.riscos` — a forma do workshop."""
    p = analysis.get("plano")
    if not isinstance(p, dict):
        return []
    return [
        f"Risco apontado: {risco}"
        for r in p.get("riscos") or []
        if (risco := _texto_do_risco(r))
    ]


def _claims_por_conceito(analysis: dict) -> list[str]:
    """`riscos.por_conceito` — a forma do comitê, com as três dimensões."""
    ri = analysis.get("riscos")
    if not isinstance(ri, dict):
        return []
    return [
        f"Risco ({k}) de «{r.get('conceito', '?')}»: {risco}"
        for r in ri.get("por_conceito") or []
        if isinstance(r, dict)
        for k in ("regulatorio", "mercado", "tecnico")
        if (risco := _texto_do_risco(r.get(k)))
    ]


def _claims_dos_riscos(analysis: dict) -> list[str]:
    """Riscos nomeados, nas duas formas que as receitas usam."""
    return [*_claims_do_plano(analysis), *_claims_por_conceito(analysis)]


def _extract_claims(analysis: dict) -> list[str]:
    """As afirmações do entregável que vão ao grounding, capadas em `_CLAIM_CAP`.

    Cada bloco abaixo é uma família de afirmação que o cliente vai citar de volta
    — e é exatamente por isso que ela precisa de lastro nos registros das fases.
    """
    return [
        *_claims_da_recomendacao(analysis),
        *_claims_da_recomendacao_estrategica(analysis),
        *_claims_dos_scores(analysis),
        *_claims_dos_sizings(analysis),
        *_claims_dos_riscos(analysis),
    ][:_CLAIM_CAP]


def _call_verify(verify_fn: Any, text: str, claims: list[str]) -> dict | None:
    """Chama o quality-gate passando as claims quando a assinatura aceita
    (verify_fn(texto, claims)); callbacks legados de 1 argumento seguem valendo."""
    try:
        n_params = len(inspect.signature(verify_fn).parameters)
    except (TypeError, ValueError):
        n_params = 1
    return verify_fn(text, claims) if n_params >= 2 else verify_fn(text)


def _projection(meta: dict, analysis: dict) -> str:
    """O texto que o verificador independente vê: o CONTEÚDO do entregável final
    (pós-estruturação e normalização), seção a seção — o que o receptor recebe.
    Antes o verificador via o prior bruto truncado por slice e reprovava o
    entregável por defeitos do próprio input (corte no meio da síntese).

    A REGRA, que custou um defeito para aprender: só entra aqui o que o leitor
    recebe. `decisao.nota_discrepancias` era autodiagnóstico do motor que nenhuma
    superfície publicava, e enquanto ele entrava o verificador reprovava com item
    ALTA por "o texto admite conflito interno" (medido em 7ce3bd23e0c4, rebuild
    de 2026-08-07) — o gate julgando texto que o receptor nunca vê. O campo saiu
    do contrato em 2026-08-11 e o recorte especial saiu junto; quem for adicionar
    campo de diagnóstico ao contrato tem de decidir o mesmo de novo."""
    parts = [
        f"Entregável final da sessão do time «{meta.get('squad', '')}».",
        f"Desafio: {meta.get('question', '')}",
    ]
    for k, v in analysis.items():
        parts.append(f"\n## {k}\n{json.dumps(v, ensure_ascii=False, indent=1)}")
        if k == "decisao":
            parts.append(_legenda_da_matriz(v))
    return "\n".join(parts)


def _legenda_da_matriz(decisao: object) -> str:
    """O que o documento RENDERIZADO diz sobre a matriz e o JSON não diz.

    A projeção despejava o `analysis` cru, então a legenda de critérios e a
    fórmula do total — que estão na `<caption>` da tabela e o receptor lê —
    nunca chegavam ao verificador. Ele reprovava em "Score normalizado e
    recomputável" ("nenhuma fórmula de normalização é declarada") e em
    "Completude e canonicidade das lentes" ("não declara nem comprova que são
    exatamente o conjunto canônico") com os dados CERTOS na frente: na sessão
    6527b12c4b50 as seis linhas recompunham exatamente, célula por célula.

    Determinístico e derivado do próprio `analysis`: não é o LLM afirmando que
    está correto, é a projeção mostrando a conta que o template mostra.
    """
    if not isinstance(decisao, dict):
        return ""
    criterios = [
        str(c.get("nome", "")).strip()
        for c in (decisao.get("criterios") or [])
        if isinstance(c, dict) and str(c.get("nome", "")).strip()
    ]
    if not criterios:
        return ""
    n = len(criterios)
    linhas = [
        "\n### Legenda da matriz (como o entregável a apresenta ao leitor)",
        f"As colunas C1…C{n} são, nesta ordem e com peso igual: "
        + ", ".join(f"C{i}={c}" for i, c in enumerate(criterios, 1))
        + ".",
        "Cada célula é uma nota inteira de 1 a 5. O Total de cada conceito é o "
        "score normalizado de 0 a 100, pela fórmula "
        + SCORE_FORMULA_COM_N.format(n=n, den=5 * n) + ".",
    ]
    # A conta escrita por extenso, linha a linha: com ela o verificador não
    # precisa confiar na fórmula, ele confere.
    for r in decisao.get("matriz") or []:
        if not isinstance(r, dict):
            continue
        cels = [c for c in (r.get("celulas") or []) if isinstance(c, (int, float))]
        if len(cels) != n:
            continue
        soma = sum(cels)
        linhas.append(
            f"- {r.get('ideia', '')}: {' + '.join(str(c) for c in cels)} = {soma}; "
            f"round(100 × {soma} / {5 * n}) = {round(100 * soma / (5 * n))} "
            f"(Total declarado: {r.get('total')})"
        )
    return "\n".join(linhas)


# ── inventário de fontes: o dado que sustenta o chip do leitor ───────────────
# Weekly 2026-08-07: a rastreabilidade tem que ficar VISÍVEL e discreta ("tratar
# visualmente as fontes… para não interromper a leitura do texto principal"),
# não apagada. Hoje ela é apagada: o render remove [fonte: …] do texto corrido
# (frontend/src/features/aira-squad/lib/readout.ts). Este inventário não muda
# isso — a tag continua saindo da prosa —, ele dá ao front uma lista de
# referências navegáveis para pendurar ao lado do texto.
#
# Só tag [fonte: …]. Premissa é suposição declarada pelo time, não documento:
# não há para onde levar o leitor, e o render já a converte em prosa entre
# parênteses.

# O regex é o `_FONTE_TAG_RE` da régua de fonte (l. 945), de propósito: chip e
# gate têm que enxergar exatamente a mesma tag. Um regex paralelo aqui seria o
# mesmo defeito de classe do env Jinja próprio do kit — caminho que driftou.
_PARECE_ARQUIVO = re.compile(r"\.(md|markdown|txt|pdf)\s*$|/", re.IGNORECASE)


def _strings_de(valor: Any):
    """Todo texto dentro da análise estruturada, em profundidade."""
    if isinstance(valor, str):
        yield valor
    elif isinstance(valor, dict):
        for v in valor.values():
            yield from _strings_de(v)
    elif isinstance(valor, list):
        for v in valor:
            yield from _strings_de(v)


def _rotulo_do_filename(ref: str) -> str:
    """Nome humano derivado do CAMINHO. Último recurso — ver `_rotulo_de_fonte`.

    Não é bom: o filename é minúsculo e sem acento, então
    'monetizacao-pos-consentimento.md' sai 'Monetizacao pos consentimento'.
    Serve para o que não existe em disco (fonte citada que o modelo inventou, ou
    corpus indisponível), onde qualquer coisa é melhor que o caminho cru.
    """
    base = ref.strip().strip("`").split("/")[-1]
    base = re.sub(r"\.(md|markdown|txt|pdf)$", "", base, flags=re.IGNORECASE)
    base = base.replace("-", " ").replace("_", " ").strip()
    return (base[:1].upper() + base[1:]) if base else ref.strip()


def _titulos_do_disco() -> dict[str, str]:
    """{nome do arquivo → título escrito dentro dele}, para os rótulos do chip.

    Lido uma vez por build e não por tag: são ~25 arquivos e uma sessão cita a
    mesma fonte muitas vezes. Fail-soft como `_fontes_do_disco`, pela mesma
    razão — o inventário é enfeite de leitura, não pode derrubar o entregável se
    o corpus estiver fora do alcance.
    """
    out: dict[str, str] = {}
    base = os.path.join(config.CREW_SKILL_DIR, "library", "knowledge", "dossiers")
    try:
        for slug in os.listdir(base):
            d = os.path.join(base, slug)
            if not os.path.isdir(d):
                continue
            for fn in os.listdir(d):
                if not fn.endswith(".md"):
                    continue
                try:
                    with open(os.path.join(d, fn), encoding="utf-8") as f:
                        titulo = dossier.slice_title(f.read())
                except OSError:
                    continue
                if titulo:
                    out[fn.lower()] = titulo
    except OSError:
        return {}
    return out


_SEPARADOR_DE_TITULO = re.compile(r"\s{1,20}[—–]\s{1,20}|\s{1,20}-\s{1,20}")


def _sem_acento(s: str) -> str:
    return "".join(
        c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn"
    )


def _rotulo_curto(titulo: str, dossie: str) -> str:
    """O título do arquivo cortado no que serve a um CHIP.

    Medido no corpus real: os títulos são bons, mas longos e prefixados pelo
    nome do dossiê — 'Setor Financeiro — Players e Movimentos Competitivos'.
    Num entregável que já é todo daquele dossiê, o prefixo é a mesma palavra
    repetida em todo chip, e o rótulo inteiro não cabe.

    Regra, aplicada ao primeiro segmento antes do travessão:

      · se ele é o próprio dossiê, o rótulo é o RESTO
        ('Setor Financeiro — Players e Movimentos' → 'Players e Movimentos');
      · se não é, o rótulo é ELE
        ('Mercado Financeiro para PMEs — Estrutura, Dinâmica…' → 'Mercado
        Financeiro para PMEs'), porque o que vem depois do travessão é a lista
        de assuntos, não o nome do documento.

    Sem travessão, o título inteiro. Nunca devolve vazio.
    """
    partes = [p.strip() for p in _SEPARADOR_DE_TITULO.split(titulo.strip(), maxsplit=1)]
    if len(partes) < 2 or not partes[1]:
        return titulo.strip()
    slug_do_primeiro = re.sub(r"[^a-z0-9]+", "-", _sem_acento(partes[0]).lower()).strip("-")
    return partes[1] if slug_do_primeiro == dossie.strip().lower() else partes[0]


def _rotulo_de_fonte(ref: str, titulos: dict[str, str] | None = None) -> str:
    """Nome humano da fonte, como o leitor deve vê-la.

    Preferência pelo `# Título` do próprio arquivo: é texto redigido, com acento
    e com maiúscula onde deve — 'setor-financeiro/comportamento-pme.md' vira
    'Comportamento do Cliente PME' e não 'Comportamento pme'. O caminho só entra
    quando o arquivo não existe ou não tem título.
    """
    limpo = ref.strip().strip("`")
    partes = limpo.split("/")
    arquivo = partes[-1].lower()
    do_disco = (titulos or {}).get(arquivo)
    if not do_disco:
        return _rotulo_do_filename(ref)
    return _rotulo_curto(do_disco, partes[0] if len(partes) > 1 else "")


# Uma tag pode empacotar mais de uma citação ("a.md; fonte: b.md" — visto em
# 4910aa63a7f8, onde a ref concatenada chegou CRUA ao chip do leitor), e pode
# carregar um G-id de cluster no lugar de documento ("G2, partnership
# specialist", b9928a0fa219 — a lente citou o bloco de outro agente como
# fonte). O inventário é superfície de LEITOR: separa a citação composta nas
# partes e descarta o que não é fonte. A régua do GATE
# (`_e_referencia_de_dossie`) não muda: ela já exclui compostas de propósito,
# e mexer nela mexe em veredito.
_G_ID_DE_CITACAO_RE = re.compile(r"^\s*G\d+\s*(?:[,:;–—-]|$)")


def _refs_da_citacao(valor: str) -> list[str]:
    """As citações individuais dentro do conteúdo de UMA tag [fonte: …]."""
    out: list[str] = []
    for parte in valor.split(";"):
        ref = re.sub(r"^\s*(?:fonte|premissa)\s*:\s*", "", parte, flags=re.IGNORECASE)
        ref = ref.strip().strip("`").strip()
        if not ref or _G_ID_DE_CITACAO_RE.match(ref):
            continue
        out.append(ref)
    return out


def _referencia_navegavel(ref: str, titulos: dict) -> dict:
    """Uma citação vira o chip que o front renderiza.

    `dossie`/`arquivo` separados, e não só o `ref` colado: é com eles que o chip
    monta a rota (/api/knowledge/{dossie}/{arquivo}), e fatiar a string no front
    duplicaria a regra de quem é pasta e quem é arquivo — a mesma classe de
    defeito do env Jinja próprio do kit. Vazios quando a citação não tem barra
    (fonte que não é documento).
    """
    chave = ref.lower()
    partes = ref.split("/")
    return {
        "id": re.sub(r"[^a-z0-9]+", "-", chave).strip("-"),
        "rotulo": _rotulo_de_fonte(ref, titulos),
        "ref": ref,
        "dossie": partes[0] if len(partes) > 1 else "",
        "arquivo": partes[-1] if len(partes) > 1 else "",
        "tipo": "dossie" if _PARECE_ARQUIVO.search(ref) else "registro",
        "ancora": None,
    }


def _ancora_nos_artefatos(vistos: dict[str, dict], artifacts: list | None) -> None:
    """A âncora é o artefato `NN-*.md` da sessão que cita a MESMA fonte — é para
    lá que o chip leva. Primeiro artefato que cita ganha; a árvore de arquivos da
    sessão é o único destino real hoje."""
    for a in artifacts or []:
        alvo = getattr(a, "artifact", None) or getattr(a, "phase_id", None)
        texto = (getattr(a, "text", "") or "").lower()
        if alvo is None or not texto:
            continue
        for chave, item in vistos.items():
            if item["ancora"] is None and chave in texto:
                item["ancora"] = str(alvo)


def _inventario_de_fontes(analysis: dict, artifacts: list | None) -> list[dict]:
    """As fontes citadas no entregável, como referências navegáveis.

    `ancora` é o artefato `NN-*.md` da sessão que cita a MESMA fonte: é para lá
    que o chip leva. A árvore de arquivos da sessão é o único destino real hoje
    — não há rota de dossiê no backend (`routes/` tem health, sessions, squads)
    e a seção Conhecimento da biblioteca roda em mock.
    """
    # Ordem de primeira aparição: estável entre builds, e o front não reordena.
    titulos = _titulos_do_disco()
    vistos: dict[str, dict] = {}
    for texto in _strings_de(analysis):
        for valor in _FONTE_TAG_RE.findall(texto):
            for ref in _refs_da_citacao(valor):
                vistos.setdefault(ref.lower(), _referencia_navegavel(ref, titulos))
    _ancora_nos_artefatos(vistos, artifacts)
    return list(vistos.values())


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
    "vazia), use null — NUNCA invente, suponha ou complete de cabeça. Quando um "
    "dado dos registros carrega uma tag [fonte: …] ou [premissa: …], copie a tag "
    "junto do dado, imediatamente após ele — a tag é o lastro do dado; nunca a "
    "descarte nem crie tag para dado que não a tem. "
    + NO_DASH_RULE
    + " Responda só o JSON, sem comentários."
)


# Régua de escrita comum aos campos de PROSA — a mesma que o designer aprovou no
# `resumo_do_conceito` e na recomendação v3 (revisão do Edu, 2026-08-07: "o
# conteúdo tá lá, só tá escrito de maneira enrolada"). Vive numa constante e não
# copiada por hint: instrução longa duplicada incha o prior sem mudar
# comportamento, e a versão que diverge é a que passa a mentir.
#
# As duas formas aqui são NÃO TRANSCREVÍVEIS de propósito — declarar o LEITOR
# (que é um trabalho, não um molde de frase) e regra gramatical. Instrução que
# descreve o DESENHO da frase o modelo copia para a resposta: medido em
# 7ce3ab000new (2026-08-07), 3 ecos literais antes da cerca do <schema>.
_REGRA_DE_ESCRITA = (
    "ESCRITA (vale para todo campo de texto desta seção): escreva para quem NÃO "
    "esteve na sessão e não conhece o jargão do time. NOMEIE as coisas — o "
    "público, o gatilho, o mecanismo, o canal — em vez de qualificá-las; elogio "
    "abstrato não conta como conteúdo, e frase que serviria para qualquer outro "
    "conceito deve ser reescrita. Cada frase tem um sujeito que AGE e um verbo "
    "de ação: quem faz o quê. Verbo de ligação seguido de lista de atributos "
    "('é uma X com A, B e C') é o que produz a frase de sessenta palavras que "
    "ninguém lê — não use. Nenhuma frase passa de 30 palavras. "
)

# Corte de prolixidade (Weekly 2026-08-07: "evitar que a IA sinta a necessidade
# de incluir tudo e se torne prolixa"). O corte é por REPETIÇÃO, nunca por
# orçamento: um teto por campo competiria com a exigência de completude do
# quality-gate — e perderia. O reparo reusa estes hints e anexa as correções do
# juiz DEPOIS deles, com a moldura "correções OBRIGATÓRIAS" (`_run_wave(extra=)`,
# ~l. 2295); foi assim que "Pela lente do X…" entrou, 0 → 0 → 6 ocorrências só
# depois do reparo rodar. Dizer O QUE APAGAR não pressiona contagem de item;
# dizer QUANTO PODE FICAR pressiona, e o que cede é a lista que o gate conta.
_NAO_REPITA = (
    "NÃO REPITA o que outra seção do mesmo entregável já mostra — o leitor tem "
    "o documento inteiro à frente, e a segunda vez que um dado aparece não "
    "acrescenta nada e ainda arrisca divergir da primeira. "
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
        "do efeito; viabilidade = facilidade de executar; esforço = custo de "
        "executar — preencha os que o formato pedir). Use números DISTINTOS por "
        "ideia que reflitam os registros; NUNCA copie os valores do exemplo. Se os "
        "registros não derem base para estimar, deixe-os null. "
        "Na matriz, o `total` de cada ideia é o score normalizado de 0 a 100: "
        f"{SCORE_FORMULA}, todos os critérios com o mesmo peso — calcule a partir "
        "das células, não copie o total do exemplo. "
        f"({SCORE_FORMULA_PESOS.capitalize()}.) "
        "Duas ideias DISTINTAS não podem ter células "
        "e total IDÊNTICOS: pontue cada uma pela sua própria evidência. "
        "Quando o formato pedir células na escala 1 a 5, TODA célula é 1, 2, 3, "
        "4 ou 5 — nunca 0, nunca nota 0-100 na célula. Conceito ELIMINADO pelo "
        "avaliador (violação crítica sem mitigação) não entra na matriz nem no "
        "ranking: vai para a lista de eliminados (conceito + motivo), quando o "
        "formato a declarar. "
        # As lentes da priorização escrevem `justificativa` por conceito (uma
        # linha, com a tag de fonte quando o dado tem lastro). Eram 30 racionais
        # gerados e descartados, porque o schema não tinha onde pô-los e o
        # extrator não sabia procurá-los — e o gate reprovava em "Justificativa
        # por célula presente" por ausência do que a sessão produziu.
        "Quando o formato pedir `justificativas` na matriz, é UMA por célula, na "
        "MESMA ordem dos critérios: copie o racional de 1 linha que a lente "
        "daquele critério escreveu para aquele conceito nos registros, com a tag "
        "[fonte: …]/[premissa: …] que vier junto. Nunca invente racional para "
        "célula que não tem um: use null naquela posição."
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
        _REGRA_DE_ESCRITA +
        "O brief nasce do enquadramento e da leitura setorial. desafio_qualificado é o "
        "desafio REESCRITO com precisão após a leitura, não a pergunta original. "
        "como_podemos é a frase 'Como podemos…' que a leitura setorial produziu, "
        "copiada dos registros — o reenquadramento do desafio à luz do que as lentes "
        "revelaram; null quando os registros não a trazem, NUNCA inventada aqui. "
        "contexto_de_mercado sintetiza players, movimentos competitivos e o contexto "
        "regulatório que os registros citam."
    ),
    "conceitos": (
        _REGRA_DE_ESCRITA +
        "Um item por conceito clusterizado/priorizado nos registros, na ordem do ranking "
        "(rank 1 = vencedor; score da matriz de priorização). conceito usa o "
        "**resumo_do_conceito:** do refinamento quando os registros o trouxerem — é o "
        "texto já escrito para o leitor —, condensado ao tamanho do campo; na falta "
        "dele, a síntese unificada da oportunidade do clustering. justificativa vem do "
        "texto real daquele conceito. maturidade usa exatamente um destes valores, conforme a "
        "avaliação de refinamento: exploratório, validável ou pronto para piloto. sizing "
        "usa a estimativa E a premissa central citadas nos registros, NUNCA números sem "
        "fonte. proximo_passo é a ação concreta citada para aquele conceito. Em lentes, "
        "as notas 1 a 5 DAQUELE conceito por lente, iguais às células da matriz de "
        "priorização. impacto e esforco são 0 a 100 conforme a estimativa dos registros. "
        "parceiro_sugerido usa o parceiro e modelo citados, ou 'nenhum parceiro "
        "necessário' quando os registros o disserem. Em sizing, copie junto da "
        "estimativa a tag [fonte: …] ou [premissa: …] que o registro traz. "
        "Campo sem fonte fica null."
    ),
    "riscos": (
        _REGRA_DE_ESCRITA +
        "Uma linha em por_conceito para CADA conceito avaliado no refinamento e na "
        "priorização, com o risco regulatório e o de mercado mais críticos DAQUELE "
        "conceito (concretos e específicos, nunca genéricos). tecnico vem do risco de "
        "EXECUÇÃO que o Analista de Mercado registrou no refinamento (é a lente de "
        "Viabilidade que o cobre) — só quando os registros o citam, nunca inventado; "
        "nivel é alto, medio ou baixo conforme "
        "a avaliação; mitigacao usa a mitigação real ('isso seria mitigado se…'). Em "
        "premissas_criticas, liste TODAS as premissas declaradas pelos agentes nos "
        "registros (em substituição a dado ausente), uma por item. Todo número, "
        "norma ou métrica citada preserva a tag [fonte: …]/[premissa: …] herdada "
        "do registro, imediatamente após o dado."
    ),
    "recomendacao": (
        # Registro do destaque principal, decidido na revisão do Edu (2026-08-07)
        # sobre a sessão 7ce3bd23e0c4: "esses textos do destaque principal ainda
        # tô achando enrolados, com número no meio… tá meio críptico". A instrução
        # anterior ("a recomendação executiva em UMA frase: onde investir esforço e
        # capital agora") produzia exatamente isso — uma frase só, obrigada a
        # carregar dois conceitos e duas notas, encadeando apostos: "Priorizar
        # agora X, 90, como a frente principal…, mantendo Y, 83, apenas como
        # segunda onda condicionada". O molde que substitui é o do campo que já
        # sai legível nesta receita (`resumo_do_conceito`, fase 4): declarar O
        # LEITOR e proibir jargão. Número some daqui por proibição EXPLÍCITA —
        # é o que funcionou com o id de cluster, que a receita proíbe em letra e
        # saiu zero vezes no mesmo disparo.
        # A régua de escrita (leitor declarado + sintaxe) mora em
        # `_REGRA_DE_ESCRITA`: era daqui que ela vinha, e generalizá-la para as
        # outras seções de prosa sem duplicar o texto é o que a tirou daqui.
        _REGRA_DE_ESCRITA +
        "principal é o que abre o entregável para quem não esteve na sessão: qual "
        "oportunidade foi escolhida, o que ela é na prática e por que começar por "
        "ela agora. Elogio abstrato não conta como conteúdo ('valor percebido "
        "claro', 'monetização defensável', 'caminho de piloto visível' não dizem o "
        "que a coisa É). NENHUM número aqui: nem score da matriz, nem percentual, "
        "nem prazo (a matriz vem logo abaixo e é lá que o leitor lê a nota), e "
        "nunca id de cluster. "
        # A ordem é a que o Edu ditou: "O conceito funciona assim… Ele foi
        # priorizado por causa disso… Os riscos são…". A chamada nominal de
        # lentes ("Pela lente do X…") entrou pelo REPARO do quality-gate, não
        # pelo modelo: medido nas três versões do mesmo campo, 0 → 0 → 6
        # ocorrências depois que o reparo rodou. Ela troca a explicação do
        # conceito por uma lista de opiniões, e chegou a publicar lente vazia
        # ("Pela lente do Analisador de Padrões… não disponível").
        "racional sustenta a escolha para quem vai questioná-la — como isso "
        "funciona, por que esta e não outra, o que pode dar errado —, nessa ordem. "
        "NUNCA uma seção por lente ('Pela lente do X…'): as lentes já aparecem na "
        "matriz e nos bastidores, e lente sem contribuição não vira linha. "
        "Divergência entre lentes entra só quando muda a decisão. O racional "
        "responde às premissas "
        "críticas e pontos cegos registrados na sessão: a premissa que mais ameaça a "
        "recomendação aparece tratada (condição, salvaguarda ou monitoramento) no "
        "racional ou na condicao do conceito recomendado — nunca ignorada. Em "
        "recomendados e descartados, "
        "aloque cada conceito avaliado em exatamente um dos dois grupos, com "
        "condicao/motivo específicos daquele conceito. Em plano_de_acao, uma linha por "
        "conceito recomendado com a ação concreta citada nos registros, o responsavel "
        "sugerido (papel ou área citada, ex.: 'Diretoria de Produtos Digitais' — nunca "
        "pessoa inventada) e o parceiro "
        "envolvido ('não aplicável' quando não houver), conforme os "
        "registros; campo sem fonte fica null. "
        # Decisão do designer, 2026-08-06: a rubrica exige UMA primeira ação e a
        # receita pedia uma linha por conceito recomendado. Agora as duas
        # coexistem — a primeira ação é única, o plano são os passos seguintes.
        "Em primeira_acao vai UMA só ação, a que destrava o conceito VENCEDOR: "
        "nunca uma lista, nunca frentes paralelas, nunca 'e também'. Em "
        "`recursos` vão os que a organização já tem segundo os registros, nunca "
        "orçamento novo. "
        # Critério de sucesso qualitativo: a sessão não tem base para meta, e
        # número inventado é pior do que critério sem número.
        "Em criterio_de_sucesso, escreva a comparação e a direção, nunca um "
        "número: `o_que_medir` é a métrica observável, `comparado_a` é a "
        "referência contra a qual medir (a prática atual, o mesmo público, o "
        "período anterior — o que os REGISTROS sustentarem) e "
        "`direcao` é para que lado o resultado prova a hipótese. NÃO escreva "
        "meta, percentual, limiar, prazo nem valor de investimento em nenhum "
        "desses campos, mesmo que os registros citem números soltos."
    ),
    # crisis-committee / simulacao-de-impactos (V1.8)
    "recomendacao_estrategica": (
        "postura é exatamente um destes: Proativa, Defensiva-Preventiva ou "
        "Monitoramento, ancorada nos impactos de maior severidade. sintese_executiva "
        "tem 2 a 3 frases ligadas a esses impactos. acoes_prioritarias lista de 3 a 5 "
        "ações REAIS dos registros (acao, responsavel por área/papel, prazo, esforco "
        "Baixo/Médio/Alto). custo_de_inacao descreve o que acontece se nada for feito, "
        "quantificado quando os registros derem base. confianca é Alta, Média ou Baixa. "
        "Campo sem fonte nos registros fica null."
    ),
    "mapa_impactos": (
        "Um item por impacto priorizado (5 a 8 no total), derivado da deliberação do "
        "painel: area é onde o impacto recai; descricao tem 1-2 frases específicas ao "
        "cenário (nomeando produto, processo ou segmento real); horizonte é exatamente "
        "um destes: imediato, curto prazo, medio-longo prazo; severidade e probabilidade "
        "são alta, media ou baixa; acao_dependencia diz o que precisa acontecer a seguir "
        "e de qual área depende. Sem fonte nos registros, deixe a lista vazia."
    ),
}

# Hint de `bastidores` do opportunity-committee: o schema dessa receita tem campos
# próprios (leitura_setorial, voz_cliente…) e o hint genérico de `bastidores` acima
# (ideias_por_participante etc.) instruiria campos que NÃO existem aqui — instrução
# ativa que confunde o modelo local. Selecionado por forma em _hint_for.
_HINT_BASTIDORES_COMITE = (
    # Storytelling pedido na Weekly de 2026-08-07: "explicando o que foi feito em
    # cada fase, em vez de apenas despejar os resultados". A instrução anterior
    # ("Resuma fiel ao que cada fase PRODUZIU") era literalmente o despejo, e o
    # resultado media: `pressao` com 1226 palavras em 32 frases, a maior com 131,
    # no formato "Em <conceito>, <Lente> defendeu…, <Lente> pressionou…" repetido
    # por 7 conceitos — a matriz transposta em prosa. Bastidores era 84% de toda
    # a prosa do entregável (2696 de 3211 palavras, sessão 7ce3ab000new).
    "Esta seção CONTA O PERCURSO da sessão para quem não participou dela. Cada "
    "campo narra uma fase: o que ela fez e o que ela DESCOBRIU — não o "
    "inventário do que ela emitiu. Onde as lentes convergiram, onde colidiram e "
    "o que a colisão mudou é o conteúdo desta seção; o que a fase apenas listou "
    "pertence às outras. "
    "leitura_setorial: o que a leitura do setor revelou de contexto competitivo "
    "e regulatório. voz_cliente: quem é o público e qual dor decidiu o "
    "enquadramento. inventario_conceitos: de onde vieram as ideias e que padrão "
    "elas formaram. pressao: onde as lentes concordaram, onde colidiram e o que "
    "a crítica mudou nos conceitos. viabilidade: o que sustenta ou derruba os "
    "modelos avaliados. parcerias (quando o campo existir): que tipo de parceiro "
    "o desafio exige, e por quê. "
    + _NAO_REPITA +
    "Aqui isso significa: a nota de cada conceito está na matriz, o risco por "
    "conceito está na seção de riscos, e o racional de cada célula está na "
    "própria matriz. Chamada nominal conceito a conceito, lente a lente ('Em "
    "<conceito>, <Lente> defendeu…, <Lente> apontou…'), reescreve a matriz em "
    "prosa: não faça. Cite uma lente pelo nome só quando a posição DELA, "
    "especificamente, mudou a decisão. "
    # O bug que esta regra fecha: os bastidores herdavam nota do `## Resumo` da
    # fase 5 e ela envelhecia. Em 7ce3ab000new a prosa dizia 93 para os dois
    # líderes enquanto a matriz calculava 90 e 83 — o entregável se contradizia
    # sozinho e o quality-gate reprovava em "Consistência interna". A
    # reconciliação numérica normaliza matriz, ranking e cards; não alcança
    # prosa. Então prosa não publica número de matriz.
    "NENHUMA NOTA nesta seção: não escreva score, total nem posição de ranking — "
    "número de matriz vive na matriz, e a prosa que o repete envelhece quando a "
    "matriz é recalculada. "
    "Campo sem fase correspondente nos registros fica null."
)


def _hint_for(key: str, schema: Any) -> str:
    """Hint da seção, sensível à forma: chaves compartilhadas entre receitas com
    schemas diferentes (bastidores) escolhem o hint pelo subcampo discriminante."""
    if key == "bastidores" and isinstance(schema, dict) and "leitura_setorial" in schema:
        return _HINT_BASTIDORES_COMITE
    return _SECTION_HINTS.get(key, "")


def _section_prompt(
    challenge: str, fragment: dict, prior: str, members: list[str] | None = None,
    extra: str = "",
) -> str:
    keys = list(fragment)
    hint = " ".join(h for k in keys if (h := _hint_for(k, fragment[k]))).strip()
    if extra:
        hint = f"{hint} {extra}".strip()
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
    # ── PREFIXO ESTÁVEL ────────────────────────────────────────────────────
    # Desafio e registros vêm ANTES da tarefa de propósito, e a ordem é
    # load-bearing em dois eixos.
    #
    # 1. Cache de prefixo. "A minimum of 1,024 tokens in length. The first 1,024
    #    tokens in the prompt must be identical. […] A single character
    #    difference in the first 1,024 tokens results in a cache miss"
    #    (OpenAI/Azure, prompt caching). Com a tarefa na frente, os prompts
    #    divergiam no token ~40 — o `keys` e o `hint` são justamente o que muda
    #    entre fragmentos — e `cached_tokens` era ESTRUTURALMENTE zero. O prior
    #    é 93-95% da entrada e é byte-idêntico entre a estruturação de um
    #    fragmento e o REPARO do mesmo fragmento, que roda ~90s depois (dentro
    #    da janela in-memory de 5-10 min). São 14 chamadas por sessão, não 7:
    #    metade delas passa a ler cache em vez de reprocessar ~20k tokens.
    #    No crisis-committee, onde NENHUMA seção tem fonte focada, os 7
    #    fragmentos compartilham o mesmo prior — o prefixo vira comum a todos.
    #
    # 2. Recência. A mesma doc: "Place stable or repeated content at the
    #    beginning of the prompt and dynamic content at the end." A instrução
    #    específica da seção e o contrato de saída ficam colados no fim, que é
    #    onde a aderência é maior em contexto longo. Nada foi removido nem
    #    acrescentado: é a MESMA informação, na ordem recomendada.
    #
    # Consequência a respeitar em qualquer mudança futura: tudo o que varia por
    # fragmento (keys, hint, extra, schema) fica DEPOIS do prior. Ligar
    # `response_format` por fragmento aqui mataria o cache das 14 chamadas — o
    # schema de structured output é anexado como PREFIXO do system message.
    return (
        f'Desafio: "{challenge}".\n\n'
        f"Registros das fases (única fonte de verdade):\n{prior or '(nenhum)'}\n\n"
        # ── PARTE VOLÁTIL (varia por fragmento) ─────────────────────────────
        f"Você preenche UMA parte do entregável final: {', '.join(keys)}. "
        f"{hint}{members_line}\n\n"
        "Devolva SOMENTE um objeto JSON com EXATAMENTE as chaves e os tipos do "
        "bloco abaixo. "
        # Mesma cerca do `_output_contract` (runner), pelo mesmo motivo e com a
        # mesma prova: "o conteúdo abaixo é ilustrativo" é ressalva fraca e não
        # segura. Medido em 7ce3ab000new (2026-08-07): o valor do campo
        # `recomendacao.principal` no context.json descrevia a estrutura da
        # frase, e a saída veio com o vocabulário DA DESCRIÇÃO ("O conceito
        # funciona…", "A organização ganha…") em vez do conteúdo da sessão. O
        # que separa forma de conteúdo é marcador sintático + verbo de
        # proibição, não um parêntese.
        "O bloco é FORMA, não conteúdo: cada valor DESCREVE o que entra naquele "
        "campo. Nada de dentro de <schema> pode aparecer na sua resposta — nem as "
        "palavras, nem o desenho das frases. Substitua cada valor pelo que os "
        "registros trazem, ou null se faltar; em listas, inclua TODOS os itens, "
        "não só um. "
        "REGRA DE LASTRO: todo dado específico (número, valor, %, norma, métrica) "
        "que você copiar dos registros leva junto, no mesmo campo, a tag "
        "[fonte: …] ou [premissa: …] que o registro traz após o dado — nunca a "
        "descarte. A tag IDENTIFICA a origem — o arquivo do dossiê, ou a "
        "suposição em poucas palavras — e NUNCA repete a frase à qual está "
        "colada: tag que reescreve o próprio texto não acrescenta lastro "
        "nenhum e não deve ser escrita.\n"
        f"<schema>\n{json.dumps(fragment, ensure_ascii=False, indent=2)}\n</schema>"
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


_PROVENIENCIA: dict | None = None


def _proveniencia() -> dict:
    """As entradas que o `crew.db` NÃO guarda, e sem as quais o prompt do
    entregável não é reconstruível FIELMENTE depois.

    `_section_prompt` é função pura sobre (desafio, fragmento, prior), e medido:
    ela reproduz com 0,05% de desvio o prompt que o motor de HOJE mandaria. O que
    ela NÃO reproduz é o de ontem — reaplica o código atual e os tetos atuais
    sobre artefatos antigos. Foi assim que um levantamento desta revisão errou a
    mediana de estruturação em 14%, atribuindo ao passado um número do presente.

    Guardado ao lado do `sha` do prompt, isto torna a diferença DETECTÁVEL em vez
    de invisível: quando uma reconstrução não bater com o `sha`, estes campos
    dizem por quê — mudou o código, ou mudou um teto.
    """
    global _PROVENIENCIA
    if _PROVENIENCIA is None:
        try:
            with open(__file__, "rb") as f:
                codigo = hashlib.sha256(f.read()).hexdigest()[:12]
        except Exception:  # proveniência não derruba sessão
            codigo = ""
        _PROVENIENCIA = {
            "codigo": codigo,
            "cap_secao": config.SYNTH_PRIOR_SECTION_MAX_CHARS,
            "cap_prior": config.SYNTH_PRIOR_MAX_CHARS,
            "synth_max_tokens": config.SYNTH_MAX_TOKENS,
        }
    return _PROVENIENCIA


def _grava_prompt(sessao: str, alvo: str, system: str, user: str,
                  tentativas: int, ok: bool, extra_chars: int = 0) -> None:
    """O prompt do entregável na auditoria — o achado F1 de `09-fora-de-escopo`.

    Ele estava catalogado como **o item de maior alavancagem do backlog inteiro**
    ("sem ele nenhuma otimização do entregável é verificável") e foi arquivado
    como fora de escopo. O efeito colateral ficou registrado em outro arquivo sem
    ninguém ligar os dois: os itens 13/14 do `GRUPO-4` estão marcados
    **bloqueado** justamente por esta ausência. O conserto do bloqueio estava a
    uma pasta de distância.

    Grava o prompt LITERAL (para leitura humana no `logs.md`) e o `sha` com a
    proveniência (para reconstrução verificável). Os dois, e não um: o literal
    responde "o que o modelo leu"; o sha responde "isto ainda é o mesmo prompt?".

    Já está atrás de `CREW_AUDIT_LOG`, desligado por default — não muda custo de
    produção. E fail-soft: registrar não pode derrubar o que se registra.
    """
    if not sessao or not audit.enabled():
        return
    try:
        audit.record(
            sessao, "synthesis", fragmento=alvo,
            system=system, user=user,
            sha=hashlib.sha256((system + user).encode("utf-8")).hexdigest()[:16],
            chars_in=len(system) + len(user), extra_chars=extra_chars,
            tentativas=tentativas, ok=ok, **_proveniencia(),
        )
    except Exception:
        logger.debug("registro do prompt de estruturação falhou", exc_info=True)


def _structure_fragment(
    synth_provider: LLMProvider, challenge: str, fragment: dict, prior: str,
    members: list[str] | None = None, extra: str = "",
    conta_tentativas: Callable[[int], None] | None = None, sessao: str = "",
    usage_id: UsageIdentity | None = None,
) -> dict:
    """Estrutura UM fragmento (uma ou mais chaves de topo) a partir do prior.
    Retorna só as chaves pedidas, ou {} se falhou após as tentativas — falha
    isolada, nunca derruba as outras seções. `extra` é orientação adicional
    (vencedor da priorização, correções do verificador).

    `conta_tentativas` recebe quantas chamadas de LLM esta estruturação
    realmente custou. Sem ele a retentativa era INVISÍVEL: o `timing.record` de
    quem chama fica fora deste laço, então um fragmento que falhou o parse e
    refez gravava um evento e cobrava dois prompts. É um fator de até
    `_SYNTH_RETRIES + 1` por chamada que nenhuma medição offline enxergava —
    e o prompt reenviado é o MESMO, byte a byte.

    `usage_id` é a identidade do ledger de custo. `None` (o default) mantém o
    comportamento anterior por inteiro: mede local, publica nada. Ele chega até aqui
    porque esta é a função que de fato chama o provider — é o único lugar em que a
    retentativa é visível, e cada tentativa é uma resposta cobrada."""
    prompt = _section_prompt(challenge, fragment, prior, members=members, extra=extra)
    keys = list(fragment)
    gastas = 0
    _reg = lambda ok: _grava_prompt(  # dois pontos de saída, uma linha
        sessao, "+".join(keys), _SYNTH_SYSTEM, prompt, gastas, ok, len(extra or "")
    )
    for attempt in range(_SYNTH_RETRIES + 1):
        gastas = attempt + 1
        try:
            # O contexto carrega a TENTATIVA: retentativa reenvia o mesmo prompt,
            # e sem isso as duas chamadas somariam num evento só.
            # A `operation` é aplicada AQUI, e não no call site: são quatro chamadores
            # (a onda e os três reparos por item), e derivar em cada um deles seria
            # quatro chances de carimbar a operação errada.
            with medindo(usage_id=usage_id.com_operacao(OP_SYNTHESIS) if usage_id else None,
                         session=sessao, fragmento="+".join(keys), bloco="synthesis",
                         tentativa=gastas):
                bruto = synth_provider.complete(_SYNTH_SYSTEM, prompt)
            picked = _pick_fragment(_extract_json(bruto), fragment)
        except Exception as exc:  # JSON inválido / LLM falhou → tenta de novo
            # Provider morto não é "tenta de novo": as N seções seguintes falham
            # igual e o entregável sai com todo campo em "não disponível", que
            # foi exatamente o que 528a923a5ccf gravou como concluído.
            if conta_tentativas is not None:
                conta_tentativas(gastas)
            raise_if_terminal(exc, onde=f"estruturação de {keys}")
            logger.warning(
                "estruturação de %s falhou (tentativa %d/%d): %s",
                keys, gastas, _SYNTH_RETRIES + 1, exc,
            )
            continue
        if conta_tentativas is not None:
            conta_tentativas(gastas)
        if picked:
            _reg(True)
            return picked
    _reg(False)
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
    # V1.8: a fase de refinamento virou parallel-inquiry (era anonymous-peer-review);
    # sem ela no prior focado, maturidade/sizing/proximo_passo saíam sem fonte.
    #
    # `synthesis` entrou em 2026-08-11 pelo `proximo_passo`, vazio em 5 de 15
    # sessões com dossiê inteiro. Medida a expressão "próximo passo / primeira
    # ação / plano de ação" por fase em 3 sessões: 6, 7 e 4 ocorrências na
    # síntese contra 0 ou 1 em todas as outras. O campo pede a ação concreta que
    # destrava o conceito, e o prior focado de `conceitos` era o único que não
    # via a fase que a escreve — o mesmo defeito que o comentário de `titulo`
    # abaixo descreve, noutro campo.
    "conceitos": ("converge-cluster", "anonymous-peer-review", "parallel-inquiry", "converge-decision-matrix", "synthesis"),
    "riscos": ("parallel-inquiry", "anonymous-peer-review", "converge-decision-matrix"),
    "recomendacao": ("converge-decision-matrix", "synthesis"),
    # Os ESCALARES de topo (título, contexto de uma linha) vão numa chamada só, e
    # sem entrada aqui ela caía no `full_capped` — que é o pior prior do lote por
    # um motivo estrutural: `runner.py:867` calcula o `prior` ANTES de a última
    # fase rodar, então a variável que sobra do laço e chega ao entregável NÃO
    # contém o artefato dela. Medido em 104 de 104 sessões concluídas: o título
    # do readout era escrito sem nunca ver a Síntese Executiva, enquanto
    # `recomendacao` — que mapeia `synthesis` — a recebia. Declarar a fonte
    # conserta a lacuna E encolhe a chamada (19.546 → 3.583 tokens em
    # 7ce3bd23e0c4): é ganho nos dois eixos, não troca.
    #
    # `bastidores` fica de FORA de propósito. A crítica adversarial mediu
    # n-gramas exclusivos das SETE fases no bastidores de 28 sessões, e o
    # `_HINT_BASTIDORES_COMITE` mapeia literalmente um campo por fase: qualquer
    # foco esfomeia um campo. Ele é a seção que legitimamente lê tudo.
    "titulo": ("frame-challenge", "synthesis"),
    "contexto_uma_linha": ("frame-challenge", "synthesis"),
}


def _sem_foco(fragment: dict, full_capped: str) -> str:
    """O fallback do prior completo, dito em voz alta.

    `_SECTION_SOURCES` é um dos catorze pontos em que o motor guarda conhecimento
    de receita específica — e é o ÚNICO cujo caminho de desconhecido custa caro
    em silêncio. Os outros treze falham inertes: seção sem hint não recebe hint,
    seção sem reconciliação não é reconciliada. Aqui, `.get(k, ())` vazio manda o
    prior INTEIRO, sem log e sem erro. É como o `crisis-committee` — um dos dois
    squads no ar — chegou a 7 fragmentos com 7 priors idênticos sem ninguém
    notar: o mapa mora no motor, longe do template que declara as seções.

    Enquanto o mapeamento não migrar para a receita (o campo `fields.readout_block`
    já existe em todas as 9 receitas e o loader o descarta — ver
    `.tasks/prompts-review/05-propostas/BACKLOG.md`), o mínimo é o custo aparecer
    no log de quem operar a sessão.
    """
    logger.info(
        "entregável: fragmento %s sem fonte focada; prior completo (%d chars)",
        "+".join(fragment) or "(vazio)", len(full_capped),
    )
    return full_capped


def _conta_altas(verification: dict | None) -> int:
    """Quantos itens `alta` o veredito traz — a severidade que reprova sozinha."""
    return sum(
        1
        for i in (verification or {}).get("itens") or []
        if isinstance(i, dict) and str(i.get("severidade", "")).strip().lower() == "alta"
    )


def _registra_reparo(
    *, session_id: str, motivo: str, dur_s: float,
    fragmentos: list[str], antes: str, n_altas_antes: int, depois: dict | None,
) -> None:
    """Registra o reparo COM o efeito dele, não só o custo.

    O evento antigo gravava duração, modo, motivo e fragmentos — tudo sobre o
    preço, nada sobre o resultado. Descobrir se a onda valeu a pena exigia
    reconstruir à mão os pares de evento `quality_gate` em volta de cada
    `repair`, e foi assim que se mediu o número que motiva este campo: em 11
    sessões reais o reparo geral do modo `full` **não converteu nenhum veredito**
    (11 de 11 seguiram `fail`) e em 3 delas o entregável saiu com MAIS dimensões
    em falha do que entrou — o reparo re-estrutura os 7 fragmentos e pode
    clobberar os que estavam bons (é o que os três `_ensure_*` logo acima
    existem para desfazer).

    Isso custa 15% dos tokens e 14% do relógio da sessão. Manter, encolher ou
    desligar o reparo é decisão de quem responde pelo selo — o que o motor deve
    é entregar a decisão como consulta, não como investigação. Daí
    `converteu`: True quando o veredito deixou de reprovar.
    """
    dep = str((depois or {}).get("veredito") or "")
    n_altas_depois = _conta_altas(depois)
    # `antes` vazio = não houve veredito de gate ANTES do reparo (o juiz caiu, ou
    # quem disparou foi só o dente determinístico). Não existe conversão a medir
    # ali, e afirmar `converteu=False` seria inventar um fracasso — fica `None`.
    converteu = (
        None if not antes else (antes == "fail" and dep in ("pass", "pass-com-ressalvas"))
    )
    # `mode` continua no evento, agora constante: o corpus histórico tem "fast" e
    # "full" no mesmo campo, e removê-lo quebraria as leituras que cruzam as duas
    # épocas. O modo do gate saiu em 2026-08-12; o campo é fóssil legível.
    timing.record(
        kind="repair", session=session_id, mode="full", dur_s=dur_s,
        fragmentos=len(fragmentos), veredito_antes=antes, veredito_depois=dep,
        itens_alta_antes=n_altas_antes, itens_alta_depois=n_altas_depois,
        converteu=converteu,
    )
    if converteu is False:
        logger.info(
            "reparo não converteu o veredito: %s → %s (itens alta %d → %d)",
            antes or "?", dep or "?", n_altas_antes, n_altas_depois,
        )
    if audit.enabled():
        audit.record(
            session_id, "repair", mode="full", motivo=motivo, dur_s=dur_s,
            fragmentos=fragmentos, veredito_antes=antes, veredito_depois=dep,
            itens_alta_antes=n_altas_antes, itens_alta_depois=n_altas_depois,
            converteu=converteu,
        )


def _focused_prior(fragment: dict, artifacts: list[PhaseArtifact], full_capped: str) -> str:
    """Prior só das fases que alimentam as seções do fragmento. Sem mapeamento ou
    sem fase casando, devolve o prior completo.

    O foco custa cache — os fragmentos divergem onde o prior começa, e sem prefixo
    comum a segunda chamada não tem o que reaproveitar. Custa e VALE: desligar
    economiza 13% e abre 10 a 12 campos vazios no contrato (A/B de 2026-08-11 em
    `config.SYNTH_PRIOR_FOCUS`, com os números). O ganho de precisão não é
    retórica do docstring antigo; é a diferença entre 0 e 11 slots faltando.
    """
    # O interruptor vem primeiro, e existe para a medição poder rodar de novo se o
    # prior encolher — não porque a decisão esteja em aberto.
    if not config.SYNTH_PRIOR_FOCUS:
        return _sem_foco(fragment, full_capped)
    # Focar exige que TODAS as chaves do fragmento estejam mapeadas, não uma.
    # A união silenciosa era uma armadilha real: o fragmento dos escalares é
    # compartilhado pelos 7 templates e carrega chaves diferentes em cada um
    # (`titulo`+`pergunta_de_abertura` no concept-sprint, `titulo`+
    # `problem_statement_hmw` na ideação). Mapear só `titulo` faria os irmãos
    # perderem a fonte SEM cair no fallback — a chave não mapeada simplesmente
    # não contribuía com fase nenhuma. Medido pela crítica adversarial:
    # `pergunta_de_abertura` tem 100% de cobertura na fase de reenquadramento e
    # ficaria descoberto em 7 de 7 sessões do concept-sprint.
    if not fragment or not all(k in _SECTION_SOURCES for k in fragment):
        return _sem_foco(fragment, full_capped)
    prims = {p for k in fragment for p in _SECTION_SOURCES.get(k, ())}
    if not prims:
        return _sem_foco(fragment, full_capped)
    parts = [f"\n\n## {a.name}\n{a.text}" for a in artifacts if a.primitive in prims]
    # Cap só no TOTAL (não por fase): o subconjunto focado já é pequeno e cabe na
    # janela; truncar cada fase aqui cortaria as ideias e o modelo só pontuaria a
    # vencedora. Mantém cada fase selecionada inteira até o teto total.
    return _cap("".join(parts), config.SYNTH_PRIOR_MAX_CHARS) or full_capped


def _map_ordered(fn: Any, items: list, workers: int = 1) -> list:
    """Aplica `fn` a cada item devolvendo os resultados NA ORDEM da entrada.

    `workers <= 1` executa em série, idêntico ao laço original. Acima disso as
    chamadas se sobrepõem num pool — o que muda é só a largura, nunca a ordem
    nem o conteúdo do que volta.

    Hoje todo chamador usa o default em série: a largura era do gate `fast`, que
    saiu em 2026-08-12. O parâmetro fica porque os reparos por item são chamadas
    independentes (um card, uma linha da matriz) e alargá-los é um ganho real —
    só não pode voltar amarrado a um modo de gate.
    """
    if workers <= 1 or len(items) <= 1:
        return [fn(i) for i in items]
    with ThreadPoolExecutor(max_workers=min(workers, len(items))) as ex:
        return list(ex.map(fn, items))


# ── builder ──────────────────────────────────────────────────────────────────

def _finaliza(raw_analysis: dict, example: dict,
              cluster_legend: dict) -> tuple[dict, list[str], str | None]:
    """raw → análise final: coerção, reconciliação numérica/vencedor, lint e
    normalização anti-confabulação. Devolve (analysis, missing, winner)."""
    # Lint ANTES da reconciliação: a limpeza de nomes (ex.: prefixo
    # "Cluster N:") precisa valer para o casamento de nomes matriz↔cards.
    out = _lint(_coerce(example, _merge(_skeleton(example), raw_analysis)))
    win = _reconcile_decisao(out) or None
    _reconcile_conceitos(out)
    _reconcile_recomendacao(out)
    # DEPOIS do reconcile: o strip de prefixo "G<n>," dos campos de nome
    # precisa rodar com os prefixos intactos; a legenda só toca prosa.
    _apply_cluster_legend(out, cluster_legend)
    # Enums da grade de crise: extrai o enum afogado em prosa ANTES do dente
    # e do juiz ("alta, confiança da simulação" → "alta"). No-op fora da crise.
    _normalize_mapa_enums(out)
    miss: list[str] = []
    out = _normalize(out, miss)
    # O campo declarado opcional continua virando `_MISSING` no `out` (o
    # render já sabe sumir com seção sem fonte); o que ele não faz é contar
    # como slot faltando. Ver `_OPCIONAIS`.
    opcionais = _paths_opcionais(example)
    return out, [p for p in miss if not _e_opcional(p, opcionais)], win



@dataclass
class _Montagem:
    """O estado da montagem do entregável, compartilhado pelos reparos.

    Existe porque as três funções `_ensure_*` eram closures que MUTAVAM quatro
    variáveis do escopo de `build_deliverable` (`raw`, `analysis`, `missing`,
    `winner`) via `nonlocal`. Promovê-las a funções de módulo — o que a regra
    `python:S3776` exigia — só é possível com esse estado explícito; passar os
    quatro por parâmetro e devolvê-los daria uma assinatura de nove valores em
    cada uma.

    O contexto (do `example` ao `synth_provider`) é só-leitura: é o que a
    montagem precisa saber para re-estruturar um fragmento.
    """

    example: dict
    artifacts: list
    capped_prior: str
    challenge: str
    member_names: list[str]
    session_id: str
    # Identidade do ledger de custo. Fica na seção SÓ-LEITURA, ao lado do
    # `session_id` que ela acompanha: as ondas e os reparos a leem, nenhum a
    # reescreve. `None` = sem coleta (o default de `build_deliverable`).
    #
    # ⚠ SEM default, ao contrário do que o design §2.3 pede — e não por escolha: num
    # `@dataclass` sem `kw_only`, um campo com default obriga todos os seguintes a terem
    # um, e `synth_provider`/`cluster_legend` não têm. Dar-lhe default exigiria movê-lo
    # para depois do estado MUTÁVEL, o que quebraria justamente a separação que a
    # docstring acima descreve. Há um único ponto de construção, então "obrigatório" é
    # também o lado seguro: um construtor novo não consegue esquecê-lo em silêncio.
    usage_id: UsageIdentity | None
    synth_provider: Any
    cluster_legend: dict
    matrix_expected: bool = False
    matriz_expected: bool = False

    # estado mutável — o que os reparos reescrevem
    raw: dict = field(default_factory=dict)
    analysis: dict = field(default_factory=dict)
    missing: list[str] = field(default_factory=list)
    winner: str | None = None

    def finaliza(self) -> None:
        """Recomputa a análise a partir do `raw` atual. Idempotente."""
        self.analysis, self.missing, self.winner = _finaliza(
            self.raw, self.example, self.cluster_legend
        )


def _linha_aproveitavel(r: Any, n_cols: int) -> bool:
    """Linha da matriz que já veio íntegra: nome, e células numéricas na escala."""
    if not isinstance(r, dict) or not isinstance(r.get("ideia"), str):
        return False
    cels = r.get("celulas") or []
    return len(cels) == n_cols and all(
        isinstance(c, (int, float)) and 1 <= c <= 5 for c in cels
    )


def _alvos_da_matriz(analysis: dict, boas: list) -> list[str]:
    """Os conceitos que ainda precisam de linha, no teto de 6.

    Os nomes-alvo vêm dos cards de `conceitos`, que estruturam com muito mais
    sucesso que a matriz — é essa assimetria que faz o fallback por linha
    convergir onde o fragmento monolítico falha.
    """
    return [
        c["nome"] for c in (analysis.get("conceitos") or [])
        if isinstance(c, dict) and isinstance(c.get("nome"), str)
        and c["nome"] != _MISSING
        and not any(_names_match(c["nome"], r.get("ideia")) for r in boas)
    ][:6]


def _foco_da_decisao(artifacts: list, frag: dict, capped_prior: str) -> str:
    """O insumo de UMA linha da matriz.

    Fonte primária são as contribuições CRUAS da fase de decisão — cada lente
    publica a própria nota, em linhas 'NOTA <Lente> …' —, que a consolidação por
    LLM às vezes perde: na sessão q18-opp-full-r4-item3 a matriz consolidada saiu
    com 5 colunas e a 6ª nota só existia no cru. O consolidado entra depois, como
    contexto; sem a fase, cai no prior focado de sempre.
    """
    p5 = next((a for a in artifacts if a.primitive == "converge-decision-matrix"), None)
    if p5 is None:
        return _focused_prior(frag, artifacts, capped_prior)
    partes = []
    if p5.contributions:
        cru = "\n\n".join(
            f"### {c.agent_name} ({c.role})\n{c.text}" for c in p5.contributions
        )
        partes.append(f"\n\n## {p5.name} — notas por lente (fonte primária)\n{cru}")
    partes.append(f"\n\n## {p5.name} (consolidado)\n{p5.text}")
    return _cap("".join(partes), config.SYNTH_PRIOR_MAX_CHARS) or _focused_prior(
        frag, artifacts, capped_prior
    )


def _linha_da_matriz(nome: str, *, m: "_Montagem", frag: dict, foco: str,
                     n_cols: int, lentes: str, boas: list, alvos: list) -> dict | None:
    """Gera UMA linha da matriz, pinada no conceito pedido.

    Fragmento de uma linha converge onde o lote falha — é a assimetria que o
    fallback explora. Nada é inventado: as células vêm dos registros, via LLM;
    total, ordem e vencedora são código.
    """
    synth_provider, challenge = m.synth_provider, m.challenge
    member_names, session_id, usage_id = m.member_names, m.session_id, m.usage_id
    _t0 = time.perf_counter()
    gastas = [0]
    got = _structure_fragment(
        synth_provider, challenge, frag, foco, members=member_names,
        conta_tentativas=lambda n: gastas.__setitem__(0, n), sessao=session_id,
        usage_id=usage_id,
        extra=(
            f"Gere APENAS a linha da matriz do conceito «{nome}»: um único "
            f"item em matriz, com as {n_cols} células DAQUELE conceito, na "
            "escala 1 a 5"
            + (f", na ordem das lentes: {lentes}" if lentes else "")
            + ". Extraia as notas das pontuações dos registros; total pode "
            "ficar null (será recomputado)."
        ),
    )
    rows = (got.get("decisao") or {}).get("matriz") if isinstance(got, dict) else None
    aceita = None
    for r in rows or []:
        if _linha_aproveitavel(r, n_cols) and _names_match(r.get("ideia"), nome):
            aceita = r
            break
    if (aceita is None and isinstance(rows, list) and len(rows) == 1
            and _linha_aproveitavel(rows[0], n_cols)):
        # Nome levemente reescrito: aceita SÓ se não é eco de outro
        # conceito conhecido, e pina o nome pedido.
        r = rows[0]
        conhecidos = [b.get("ideia") for b in boas] + [
            a for a in alvos if not _names_match(a, nome)
        ]
        if not any(_names_match(r.get("ideia"), n) for n in conhecidos):
            r["ideia"] = nome
            aceita = r
    timing.record(
        kind="synthesis", session=session_id, fragmento="decisao:linha",
        dur_s=round(time.perf_counter() - _t0, 2), ok=aceita is not None,
        tentativas=gastas[0],
    )
    if aceita is not None:
        aceita["total"] = None  # recomputado pela reconciliação
    return aceita


def _ranking_derivado(matriz: list, d_cur: dict) -> list[dict]:
    """Uma entrada de ranking por linha da matriz.

    O score fica `None` de propósito: quem o preenche é a reconciliação, com o
    total recomputado — e ela também decide ordem e vencedora. Impacto e esforço
    são PRESERVADOS do ranking anterior quando existiam, porque são estimativa do
    market-analyst e não derivam da matriz.
    """
    anterior = [r for r in (d_cur.get("ranking") or []) if isinstance(r, dict)]
    return [_entrada_de_ranking(r, anterior) for r in matriz]


def _entrada_de_ranking(linha: dict, anterior: list[dict]) -> dict:
    """Uma entrada, herdando impacto/esforço da linha de mesmo nome, se houver."""
    entry: dict = {"ideia": linha.get("ideia"), "score": None, "vencedora": False}
    for pr in anterior:
        if not _names_match(pr.get("ideia"), linha.get("ideia")):
            continue
        for k in ("impacto", "esforco"):
            if isinstance(pr.get(k), (int, float)):
                entry[k] = pr[k]
        break
    return entry


def _criterios_da_decisao(d_ex: dict, d_cur: dict) -> list[dict]:
    """Os critérios da matriz: semeados do schema quando canônicos, senão os que
    a análise já trouxe — descartando os que voltaram como `_MISSING`."""
    return _seed_criterios(d_ex) or [
        c for c in (d_cur.get("criterios") or [])
        if isinstance(c, dict) and isinstance(c.get("nome"), str) and c["nome"] != _MISSING
    ]


def _decisao_reconstruida(raw: dict, criterios: list, matriz: list,
                          d_cur: dict) -> dict:
    """A seção de decisão remontada sobre o que já existia no `raw`.

    Só os três campos que o fallback produz são sobrescritos — o resto da seção
    (eliminados, por exemplo) sobrevive.
    """
    novo = dict(raw.get("decisao")) if isinstance(raw.get("decisao"), dict) else {}
    if criterios:
        novo["criterios"] = [dict(c) for c in criterios]
    novo["matriz"] = matriz
    novo["ranking"] = _ranking_derivado(matriz, d_cur)
    return novo


def _ensure_decisao(m: "_Montagem") -> None:
    """Fallback da decisão em fatias (item 3 da auditoria 2026-08-03): o
    fragmento monolítico da `decisao` falha o parse em ~50% das sessões no
    modelo local (q18: 730a62a55dc1, 5dde385e8f35 — decisão vazia). Quando a
    matriz sai ausente/corrompida: critérios são semeados do schema quando
    canônicos, as linhas da matriz são geradas UMA a uma (fragmento de uma
    linha converge onde o lote falha; nomes-alvo vêm dos cards de
    `conceitos`, que estruturam com muito mais sucesso) e o ranking é
    derivado em Python — o score vem do total recomputado na reconciliação.
    Idempotente; nada é inventado (células vêm dos registros, via LLM por
    linha; total/ordem/vencedora são código)."""
    # O contexto da montagem, desempacotado. O corpo abaixo é o MESMO de
    # quando isto era uma closure de `build_deliverable` — é o que mantém
    # cada comentário no lugar que ele explica.
    example, artifacts, capped_prior = m.example, m.artifacts, m.capped_prior
    matrix_expected = m.matrix_expected
    raw, analysis = m.raw, m.analysis
    if not matrix_expected or not _matrix_integrity_defect(analysis, expected=True):
        return
    d_ex = example.get("decisao") or {}
    # ⚠ `linha` como variável do gerador, não `m`: `m` é o estado da montagem, e
    # o nome antigo (de quando isto era closure) passou a sombreá-lo aqui dentro.
    row_ex = next((linha for linha in (d_ex.get("matriz") or [])
                   if isinstance(linha, dict)), None)
    if row_ex is None:
        return
    d_cur = analysis.get("decisao") if isinstance(analysis.get("decisao"), dict) else {}
    criterios = _criterios_da_decisao(d_ex, d_cur)
    n_cols = len(criterios) or len(row_ex.get("celulas") or []) or 6

    boas = [r for r in (d_cur.get("matriz") or []) if _linha_aproveitavel(r, n_cols)]
    alvos = _alvos_da_matriz(analysis, boas)
    if not alvos and not boas:
        return
    lentes = ", ".join(c["nome"] for c in criterios) if criterios else ""
    frag = {"decisao": {"matriz": [row_ex]}}
    foco = _foco_da_decisao(artifacts, frag, capped_prior)

    gera = partial(_linha_da_matriz, m=m, frag=frag, foco=foco, n_cols=n_cols,
                   lentes=lentes, boas=boas, alvos=alvos)
    matriz = boas + [r for r in _map_ordered(gera, alvos) if r is not None]
    if not matriz:
        return
    raw["decisao"] = _decisao_reconstruida(raw, criterios, matriz, d_cur)
    m.raw = raw
    m.finaliza()


def _card_do_conceito(nome: str, *, m: "_Montagem", frag: dict, foco: str,
                      have: list, rows: list) -> dict | None:
    """Gera o card de UM conceito, pinado no nome pedido.

    Análogo do `_linha_da_matriz`: o fragmento de um item converge onde o lote
    falha, e nada é inventado — os dados vêm dos registros daquele conceito,
    nunca do vencedor nem de outro.
    """
    synth_provider, challenge = m.synth_provider, m.challenge
    member_names, session_id, usage_id = m.member_names, m.session_id, m.usage_id
    _t0 = time.perf_counter()
    gastas = [0]
    got = _structure_fragment(
        synth_provider, challenge, frag, foco, members=member_names,
        conta_tentativas=lambda n: gastas.__setitem__(0, n), sessao=session_id,
        usage_id=usage_id,
        extra=(
            f"Gere APENAS o card do conceito «{nome}»: um único item na "
            "lista, com os dados DESSE conceito nos registros — nunca os "
            "do vencedor nem de outro conceito."
        ),
    )
    cards = got.get("conceitos") if isinstance(got, dict) else None
    aceito = None
    for c in cards or []:
        if isinstance(c, dict) and _names_match(c.get("nome"), nome):
            aceito = c
            break
    if aceito is None and isinstance(cards, list) and len(cards) == 1:
        # Nome levemente reescrito pelo modelo: aceita SÓ se não é eco
        # de outro conceito conhecido, e pina o nome pedido.
        c = cards[0]
        conhecidos = have + [r["ideia"] for r in rows if not _names_match(r["ideia"], nome)]
        if isinstance(c, dict) and not any(_names_match(c.get("nome"), n) for n in conhecidos):
            c["nome"] = nome
            aceito = c
    timing.record(
        kind="synthesis", session=session_id,
        fragmento="conceitos:paridade",
        dur_s=round(time.perf_counter() - _t0, 2), ok=aceito is not None,
        tentativas=gastas[0],
    )
    return aceito


def _cards_faltantes(analysis: dict) -> tuple[list, list, list]:
    """As oportunidades que a decisão conhece e os cards não. Devolve
    `(linhas da decisão, nomes que já têm card, faltantes no teto de 6)`.

    A fonte é a matriz e, na falta dela, o ranking: as duas listam as mesmas
    oportunidades, e é essa lista que define quem DEVERIA ter card.
    """
    d_sec = analysis.get("decisao") if isinstance(analysis.get("decisao"), dict) else {}
    rows = [
        linha for linha in (d_sec.get("matriz") or [])
        if isinstance(linha, dict) and linha.get("ideia")
    ] or [
        r for r in (d_sec.get("ranking") or []) if isinstance(r, dict) and r.get("ideia")
    ]
    have = [
        c.get("nome") for c in (analysis.get("conceitos") or [])
        if isinstance(c, dict) and c.get("nome")
    ]
    faltantes = [
        r["ideia"] for r in rows if not any(_names_match(r["ideia"], n) for n in have)
    ][:6]
    return rows, have, faltantes


def _ensure_parity(m: "_Montagem") -> None:
    """Fecha a paridade conceitos×decisão (idempotente). Chamada após a
    estruturação inicial E após cada reparo do gate — o reparo geral
    re-estrutura `conceitos` e o modelo local volta a devolver só o
    vencedor, clobberando os cards já gerados (visto na sessão 241ff616b56e).

    O contrato vem do briefing Febraban: 3 a 5 oportunidades priorizadas POR
    SESSÃO. O reparo em LOTE ("gere um card por conceito") não converge no
    modelo local — em `q18-opp-fast-r2` ele re-devolvia só o vencedor. Por isso
    os cards faltantes são gerados UM A UM (fragmento de um único card, com o
    nome do conceito pinado) e a lista é montada em Python; o numérico de cada
    card é realinhado à matriz por `_reconcile_conceitos`, que é determinístico."""
    # O contexto da montagem, desempacotado. O corpo abaixo é o MESMO de
    # quando isto era uma closure de `build_deliverable` — é o que mantém
    # cada comentário no lugar que ele explica.
    example, artifacts, capped_prior = m.example, m.artifacts, m.capped_prior
    raw, analysis = m.raw, m.analysis
    if not _conceitos_parity_defect(analysis):
        return
    card_example = next(
        (c for c in (example.get("conceitos") or []) if isinstance(c, dict)), None
    )
    if card_example is not None:
        rows, have, faltantes = _cards_faltantes(analysis)
        frag = {"conceitos": [card_example]}
        foco = _focused_prior(frag, artifacts, capped_prior)


        gera = partial(_card_do_conceito, m=m, frag=frag, foco=foco,
                       have=have, rows=rows)
        novos = [c for c in _map_ordered(gera, faltantes) if c is not None]
        if novos:
            base_cards = raw.get("conceitos") if isinstance(raw.get("conceitos"), list) else []
            raw["conceitos"] = base_cards + novos
            m.raw = raw
            m.finaliza()


def _linha_da_lente(nome: str, *, m: "_Montagem", frag: dict, foco: str) -> dict | None:
    """Gera a linha de UMA lente na matriz de impacto, pinada no nome dela.

    Terceiro do mesmo padrão (`_linha_da_matriz`, `_card_do_conceito`): um item
    por chamada converge onde o lote funde ou perde lentes — medido nas sessões
    89f1c6ada6be (4 linhas híbridas), 3d97211413f3 (matriz vazia) e 6de32719fa6e
    (3 "(Inferido da Deliberação)").
    """
    synth_provider, challenge = m.synth_provider, m.challenge
    member_names, session_id, usage_id = m.member_names, m.session_id, m.usage_id
    _t0 = time.perf_counter()
    gastas = [0]
    got = _structure_fragment(
        synth_provider, challenge, frag, foco, members=member_names,
        conta_tentativas=lambda n: gastas.__setitem__(0, n), sessao=session_id,
        usage_id=usage_id,
        extra=(
            f"Gere APENAS a linha da lente «{nome}» da matriz de impacto: "
            f"um único item na lista, com especialista exatamente «{nome}» "
            "e os impactos/efeitos/recomendações que ESSA lente registrou "
            "na deliberação — nunca material de outra lente, nunca lente "
            "fundida ou inferida."
        ),
    )
    linhas = got.get("matriz_impacto") if isinstance(got, dict) else None
    aceito = None
    for r in linhas or []:
        if isinstance(r, dict) and _member_match(r.get("especialista"), nome):
            aceito = r
            break
    if aceito is None and isinstance(linhas, list) and len(linhas) == 1:
        # Nome levemente reescrito pelo modelo: aceita SÓ se não é eco de
        # outro membro do painel, e pina o nome pedido.
        r = linhas[0]
        outros = [n for n in member_names if n != nome]
        if isinstance(r, dict) and not any(
            _member_match(r.get("especialista"), n) for n in outros
        ):
            r["especialista"] = nome
            aceito = r
    timing.record(
        kind="synthesis", session=session_id,
        fragmento="matriz:paridade",
        dur_s=round(time.perf_counter() - _t0, 2), ok=aceito is not None,
        tentativas=gastas[0],
    )
    return aceito


def _lentes_faltantes(analysis: dict, member_names: list[str]) -> tuple[list, list]:
    """As lentes do painel que já têm linha na matriz de impacto, e as que faltam.

    O schema declara `matriz_impacto` com autoria por especialista: cada membro
    tem de ter a SUA linha, com o nome real. Linha que não casa com membro nenhum
    é descartada — é o "(Inferido da Deliberação)" que o estruturador inventa.
    """
    atuais = [r for r in (analysis.get("matriz_impacto") or []) if isinstance(r, dict)]
    rows_ok = [
        r for r in atuais
        if any(_member_match(r.get("especialista"), n) for n in member_names)
    ]
    faltantes = [
        n for n in member_names
        if not any(_member_match(n, r.get("especialista")) for r in rows_ok)
    ]
    return rows_ok, faltantes


def _ensure_matriz_parity(m: "_Montagem") -> None:
    """Fecha a autoria da matriz de impacto (idempotente). Chamada após a
    estruturação inicial E após cada reparo do gate, como _ensure_parity."""
    # O contexto da montagem, desempacotado. O corpo abaixo é o MESMO de
    # quando isto era uma closure de `build_deliverable` — é o que mantém
    # cada comentário no lugar que ele explica.
    example, artifacts, capped_prior = m.example, m.artifacts, m.capped_prior
    member_names = m.member_names
    matriz_expected = m.matriz_expected
    raw, analysis = m.raw, m.analysis
    if not _matriz_parity_defect(analysis, member_names, matriz_expected):
        return
    row_example = next(
        (r for r in example["matriz_impacto"] if isinstance(r, dict)), None
    )
    if row_example is None:
        return
    rows_ok, faltantes = _lentes_faltantes(analysis, member_names)
    frag = {"matriz_impacto": [row_example]}
    foco = _focused_prior(frag, artifacts, capped_prior)

    novos = [r for r in _map_ordered(partial(_linha_da_lente, m=m, frag=frag, foco=foco), faltantes) if r is not None]
    if novos or rows_ok:
        pool = rows_ok + novos
        ordered = []
        for n in member_names:
            for r in pool:
                if _member_match(r.get("especialista"), n):
                    ordered.append(r)
                    break
        raw["matriz_impacto"] = ordered
        m.raw = raw
        m.finaliza()


def _run_wave(m: "_Montagem", wave: list[dict], extra: str = "") -> int:
    """Estrutura um lote de fragmentos em paralelo e mescla no `m.raw`.

    Devolve quantos fragmentos voltaram estruturados — o chamador soma no
    contador da sessão. Era `nonlocal structured, raw`.
    """
    synth_provider, challenge = m.synth_provider, m.challenge
    artifacts, capped_prior = m.artifacts, m.capped_prior
    member_names, session_id, usage_id = m.member_names, m.session_id, m.usage_id
    if not wave:
        return 0

    def _timed_fragment(f: dict) -> dict:
        _t0 = time.perf_counter()
        gastas = [0]
        frag = _structure_fragment(
            synth_provider, challenge, f,
            _focused_prior(f, artifacts, capped_prior),
            members=member_names, extra=extra,
            conta_tentativas=lambda n: gastas.__setitem__(0, n), sessao=session_id,
            # ⚠ O escopo é aberto DENTRO de `_structure_fragment`, que roda dentro de
            # `_timed_fragment` — o callable submetido ao `ex.map` abaixo. Passar a
            # identidade por aqui é o que mantém isso verdadeiro: `threading.local()`
            # não atravessa `ThreadPoolExecutor`, e um escopo aberto em volta do
            # `ex.map` mediria zero sem emitir erro nenhum.
            usage_id=usage_id,
        )
        # P22: `fragmento`, não `fragment`. O mesmo evento `synthesis` saía
        # com a chave em português na auditoria e em inglês no timing — não
        # colidia porque os fluxos são separados, mas é o tipo de par que faz
        # alguém agregar metade do corpus e não notar. A LEITURA já aceita as
        # duas (`tools/medir_consertos.py`), então os 695 eventos em inglês
        # já gravados seguem legíveis; daqui pra frente escreve-se uma só.
        timing.record(
            kind="synthesis", session=session_id,
            fragmento="+".join(f.keys()),
            dur_s=round(time.perf_counter() - _t0, 2), ok=bool(frag),
            tentativas=gastas[0],
        )
        return frag

    # Largura da onda: o 4 histórico. Havia um ramo que a abria até
    # `CREW_MAX_WORKERS` no gate `fast`, e ele saiu junto com o modo em
    # 2026-08-12. A medição que o justificava continua de pé (4cf7c032ebc2:
    # 62s de makespan para um fragmento de 49s, no entregável de crise, que
    # tem 7 fragmentos numa onda só), então alargar aqui segue sendo um ganho
    # disponível — só não pode voltar acoplado a um modo de gate.
    largura = min(4, len(wave))
    with ThreadPoolExecutor(max_workers=largura) as ex:
        results = list(ex.map(_timed_fragment, wave))
    n = 0
    for frag in results:
        if frag:
            m.raw = _merge(m.raw, frag)
            n += 1
    return n


def _itens_alta(verification: dict | None) -> bool:
    return any(
        isinstance(i, dict) and str(i.get("severidade", "")).strip().lower() == "alta"
        for i in (verification or {}).get("itens") or []
    )


def _motivos_de_dimensao(verification: dict | None) -> list[str]:
    """Por que cada dimensão REPROVOU, para o reparo poder mirar nisso.

    O reparo montava `fixes` só com o texto dos `itens` e nunca lia
    `dimensoes` — mas quem reprova o entregável é a dimensão
    (`derive_verdict`: qualquer dimensão em falha ⇒ fail). Medido sobre as
    105 sessões gravadas: em 35% dos pares (dimensão em falha × itens da
    mesma sessão) os itens têm menos de 25% de sobreposição com o motivo da
    dimensão — ou seja, um terço do reparo reescrevia outro assunto, pagava
    os ~85s e reprovava de novo, porque nada que afetasse a dimensão mudou.

    E há material: 97% das dimensões em falha trazem observação escrita.
    """
    # Import local: `verification` importa deste módulo (`_cap_prior`,
    # `_extract_json`), então no topo seria circular. Ler de VERDICT_RULES em
    # vez de repetir a lista aqui é o que impede que as duas divirjam — o
    # defeito de classe do env Jinja próprio do kit e do rebuild sem rubrica.
    from v2.engine.verification import VERDICT_RULES

    reprova = VERDICT_RULES["fail_dimension_statuses"]
    out: list[str] = []
    for d in (verification or {}).get("dimensoes") or []:
        if not isinstance(d, dict):
            continue
        if str(d.get("status", "")).strip().lower() not in reprova:
            continue
        nome = str(d.get("dimensao", "")).strip()
        obs = str(d.get("observacao", "")).strip()
        if nome and obs:
            out.append(f"dimensão «{nome}» reprovada: {obs}")
        elif nome:
            # 3% dos casos: reprovou sem dizer por quê. Nomear a dimensão já
            # é mais do que o reparo tinha antes.
            out.append(f"dimensão «{nome}» reprovada, sem observação do verificador")
    return out


def _instrucoes_de_reparo(itens: list, motivos_dim: list[str], *, matrix_defect: str,
                          parity_defect: str, mapa_defect: str,
                          fonte_defect: str) -> str:
    """As correções OBRIGATÓRIAS que vão ao estruturador na onda de reparo.

    Cada dente determinístico acrescenta, junto do defeito, a REGRA que ele
    violou — dizer "matriz incompleta" sem repetir a escala e a fórmula deixava o
    modelo consertar para outra coisa errada.
    """
    partes = [
        "; ".join(
            [str(i.get("item", "")).strip() for i in itens if isinstance(i, dict)]
            + motivos_dim
        ).strip("; ")
    ]
    if matrix_defect:
        partes.append(
            f"{matrix_defect}: células SEMPRE de 1 a 5; total = score "
            f"normalizado de 0 a 100 ({SCORE_FORMULA}); {SCORE_FORMULA_PESOS}"
        )
    if parity_defect:
        partes.append(parity_defect)
    if mapa_defect:
        partes.append(
            f"{mapa_defect}. Horizonte: imediato | curto prazo | "
            "medio-longo prazo; severidade e probabilidade: alta | media "
            "| baixa (só o enum, sem prosa); postura: Proativa | "
            "Defensiva-Preventiva | Monitoramento; de 3 a 5 ações com "
            "responsável, prazo e esforço"
        )
    if fonte_defect:
        partes.append(
            f"{fonte_defect}. Cite APENAS as fontes que aparecem no "
            "bloco de dossiê recebido; quando o dossiê não cobrir o "
            "dado, escreva [premissa: …] em vez de [fonte: …]"
        )
    return "; ".join(p for p in partes if p)


def _reconfere(m: "_Montagem", *, verify_fn, meta: dict):
    """Os três dentes e o juiz, DEPOIS do reparo.

    ⚠ Os fallbacks rodam de novo antes de reconferir: o reparo geral
    re-estrutura `conceitos`/`decisao` e a matriz de impacto, e pode clobberar os
    fragmentos que foram gerados um a um.
    """
    _ensure_decisao(m)
    _ensure_parity(m)
    _ensure_matriz_parity(m)
    analysis = m.analysis
    return (
        _matrix_integrity_defect(analysis, expected=m.matrix_expected),
        _mapa_integrity_defect(analysis, expected=m.mapa_expected),
        _fonte_defect(analysis, m.fontes_injetadas, m.fontes_do_disco),
        _call_verify(verify_fn, _projection(meta, analysis), _extract_claims(analysis)),
    )


def _motivo_da_reprovacao(verification, matrix_defect: str, mapa_defect: str,
                          fonte_defect: str) -> str:
    """O que REPROVOU de fato, para o rótulo de degradação.

    Só entra a dimensão que reprova: desde a régua "sem defeito grave", dimensão
    em falha de severidade `media`/`baixa` não derruba nada, e listá-la aqui fazia
    a tela apontar causa falsa — a sessão 7ce3bd23e0c4 saiu com "reprovado no
    quality-gate: Rastreabilidade dos trilhos", que é `média`, quando quem
    reprovou foi um item `alta` de outro assunto.

    A severidade vem carimbada no próprio veredito e as que reprovam saem de
    `VERDICT_RULES` — nada é recomputado aqui, para não abrir uma segunda cópia
    da régua. Campo vazio (veredito legado ou injetado por `verification=`) conta
    como `alta`: fail-closed, igual ao `derive_verdict`.
    """
    from v2.engine.verification import VERDICT_RULES

    reprovam = VERDICT_RULES["fail_item_severities"]
    partes = [
        nome for d in (verification or {}).get("dimensoes") or []
        if isinstance(d, dict)
        and str(d.get("status", "")).strip().lower() == "falha"
        and (str(d.get("severidade", "")).strip().lower() or "alta") in reprovam
        and (nome := str(d.get("dimensao", "")).strip())
    ]
    partes += [d for d in (matrix_defect, mapa_defect, fonte_defect) if d]
    return ", ".join(partes) or "itens de severidade alta"


def _talvez_reparar(m: "_Montagem", *, verify_fn, verification, meta: dict,
                    fragments: list, itens: list, reproved: bool,
                    matrix_defect: str, mapa_defect: str, fonte_defect: str):
    """O ciclo ÚNICO de reparo, quando há o que reparar.

    Devolve os três dentes e o veredito RECONFERIDOS. Sem reparo a disparar,
    devolve o que entrou — e é essa simetria que deixa o chamador tratar os
    dois casos igual.
    """
    analysis, session_id = m.analysis, m.session_id
    parity_defect = _conceitos_parity_defect(analysis)
    # O motivo da dimensão entra no reparo junto dos itens. A condição
    # também deixa de exigir `itens`: reprovação SÓ por dimensão não
    # disparava reparo nenhum e ia direto para o rótulo degradado. Isso
    # não aconteceu em nenhuma das 48 sessões `fail` do corpus (medido),
    # mas a condição estava errada e o conserto é de graça.
    motivos_dim = _motivos_de_dimensao(verification)
    if ((reproved and (itens or motivos_dim))
            or matrix_defect or parity_defect or mapa_defect or fonte_defect):
        fixes = _instrucoes_de_reparo(
            itens, motivos_dim,
            matrix_defect=matrix_defect, parity_defect=parity_defect,
            mapa_defect=mapa_defect, fonte_defect=fonte_defect,
        )
        if fixes:
            logger.info("quality-gate reprovou; aplicando reparo: %s", fixes)
            # O veredito ANTES, para o registro logo abaixo poder dizer se
            # o reparo mudou alguma coisa. Ver `_registra_reparo`.
            antes = str((verification or {}).get("veredito") or "")
            n_altas_antes = _conta_altas(verification)
            _t_rep = time.perf_counter()
            # Sem somar em `structured`: o contador da sessão é fotografado
            # ANTES do gate (`estruturados_inicial`) justamente porque as ondas
            # de reparo inflavam ele — lê-lo no fim dava "estruturados: 12 de 7
            # fragmentos" (medido em 6527b12c4b50).
            _run_wave(m, fragments, extra=(
                "Um verificador independente apontou correções OBRIGATÓRIAS "
                f"neste entregável; aplique-as ao estruturar: {fixes}."
            ))
            m.finaliza()
            dur_reparo = round(time.perf_counter() - _t_rep, 2)
            matrix_defect, mapa_defect, fonte_defect, verification = _reconfere(
                m, verify_fn=verify_fn, meta=meta,
            )
            _registra_reparo(
                session_id=session_id, motivo=fixes,
                dur_s=dur_reparo, fragmentos=[k for f in fragments for k in f],
                antes=antes, n_altas_antes=n_altas_antes,
                depois=verification,
            )
    return matrix_defect, mapa_defect, fonte_defect, verification


def _fragmentos_do_exemplo(example: dict) -> list[dict]:
    """Cada chave de topo do exemplo vira um fragmento a estruturar.

    Fragmento pequeno é o desenho: o modelo local acerta o JSON com muito mais
    frequência E extrai mais de cada fase. Falha isolada — uma seção que não
    parseia fica "não disponível" SÓ nela, e o entregável só colapsa se TODAS
    falharem (antes, um único JSON ruim derrubava tudo).

    Chave com `_` na frente é METADADO do contrato (hoje só `_opcionais`), não
    seção: sem este filtro ela viraria mais um fragmento — uma chamada de API
    inteira pedindo ao modelo que preenchesse a lista de campos opcionais como
    se fosse conteúdo do entregável. Os escalares de topo (título, hmw) vão
    juntos numa chamada só.
    """
    secoes = {k: v for k, v in example.items() if not k.startswith("_")}
    fragments: list[dict] = [{k: v} for k, v in secoes.items() if isinstance(v, (dict, list))]
    scalars = {k: v for k, v in secoes.items() if not isinstance(v, (dict, list))}
    if scalars:
        fragments.append(scalars)
    return fragments


def _contexto_do_template(m: "_Montagem", *, meta: dict, degraded: bool,
                          motivos: list[str], gate_fail_reason: str,
                          panel_ok: int, panel_total: int) -> dict:
    """O contexto que o Jinja recebe: a análise, as fontes navegáveis, os avisos
    determinísticos e o selo de degradação."""
    analysis, artifacts, missing = m.analysis, m.artifacts, m.missing
    context = {"meta": meta, **analysis}
    # Referências navegáveis das fontes citadas (o chip do leitor). Derivado em
    # código a partir das tags que já estão na análise — o LLM não escreve esta
    # lista, então ela não tem como divergir do texto que a originou.
    context["fontes"] = _inventario_de_fontes(analysis, artifacts)
    # Aviso, não dente (ver o bloco de `_sizing_premissa_avisos`): fica no dado
    # e no log para quem audita; não muda veredito nem dispara reparo.
    avisos_sizing = _sizing_premissa_avisos(analysis)
    if avisos_sizing:
        for a in avisos_sizing:
            logger.warning("sizing não fecha a própria premissa: %s", a)
        context["avisos_deterministicos"] = avisos_sizing
    # Sinal de degradação disponível ao template: um export parcial se declara
    # parcial (badge), em vez de esconder seções em silêncio.
    context["degradacao"] = {
        "degraded": degraded,
        "panel_ok": panel_ok,
        "panel_total": panel_total,
        "faltando": len(missing),
        # `motivo` continua sendo UMA causa, e a do gate quando ela existe —
        # NÃO a concatenação. O front (`readout.ts:degradedSummary`) casa o
        # prefixo "reprovado no quality-gate:" e quebra o RESTO em nomes de
        # dimensão reprovada. Ele não conhece ';', então um motivo composto faria
        # o banner publicar nome de FASE como dimensão que o verificador
        # reprovou — exatamente o defeito que o commit f8c452f consertou ("o
        # rótulo para de nomear quem não reprovou").
        "motivo": gate_fail_reason or (motivos[0] if motivos else ""),
        # A lista completa, para quem quiser as quatro causas sem parse de texto.
        # Campo novo em vez de campo alargado: alargar quebra leitor existente.
        "motivos": motivos,
    }
    return context


def _degradacao(artifacts: list, panel_ok: int, panel_total: int, *,
                synth_failed: bool, gate_fail_reason: str) -> tuple[bool, list[str]]:
    """Se a entrega sai degradada, e POR QUÊ — nos quatro ramos, não só no gate.

    Medido em 2026-08-10: das 43 sessões degradadas do acervo, 39 tinham motivo e
    TODAS as 39 vinham do quality-gate. Os outros três ramos gravavam vazio, então
    uma degradação por painel incompleto chegava ao banco indistinguível de uma
    sem causa registrada — quem abre o readout vê o selo e não sabe o que o
    rebaixou.

    Slot nulo (um `dissent` ausente, por exemplo) é legítimo e NÃO degrada.
    """
    fases_ruins = [a.name or a.phase_id for a in artifacts if not a.phase_ok]
    painel_incompleto = panel_total > 0 and panel_ok < panel_total
    degraded = synth_failed or bool(fases_ruins) or painel_incompleto or bool(gate_fail_reason)
    motivos = [
        texto for texto in (
            gate_fail_reason,
            "estruturação falhou: nenhum fragmento voltou estruturado" if synth_failed else "",
            f"painel incompleto: {panel_ok} de {panel_total} membros" if painel_incompleto else "",
            f"fase sem sucesso: {', '.join(fases_ruins)}" if fases_ruins else "",
        ) if texto
    ]
    return degraded, motivos


def _repara_headline(m: "_Montagem") -> None:
    """Headline da recomendação divergente do vencedor da matriz.

    É o defeito mais destrutivo para o cliente: o entregável recomenda uma
    coisa e a matriz elege outra. Re-estrutura as seções amarradas ao vencedor,
    uma ÚNICA vez.
    """
    example, analysis, winner = m.example, m.analysis, m.winner
    # Reparo de coerência: headline da recomendação divergente do vencedor da
    # matriz (o defeito mais destrutivo pro cliente) → re-estrutura as seções de
    # recomendação/plano amarradas ao vencedor, uma única vez.
    headline = (
        analysis.get("sintese", {}).get("nome_da_recomendacao")
        if isinstance(analysis.get("sintese"), dict) else None
    )
    if (
        winner and isinstance(headline, str) and headline not in ("", _MISSING)
        and not _names_match(headline, winner)
    ):
        logger.info(
            "coerência: recomendação «%s» ≠ vencedora «%s»; reparando sintese/plano",
            headline, winner,
        )
        repair_wave = [{k: example[k]} for k in ("sintese", "plano") if k in example]
        # Sem somar o retorno em contador nenhum: `estruturados_inicial` já foi
        # fotografado em `build_deliverable` ANTES desta chamada, justamente
        # porque as ondas de reparo inflavam o número (ver `_talvez_reparar`).
        # `_run_wave` mescla o resultado em `m.raw` por conta própria, e o
        # `m.finaliza()` abaixo recalcula `analysis`/`winner` a partir dele.
        _run_wave(
            m,
            repair_wave,
            extra=(
                f"ATENÇÃO: a vencedora da priorização é «{winner}». A recomendação "
                "e o plano DEVEM tratar dela (mesmo nome, mesmo mecanismo); não "
                "recomende nem planeje outro conceito."
            ),
        )
        m.finaliza()


def _roda_o_gate(m: "_Montagem", *, verify_fn, verification, meta: dict,
                 matrix_expected: bool, fragments: list):
    """O quality-gate e o ciclo de reparo. Devolve
    `(motivo de falha, missing, winner, verification)` — a análise não volta na
    tupla porque ela já vive em `m.analysis`, e devolvê-la abria uma segunda
    cópia da mesma verdade.

    Três dentes rodam por CÓDIGO antes do juiz, porque o juiz erra neles: a
    integridade numérica da decisão, o contável do mapa de crise (o juiz local
    reprovou "7 itens" citando a faixa 5–8 na sessão 6de32719fa6e) e o
    grounding de fonte (o juiz nunca cruzou `claim.fonte` com o disco).

    Verificador indisponível NÃO aprova: o entregável sai marcado como não
    verificado, e o selo fica honesto.
    """
    analysis = m.analysis
    gate_fail_reason = ""
    if verify_fn is None:
        return gate_fail_reason, m.missing, m.winner, verification
    # Dente independente do juiz: integridade numérica da decisão conferida
    # por código antes/depois do reparo (`matrix_expected` hoisted acima:
    # schema declara matriz → decisão vazia é defeito).
    matrix_defect = _matrix_integrity_defect(analysis, expected=matrix_expected)
    # Dente da crise (P2/P5): o contável do mapa/recomendação é conferido por
    # código — o juiz local erra contagem (6de32719fa6e reprovou "7 itens"
    # citando a faixa 5–8). Schema declara mapa_impactos → contrato vale.
    mapa_expected = m.mapa_expected
    mapa_defect = _mapa_integrity_defect(analysis, expected=mapa_expected)
    # Dente de grounding conferido por CÓDIGO (o juiz nunca cruzou
    # claim.fonte com o disco — verification.py copia o que o LLM
    # escreveu): [fonte: X] que não estava entre as slices injetadas.
    fonte_defect = _fonte_defect(analysis, m.fontes_injetadas, m.fontes_do_disco)

    verification = _call_verify(verify_fn, _projection(meta, analysis), _extract_claims(analysis))
    itens = (verification or {}).get("itens") or []
    reproved = (verification or {}).get("veredito") == "fail" or _itens_alta(verification)
    matrix_defect, mapa_defect, fonte_defect, verification = _talvez_reparar(
        m, verify_fn=verify_fn, verification=verification, meta=meta,
        fragments=fragments, itens=itens, reproved=reproved,
        matrix_defect=matrix_defect, mapa_defect=mapa_defect,
        fonte_defect=fonte_defect,
    )
    # Fail com dente (P2): persistiu reprovado (veredito fail, item alta
    # residual, matriz quebrada ou fonte não injetada) após o (único) ciclo
    # de reparo → a entrega sai marcada degradada, com motivo legível. Não
    # bloqueia.
    ver = str((verification or {}).get("veredito") or "").strip().lower()
    if ver == "fail" or _itens_alta(verification) or matrix_defect or mapa_defect or fonte_defect:
        detalhe = _motivo_da_reprovacao(
            verification, matrix_defect, mapa_defect, fonte_defect
        )
        gate_fail_reason = f"reprovado no quality-gate: {detalhe}"
        logger.info("quality-gate: fail persistente (%s); entrega marcada degradada", detalhe)
    elif ver not in ("pass", "pass-com-ressalvas"):
        # Verificador indisponível (fail-soft do provider, "não disponível",
        # callback que devolveu None): entregável NÃO VERIFICADO degrada o
        # rótulo — a execução segue, o selo é honesto.
        gate_fail_reason = "quality-gate indisponível: entregável não verificado"
        logger.info("quality-gate indisponível; entrega marcada como não verificada")
    return gate_fail_reason, m.missing, m.winner, verification


def build_deliverable(
    *,
    recipe: Recipe,
    squad: Squad,
    challenge: str,
    member_names: list[str],
    prior: str,
    artifacts: list[PhaseArtifact],
    synth_provider: LLMProvider,
    verification: dict | None = None,
    session_id: str = "",
    verify_fn: Any | None = None,
    fontes_injetadas: set[str] | None = None,
    usage_id: UsageIdentity | None = None,
) -> Deliverable | None:
    """Constrói o entregável final. Retorna None se a receita não tem template
    (o chamador cai no fallback markdown).

    `verify_fn(texto) -> dict` (opcional) é o quality-gate: roda DEPOIS da
    estruturação, sobre a projeção do entregável final (o que o receptor vê),
    nunca sobre o prior bruto. Veredito `fail` dispara UMA rodada de reparo
    (re-estruturação com as correções como instrução) e re-verificação; o selo
    só sai reprovado se o defeito persistir. `verification` (legado) injeta um
    veredito pré-computado quando não há verify_fn.

    `fontes_injetadas` (opcional): o inventário do que cada agente REALMENTE
    recebeu nesta sessão (`{r for inj in runner._dossiers.values() for r in
    inj.refs}`). Alimenta a régua de fonte (`_fonte_defect`): `[fonte: X]` fora
    desse conjunto degrada. `None` (sessão sem captura de dossiê) desliga a
    régua — não se inventa reprovação sem inventário."""
    rel = recipe.readout_template
    if not rel:
        return None

    panel_ok = sum(a.contributors_ok for a in artifacts)
    panel_total = sum(a.contributors_total for a in artifacts)

    template_path = _skill_path(rel)
    if not os.path.exists(template_path):
        logger.warning("template do readout não encontrado: %s", rel)
        return None

    example = _load_context_example(rel) or {}
    meta = _build_meta(squad, challenge, member_names)

    # Estruturação POR SEÇÃO: cada chave de topo do exemplo (sintese, decisao,
    # bastidores, plano…) vira uma chamada focada — fragmento pequeno, o modelo
    # local acerta o JSON com muito mais frequência E extrai mais de cada fase.
    # Os escalares de topo (título, hmw) vão juntos numa só. Falha isolada: uma
    # seção que não parseia fica "não disponível" SÓ nela; o entregável só
    # colapsa se TODAS falharem (antes, um único JSON ruim derrubava tudo).
    # Chave com `_` na frente é METADADO do contrato (hoje só `_opcionais`), não
    # seção a estruturar: sem este filtro ela viraria um 8º fragmento — uma
    # chamada de API inteira pedindo ao modelo que preenchesse a lista de campos
    # opcionais como se fosse conteúdo do entregável.
    fragments = _fragmentos_do_exemplo(example)
    # O modelo local tem janela de 8192 tokens: o prior completo de uma sessão
    # longa estoura (erro 400) e zerava o entregável. Capa por seção + total.
    capped_prior = _cap_prior(prior, [a.name for a in artifacts])

    raw: dict = {}
    structured = 0
    # Legenda id→nome dos clusters (constante da sessão): alimenta o mapa de
    # prosa do `_finaliza`. Vazia em receita sem clusters — o passo vira no-op.
    cluster_legend = _cluster_legend(artifacts)
    # ⚠ O estado da montagem nasce AQUI, antes das ondas de estruturação: é o
    # `m.raw` que elas preenchem, e é o MESMO objeto que os reparos leem e
    # reescrevem depois. Criá-lo só na frente do primeiro reparo faria as ondas
    # trabalharem num `raw` solto e o reparo enxergar outro.
    m = _Montagem(
        example=example, artifacts=artifacts, capped_prior=capped_prior,
        challenge=challenge, member_names=member_names, session_id=session_id,
        usage_id=usage_id,
        synth_provider=synth_provider, cluster_legend=cluster_legend,
        raw=raw,
    )
    # O estado da montagem nasce AQUI, antes das ondas: é o `m.raw` que elas
    # preenchem, e é o mesmo objeto que os reparos leem e reescrevem depois.




    # Duas ondas: a seção que DEFINE o vencedor (decisao/conceitos) estrutura
    # primeiro; o nome vencedor é injetado no prompt das demais — recomendação,
    # plano e bastidores nascem coerentes com o ranking em vez de cada chamada
    # independente eleger um conceito diferente (visto em sessão real).
    first_wave = [f for f in fragments if set(f) & set(_WINNER_KEYS)]
    rest_wave = [f for f in fragments if not (set(f) & set(_WINNER_KEYS))]
    # Relógio da ESTRUTURAÇÃO, separado do gate e do reparo. Sem ele o log de
    # auditoria fica cego justamente no bloco mais caro da sessão: medido em
    # 0a94fda9c127, entre a última fase e o primeiro passe do gate passam ~75s
    # sem um único evento, e o reparo leva outros 69s. São 144s de 561 (26% da
    # sessão) que o `timing.jsonl` sabe e o `logs.md` não mostrava.
    _t_estrut = time.perf_counter()
    structured += _run_wave(m, first_wave)
    winner = _winner_name(_coerce(example, m.raw)) if first_wave else None
    winner_extra = (
        f"A ideia vencedora da priorização desta sessão é «{winner}». A recomendação, "
        "o plano e qualquer campo que nomeie a vencedora devem se referir a ELA, "
        "com exatamente esta grafia."
    ) if winner else ""
    structured += _run_wave(m, rest_wave, extra=winner_extra)
    dur_estruturacao = round(time.perf_counter() - _t_estrut, 2)
    # Fotografia do contador AQUI: `structured` é cumulativo e as ondas de
    # reparo continuam somando nele, então lê-lo no fim da build dava
    # "estruturados: 12 de 7 fragmentos" (medido em 6527b12c4b50). O que este
    # campo responde é quantas seções a estruturação INICIAL acertou; o que o
    # reparo refez depois tem evento próprio.
    estruturados_inicial = structured

    # Falha de estruturação = NENHUMA seção veio (não mais "qualquer seção").
    synth_failed = bool(fragments) and structured == 0
    if synth_failed:
        logger.warning("estruturação do entregável falhou: todas as %d seções caíram", len(fragments))

    m.finaliza()
    missing, winner = m.missing, m.winner

    _repara_headline(m)
    missing, winner = m.missing, m.winner

    # O schema da receita declara matriz de decisão? É constante da sessão, e é
    # lida em dois lugares: o fallback em fatias abaixo e o dente determinístico
    # do gate (`_roda_o_gate`, que a recebe hoisted daqui).
    _d_ex_top = example.get("decisao")
    matrix_expected = isinstance(_d_ex_top, dict) and bool(_d_ex_top.get("matriz"))



    # Paridade da matriz de impacto (crisis-committee): o schema declara
    # `matriz_impacto` com autoria por especialista → cada membro do painel tem
    # que ter a SUA linha, com o nome real. O reparo geral do gate (e o próprio
    # estruturador local) funde ou perde lentes (sessões 89f1c6ada6be — 4 linhas
    # híbridas; 3d97211413f3 — matriz vazia; 6de32719fa6e — 3 "(Inferido da
    # Deliberação)"). Reparo análogo ao dos conceitos: gera a linha FALTANTE de
    # cada lente, pinada pelo nome do membro, e monta a lista na ordem do
    # manifesto em Python; linhas existentes que casam com um membro ficam.
    matriz_expected = isinstance(example.get("matriz_impacto"), list) and any(
        isinstance(r, dict) and "especialista" in r for r in example["matriz_impacto"]
    )
    # ⚠ As duas flags TÊM de chegar ao estado da montagem: é `m.matrix_expected`
    # que os reparos leem, e sem esta linha eles retornam de imediato — o
    # fallback vira código morto que ninguém vê, porque não fazer nada é
    # indistinguível de não ter o que fazer. Aconteceu exatamente isso quando as
    # três closures viraram funções de módulo.
    # ⚠ E o MESMO vale para os outros três: `mapa_expected` liga o dente da crise
    # e o par de fontes liga o dente de grounding. Movê-los para o estado (para
    # baixar `_talvez_reparar` de 14 parâmetros, `python:S107`) e esquecer de
    # preenchê-los aqui desligaria os dois em silêncio — foi exatamente o que
    # aconteceu na primeira tentativa, com a suíte 100% verde.
    m.matrix_expected, m.matriz_expected = matrix_expected, matriz_expected
    m.mapa_expected = isinstance(example.get("mapa_impactos"), list)
    m.fontes_injetadas = fontes_injetadas
    m.fontes_do_disco = _fontes_do_disco()

    _ensure_decisao(m)
    _ensure_parity(m)
    _ensure_matriz_parity(m)

    # Quality-gate DEPOIS da estruturação, sobre a projeção do entregável final.
    # Reprovação (fail, item de severidade alta ou matriz quebrada) → UMA rodada
    # de reparo geral com as correções como instrução, e re-verificação.
    # Fail-soft de provider em toda a cadeia, mas fail-CLOSED no rótulo: um
    # entregável reprovado, com defeito numérico ou NÃO VERIFICADO nunca sai
    # como pleno (a sessão real 45d5c70a62ad shipou matriz quebrada como limpa
    # porque o gate só degradava em veredito=="fail").


    gate_fail_reason, missing, winner, verification = _roda_o_gate(
        m, verify_fn=verify_fn, verification=verification, meta=meta,
        matrix_expected=matrix_expected,
        fragments=fragments,
    )
    # Degradação = painel incompleto (membros que caíram), falha de estruturação,
    # um passo de orquestração que caiu (frame/síntese/consolidação/round-robin
    # com phase_ok=False), OU fail persistente do quality-gate — senão um readout
    # com prosa de erro (ou reprovado) passaria como pleno.
    # Slots nulos (ex.: dissent ausente) são legítimos e NÃO contam como degradação.
    degraded, motivos = _degradacao(
        artifacts, panel_ok, panel_total,
        synth_failed=synth_failed, gate_fail_reason=gate_fail_reason,
    )

    context = _contexto_do_template(
        m, meta=meta, degraded=degraded, motivos=motivos,
        gate_fail_reason=gate_fail_reason, panel_ok=panel_ok, panel_total=panel_total,
    )
    # Veredito do quality-gate: já estruturado (Verdict.model_dump), não passa pela
    # normalização anti-confabulação — ok=False é o sinal de indisponível.
    if verification is not None:
        context["verificacao"] = verification
    try:
        env = _jinja_env(os.path.dirname(template_path))
        html = env.get_template(os.path.basename(rel)).render(**context)
    except Exception as exc:
        logger.warning("render do template falhou (%s): %s", rel, exc)
        return None

    # O bloco do entregável na auditoria. As fases já tinham `dur_s` por chamada;
    # a estruturação não tinha evento NENHUM, e era 35% do relógio da sessão
    # (195,8s de 561 em 0a94fda9c127). O gate e o reparo têm eventos próprios,
    # então o tempo do entregável se decompõe: estruturação + gate(s) + reparo.
    if audit.enabled():
        audit.record(
            session_id, "deliverable",
            dur_s=dur_estruturacao,
            fragmentos=len(fragments), estruturados=estruturados_inicial,
            synth_model=getattr(
                synth_provider, "model", type(synth_provider).__name__
            ),
            degraded=degraded, degraded_reason=context["degradacao"]["motivo"],
        )

    return Deliverable(
        html=html,
        degraded=degraded,
        # O MESMO texto de `data.degradacao.motivo`. Enquanto a coluna levava só
        # o motivo do gate e o JSON levava o resto, as duas superfícies discordavam
        # — e foi essa divergência que fez a tabela de problemas concluir que "o
        # motivo não é gravado", quando ele estava gravado ao lado da coluna vazia.
        degraded_reason=context["degradacao"]["motivo"],
        panel_ok=panel_ok,
        panel_total=panel_total,
        missing_slots=missing,
        data=context,
    )
