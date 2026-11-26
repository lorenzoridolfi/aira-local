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
import os
import re
import threading
import time
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor

from v2 import config
from v2.engine import audit, cancel, loader, structured, timing, toolbox
from v2.engine.deliverable import SCORE_FORMULA, SCORE_FORMULA_PESOS, build_deliverable
from v2.engine.dossier import DossierInjection
from v2.engine.dossier import resolve as resolve_dossier
from v2.engine.methods import parse_used as parse_used_methods
from v2.engine.methods import resolve as resolve_methods
from v2.engine.models import (
    Agent,
    PausedGate,
    PhaseArtifact,
    PhaseContribution,
    Primitive,
    RecipePhase,
    SessionResult,
    Squad,
)
from v2.engine.verification import verify_deliverable
from llm.provider import (
    NO_DASH_RULE,
    LLMProvider,
    StubProvider,
    build_provider,
    get_llm_provider,
    get_synth_provider,
    medindo,
    raise_if_terminal,
)
from llm.usage import (
    OP_CHAT,
    OP_ORCHESTRATION,
    OP_ROUND_ROBIN,
    OP_QUALITY_GATE,
    OP_SPAWN,
    OP_SYNTHESIS,
    UsageIdentity,
)

logger = logging.getLogger(__name__)

# Um membro de time em runtime: o agente carregado + o papel que ele ocupa.
Member = tuple[Agent, str]


def _cap(text: str, max_chars: int) -> str:
    """Trunca pelo início (instruções e fases antigas ficam)."""
    text = text or ""
    if len(text) <= max_chars:
        return text
    return text[:max_chars].rstrip() + "\n\n[…]"


# ⚠ AS DUAS SUPRESSÕES DESTA LINHA SÃO DELIBERADAS, e cada uma tem causa própria.
#
# `python:S6395` ("unnecessarily grouped subpattern") manda tirar o `(?:…)` de
# dentro do lookahead. Foi feito, em 2026-08-16, e o efeito foi abrir
# `python:S5850` — que é **BUG**, não code smell: âncora tem precedência MAIOR
# que `|`, então sem o grupo ninguém consegue afirmar onde o `^` se aplica. A
# própria descrição do S5850 traz `(?:^a)|b|(?:c$)` como forma CONFORME — ou
# seja, exatamente o que o S6395 mandou desmontar. As duas regras se contradizem
# nesta expressão, e não existe forma que satisfaça ambas.
#
# `python:S6019` ("reluctant quantifier that will only ever match 0 repetitions")
# é FALSO POSITIVO, e isso foi medido, não suposto: `_RESUMO_RE` captura o bloco
# inteiro até a próxima seção e `_DECLARACOES_RE` captura a seção até o próximo
# `##`. Os testes que provam os dois estão em `tests/test_v2_runner_regex.py`, e
# eles passavam ANTES de qualquer alteração. A hipótese é o analisador ler o
# lookahead (largura zero) como "casa sempre".
#
# ⛔ NÃO troque isto por `sonar.issue.ignore.multicriteria`: lá a granularidade é
# de ARQUIVO, e silenciaria as duas regras no runner.py inteiro — 1.500 linhas em
# que um S6019 futuro seria real. O marcador de supressão abaixo vale só para a
# linha em que está.
#
# ⚠ E ele está na linha da STRING, não na do `re.compile(`, de propósito: o
# analisador reporta achado de regex na posição do literal. Medido — com a
# expressão quebrada em duas linhas, o S6019 do `_DECLARACOES_RE` saiu em `:601`,
# a linha do padrão. Na linha errada, a supressão fica inerte.
#
# ⚠ E o marcador NÃO pode ser citado como exemplo dentro de um comentário: uma
# tentativa anterior escreveu a forma com reticências aqui em cima para explicá-la,
# e o analisador leu a explicação como diretiva malformada — `python:S7632`, um
# achado novo criado pelo próprio comentário que documentava a supressão.
#
# Ver `.specs/quick/015-sonar-onda-3-retorno-da-analise/`.
_RESUMO_RE = re.compile(
    r"(?ims)^##+\s*Resumo\s*$\n(.*?)(?=(?:^##+\s)|\Z)"  # NOSONAR(S6019,S6395)
)

# Separador entre o CABEÇALHO do artefato (escrito pelo orquestrador: resumo +
# o que só ele produz) e o REGISTRO (as contribuições verbatim). É o eixo do
# modo `consolidate: record` — acima da linha fica o que as fases seguintes
# recebem por default, abaixo fica o material íntegro, reinjetável.
_RECORD_HEADING = "## Registro das contribuições (na íntegra)"

# Piso abaixo do qual a contribuição de uma lente não tem conteúdo utilizável.
# Só marca (telemetria `degenerado` + warning); não reprova, não re-spawna, não
# custa um token. Ver a justificativa medida no ponto de uso.
_MIN_SPAWN_CHARS = 150


def _resumo(texto: str) -> str:
    """A forma COMPRIMIDA de um artefato, para as fases não-diretas do prior.

    Três fontes, nesta ordem:
      1. o cabeçalho, quando o artefato é um registro (`consolidate: record`) —
         ele já foi escrito para ser exatamente isto;
      2. o bloco '## Resumo' que a consolidação sintética escreve no topo;
      3. um recorte do início (artefato antigo, ou modelo que não obedeceu) —
         que num registro consolidado ainda é a parte mais conclusiva.
    """
    texto = texto or ""
    cabeca, marcador, _ = texto.partition(_RECORD_HEADING)
    if marcador and cabeca.strip():
        return _cap(cabeca.strip(), config.PRIOR_SUMMARY_MAX_CHARS)
    m = _RESUMO_RE.search(texto)
    corpo = m.group(1).strip() if m else ""
    # O cap vale TAMBÉM no bloco extraído: quando '## Resumo' é a última seção
    # do artefato, o lookahead do regex casa no fim do texto e traz o registro
    # inteiro — o resumo viraria uma cópia, que é justamente o que se quer
    # evitar. E protege de um modelo que ignore o teto de palavras.
    return _cap(corpo or texto, config.PRIOR_SUMMARY_MAX_CHARS)


def _cabecalho(texto: str) -> str:
    """O artefato SEM o registro verbatim, em tamanho de insumo direto.

    É o outro lado do `_resumo`: os dois cortam o registro fora, mas o resumo
    comprime o cabeçalho para PRIOR_SUMMARY_MAX_CHARS (fase antiga) e este aqui
    o devolve como está, para o cap do bloco direto decidir (fase anterior).

    Em artefato sintetizado — as 7 receitas sem `consolidate: record` — não há
    linha de registro e o texto volta intacto. Cabeçalho vazio (orquestrador
    falhou) também devolve o texto inteiro: sem isso a fase seguinte receberia
    um bloco vazio, que é pior do que receber o registro bruto.
    """
    texto = texto or ""
    cabeca, marcador, _ = texto.partition(_RECORD_HEADING)
    return cabeca.strip() if marcador and cabeca.strip() else texto


def _plural(unidade: str) -> str:
    """Plural do rótulo da unidade, para o contrato de saída.

    O 's' colado no fim serve para 'grupo' e 'conceito', mas não para rótulo
    composto: 'grupo-alvo' virava 'grupo-alvos'. Em composto ligado por hífen o
    plural vai no primeiro elemento ('grupos-alvo'), que é a forma que a receita
    da leitura setorial pede.
    """
    unidade = (unidade or "").strip()
    if "-" in unidade:
        cabeca, _, resto = unidade.partition("-")
        return f"{_plural(cabeca)}-{resto}"
    if not unidade:
        return ""
    return unidade if unidade.endswith("s") else f"{unidade}s"


def _registro(texto: str) -> str:
    """Só o REGISTRO verbatim de um artefato, sem o cabeçalho consolidado.

    É o que uma fase com `inject.record` pede: as unidades como as lentes as
    escreveram. O cabeçalho é a compressão DAS MESMAS unidades — mandar os dois
    é mandar o material duas vezes, e a segunda já vem com um juízo pronto: na
    sessão 6527b12c4b50 o '## Resumo' da ideação abria com "a fase convergiu em
    cinco frentes concretas" e ia junto das 20 ideias para a clusterização, cuja
    tarefa é justamente decidir quantos grupos o material rende ("não precisa
    injetar esse resumo para clusterizar, isso influencia na resposta", revisão
    do designer, 2026-08-06). Eram 4.474 chars, 17% daquele prompt.

    Artefato sem linha de registro (consolidação sintética) volta inteiro: lá o
    cabeçalho não duplica nada, é o artefato.
    """
    texto = texto or ""
    _, marcador, corpo = texto.partition(_RECORD_HEADING)
    return corpo.strip() if marcador and corpo.strip() else texto


def _compile_record(contribs: list[PhaseContribution]) -> str:
    """As contribuições da fase VERBATIM, com a autoria como estrutura.

    Determinístico e sem chamada de LLM: é a compilação que o `consolidate:
    record` grava como artefato. A autoria deixa de ser uma instrução no prompt
    ('PRESERVE A AUTORIA', que o modelo obedece ou não) e passa a ser o próprio
    formato do arquivo — nenhum nome pode se perder, porque nenhum nome é
    reescrito.
    """
    return "\n\n".join(
        f"### {c.agent_name} ({c.role})\n{c.text.strip()}" for c in contribs
    )


# Cabeçalho de unidade dentro de uma contribuição: o '### <conceito>' que o
# contrato de saída manda a lente escrever (ver _output_contract). O corpo vai
# até o próximo '###' ou o fim do texto.
# ⚠ Quantificadores limitados por `S5852`: `(.+?)` seguido de `[ \t]*$` é o par que
# casa o mesmo espaço, e a busca é parcial — tempo quadrático em entrada adversa.
# Teto de 400 para título de unidade/seção; nada real chega perto.
_UNIT_HEAD_RE = re.compile(r"(?m)^###[ \t]{1,20}(.{1,400}?)[ \t]{0,20}$")
# O mesmo, um nível acima: as seções que o orquestrador escreve no cabeçalho de
# uma fase transposta ('## Resumo', '## G1, …').
_SECTION_HEAD_RE = re.compile(r"(?m)^##[ \t]{1,20}(.{1,400}?)[ \t]{0,20}$")
# Id de unidade no começo do cabeçalho ('G1, Renovação assistida…' -> 'g1'). É
# por ele que as lentes se encontram: o id é estável entre elas, o nome nem
# sempre (uma abrevia, outra copia inteiro). Sem id, o casamento cai no
# cabeçalho normalizado.
_UNIT_ID_RE = re.compile(r"^\s*([A-Za-z]{1,3}\s?\d{1,3})\b\s*[,.:\-–—]?")
_WS_RE = re.compile(r"\s+")


def _split_blocks(texto: str, rx: re.Pattern) -> tuple[str, list[tuple[str, str]]]:
    """Um texto partido em (preâmbulo, [(cabeçalho, corpo)]) pelos headings de `rx`.

    Preâmbulo é o que vem ANTES do primeiro heading — o contrato proíbe, mas
    proibição não é garantia, e material fora de bloco não pode evaporar num
    reagrupamento determinístico.
    """
    texto = (texto or "").strip()
    heads = list(rx.finditer(texto))
    if not heads:
        return texto, []
    preambulo = texto[: heads[0].start()].strip()
    blocos: list[tuple[str, str]] = []
    for i, m in enumerate(heads):
        fim = heads[i + 1].start() if i + 1 < len(heads) else len(texto)
        blocos.append((m.group(1).strip(), texto[m.end():fim].strip()))
    return preambulo, blocos


def _unit_key(cabecalho: str) -> str:
    """A chave pela qual a MESMA unidade se reconhece entre lentes diferentes."""
    m = _UNIT_ID_RE.match(cabecalho or "")
    if m:
        return _WS_RE.sub("", m.group(1)).casefold()
    return _WS_RE.sub(" ", (cabecalho or "").strip()).casefold()


def _transpose_units(
    contribs: list[PhaseContribution],
) -> tuple[list[tuple[str, str, str]], str] | None:
    """As contribuições reagrupadas POR UNIDADE, sem chamada de LLM.

    Cada lente entrega '### G1 … ### Gn'; aqui a tabela vira de lado: uma seção
    '## <unidade>' com as lentes dentro, na ordem em que participaram. É o
    trabalho que a consolidação da fase 4 do comitê fazia por prompt — lendo
    70.567 chars e devolvendo 35.802 de paráfrase, com o conceito às vezes
    renomeado e a lente às vezes fundida.

    A ordem das unidades é a da PRIMEIRA lente que as escreveu; unidade que só
    aparece numa lente entra no fim, na ordem em que apareceu. Nada é
    descartado: preâmbulo e contribuição sem '###' nenhum vão para uma seção
    final própria, com autoria.

    Devolve `([(chave, título, corpo)], sobras)` — estruturado, não renderizado,
    porque o cabeçalho do orquestrador ainda vai ser costurado unidade a unidade
    (os `fields.phase_level` vivem DENTRO do conceito, nunca num mapa à parte:
    "ficam descontextualizados do conceito", revisão do designer, 2026-08-06,
    item 13). None quando NENHUMA contribuição tem unidade — aí não há o que
    transpor e o chamador cai na consolidação por modelo (fail-soft: o formato
    da lente é do modelo, e um desvio dele não pode custar o artefato).
    """
    ordem: list[str] = []
    titulo: dict[str, str] = {}
    por_unidade: dict[str, list[tuple[PhaseContribution, str]]] = {}
    sobras: list[tuple[PhaseContribution, str]] = []
    for c in contribs:
        preambulo, unidades = _split_blocks(c.text, _UNIT_HEAD_RE)
        if preambulo:
            sobras.append((c, preambulo))
        for cabeca, corpo in unidades:
            k = _unit_key(cabeca)
            if k not in por_unidade:
                ordem.append(k)
                por_unidade[k] = []
                # O título exibido é o da primeira lente a escrever a unidade:
                # as outras podem tê-lo abreviado, e o id da fase anterior é o
                # que as fases seguintes citam.
                titulo[k] = cabeca
            por_unidade[k].append((c, corpo))
    if not ordem:
        return None
    unidades = [
        (
            k,
            titulo[k],
            "\n\n".join(
                f"### {c.agent_name} ({c.role})\n{corpo}".rstrip()
                for c, corpo in por_unidade[k]
            ),
        )
        for k in ordem
    ]
    fora = "\n\n".join(f"### {c.agent_name} ({c.role})\n{txt}" for c, txt in sobras)
    return unidades, fora


# Onde os `fields.phase_level` moram dentro de um bloco transposto. É um heading
# e não linhas soltas no fim do último bloco de lente por uma razão dura: solto,
# o recorte por lente engolia os campos junto com a lente que por acaso vinha
# antes deles (o corte só reabre em heading). Como bloco próprio, eles são o que
# são — o que o orquestrador acrescentou sobre o conceito inteiro, sem dono
# entre as lentes.
_PHASE_LEVEL_HEADING = "### Síntese da fase"

# Cabeçalho de contribuição dentro de um artefato: '### Nome da Lente (papel)'.
# O papel é o que identifica — nome é grafia, papel é id de receita.
_LENS_HEAD_RE = re.compile(r"^###[ \t]{1,20}.{1,400}?[ \t]{0,20}\(([a-z][a-z0-9_-]{0,100})\)[ \t]{0,20}$")


def _slice_lens(texto: str, role: str, papeis: set[str]) -> str:
    """O insumo sem as contribuições das OUTRAS lentes.

    Numa fase de PONTUAÇÃO o agente recebia o refinamento das quatro lentes para
    escrever uma nota de 1 a 5 e uma linha de justificativa: medido em
    6527b12c4b50, 57.624 chars de insumo para 3.751 de saída, e 35.402 desses
    chars eram as outras três lentes. O `researcher` lia a análise de
    monetização do `market-analyst` para pontuar aderência a JTBD.

    Só some o que é ATRIBUÍDO a outro papel da sessão: o corte é por cabeçalho
    '### … (papel)' com papel conhecido, então o conceito do clustering
    ('### G1, Renovação…') e os campos de nível de conceito ficam de pé. Um
    heading qualquer reabre o fluxo, para um bloco descartado nunca engolir o
    que vem depois dele.
    """
    if not texto or not papeis:
        return texto
    out: list[str] = []
    pulando = False
    for ln in texto.split("\n"):
        if ln.startswith("#"):
            m = _LENS_HEAD_RE.match(ln)
            outro = m.group(1) if m else ""
            pulando = bool(outro) and outro in papeis and outro != role
        if not pulando:
            out.append(ln)
    return _BLANKS_RE.sub("\n\n", "\n".join(out)).strip()


def _classifica_secoes(
    secoes: list[tuple[str, str]], chaves: set[str]
) -> tuple[str, dict[str, str], list[tuple[str, str]]]:
    """As seções do cabeçalho em três destinos: o resumo, o que casa com uma
    unidade, e o resto.

    O resto NUNCA é descartado — um campo de fase legítimo e um id inventado
    chegam aqui iguais, e só quem lê o artefato sabe distinguir os dois.
    """
    resumo = ""
    por_chave: dict[str, str] = {}
    extras: list[tuple[str, str]] = []
    for titulo, corpo in secoes:
        if _WS_RE.sub(" ", titulo).strip().casefold() == "resumo":
            resumo = resumo or corpo
            continue
        k = _unit_key(titulo)
        if k in chaves and k not in por_chave:
            por_chave[k] = corpo
        else:
            extras.append((titulo, corpo))
    return resumo, por_chave, extras


def _bloco_da_unidade(unidade: tuple[str, str, str], por_chave: dict[str, str]) -> str:
    """As lentes da unidade e, abaixo, o que o orquestrador escreveu para ela."""
    k, titulo, corpo = unidade
    bloco = f"## {titulo}\n\n{corpo}"
    nivel = por_chave.get(k, "").strip()
    return f"{bloco}\n\n{_PHASE_LEVEL_HEADING}\n{nivel}" if nivel else bloco


def _merge_transpose(
    cabecalho: str, unidades: list[tuple[str, str, str]], fora: str
) -> str:
    """O cabeçalho do orquestrador costurado no corpo transposto.

    O '## Resumo' vai para o topo (é o que `_resumo` entrega às fases seguintes)
    e cada seção que o orquestrador escreveu para uma unidade desce para DENTRO
    do bloco dela, depois das lentes. O que ele escreveu e não casa com unidade
    nenhuma vira seção própria no fim — nunca é descartado, porque um campo de
    fase legítimo e um id inventado chegam aqui iguais, e só quem lê o artefato
    sabe distinguir os dois.
    """
    preambulo, secoes = _split_blocks(cabecalho, _SECTION_HEAD_RE)
    resumo, por_chave, extras = _classifica_secoes(
        secoes, {k for k, _t, _c in unidades}
    )
    # Sem heading de resumo, o preâmbulo É o resumo (o modelo escreveu o texto e
    # esqueceu o título). Com heading, ele é material solto e vai para o fim.
    if preambulo and not resumo:
        resumo = preambulo
    elif preambulo:
        extras.append(("Fora do cabeçalho", preambulo))

    partes: list[str] = []
    if resumo.strip():
        partes.append(f"## Resumo\n{resumo.strip()}")
    partes += [_bloco_da_unidade(u, por_chave) for u in unidades]
    if fora.strip():
        partes.append(f"## Fora dos blocos\n\n{fora.strip()}")
    partes += [f"## {t}\n{c.strip()}" for t, c in extras if c.strip()]
    return "\n\n".join(partes)


def _compose_prior(
    blocks: list[tuple[str, str]], *, direct: int = 1, record: bool = False
) -> str:
    """Insumo de uma fase: os `direct` artefatos mais recentes DIRETOS, os
    anteriores em resumo. Implementa o BLOCO 6 do spawn-protocol.

    Antes, o prior era a concatenação crua de tudo, cortada em
    ORCH_CONTEXT_MAX_CHARS pelo COMEÇO — as fases recentes, que são o insumo
    real da tarefa, eram as primeiras a sumir. O agente então recebia o
    enquadramento e as ideias brutas, nunca os conceitos clusterizados que
    deveria refinar, e preenchia a lacuna alucinando (revisão do designer,
    2026-08-05, itens 1, 3, 4, 5, 7, 8, 10 e 13).

    `record` (= `inject.record` da fase) decide o que "direto" significa num
    artefato de `consolidate: record`: o cabeçalho consolidado (default) ou o
    registro verbatim. Sem esse corte o direto ia SEMPRE inteiro, o que
    contradizia o próprio contrato do modo — o cabeçalho existe para ser o que
    as fases seguintes recebem. Medido na sessão 23f3e8d41b47: o registro da
    fase 1 era 49% do prompt da ideação, que já tinha o consolidado dela logo
    acima, e o excedente truncava o briefing.

    Os dois lados são EXCLUDENTES: quem pede o registro recebe o registro, não
    registro + cabeçalho. Ver `_registro`.
    """
    if not blocks:
        return ""
    corte = max(0, len(blocks) - max(1, direct))
    partes = []
    for i, (nome, texto) in enumerate(blocks):
        if i < corte:
            corpo = _resumo(texto)
        else:
            corpo = _cap(
                _registro(texto) if record else _cabecalho(texto),
                config.PRIOR_DIRECT_MAX_CHARS,
            )
        partes.append(f"## {nome}\n{corpo}")
    return "\n\n".join(partes)


def _cap_context(text: str) -> str:
    """Contexto pro Groq (que tem teto de request no free tier): cap por seção
    (## fase) + cap total. Mantém todas as fases representadas, cada uma bounded.
    NÃO usar no entregável (qwen local) — lá o prior vai completo."""
    parts = re.split(r"(?=\n## )", text or "")
    capped = "".join(_cap(p, config.ORCH_SECTION_MAX_CHARS) for p in parts)
    return _cap(capped, config.ORCH_CONTEXT_MAX_CHARS)

# Regra de tom de voz Aira: vai em todo system prompt voltado a texto visível. A
# redação mora em `llm/provider.NO_DASH_RULE`, ao lado do `_clean_dash` que a
# garante — aqui é só o apelido local que os prompts já usavam.
_NO_DASH = NO_DASH_RULE

_ORCH_SYSTEM = (
    "Você é o {title}, que conduz uma sessão de trabalho com um time de "
    "especialistas e escreve em {language}. Sintetize com fidelidade, mas SEM "
    "amaciar: preserve o que cada lente trouxe de mais específico, concreto e "
    "contundente (exemplos, números, táticas, discordâncias reais). Corte "
    "platitude e generalidade: se uma frase serviria para qualquer projeto, ela "
    "não entra. Não invente além do que o time trouxe. Preserve as tags "
    "[fonte: …] e [premissa: …] junto de cada dado que as carrega — elas são o "
    "lastro do dado, nunca as remova nem as separe dele. EXCEÇÃO: em célula de "
    "tabela numérica vai SOMENTE o número; a tag fica na justificativa em texto, "
    "nunca dentro da célula. Nunca escreva tag vazia ('[premissa]:') como rótulo. "
    + _NO_DASH
)

# Contrato de rastreabilidade dos spawns (grounding-protocol.md + BLOCO 5b do
# spawn-protocol.md do skill): todo dado específico sai com tag inline. Sem isto
# o transcript nasce sem lastro e o entregável reprova em "Grounding e
# proveniência" (q18-opp-fast-r2/r3: zero tags em toda a sessão).
_GROUNDING_TAG_RULE = (
    "- Todo dado específico que você escrever (número, valor monetário, "
    "percentual, data, norma ou regulação, valuation, base de clientes, métrica "
    "de player nomeado) leva uma tag inline IMEDIATAMENTE APÓS o dado: "
    "[fonte: {arquivo/registro de onde veio}] quando tem origem no seu dossiê "
    "ou nos registros da sessão, ou [premissa: {base da suposição}] quando é "
    "estimativa sua. Dado específico sem tag é falha de output; plausibilidade "
    "não substitui rastreabilidade. Nunca use nome de fase como fonte.\n"
)

# Em DIVERGÊNCIA a régua acima trabalha contra a tarefa. Uma ideia de 40 palavras
# com duas tags inline vira um bloco que o leitor não entende sem abrir o dossiê
# — e a tag ali não lastreia um dado, lastreia a INSPIRAÇÃO, que é outra coisa.
# A proposta é do designer (2026-08-05): tirar a tag do meio da ideia e registrar
# o embasamento num campo próprio, quando a receita pedir. A rastreabilidade não
# se perde: o que vira afirmação factual é o refinamento e a priorização, e lá a
# régua cheia continua valendo.
_GROUNDING_DIVERGENCE_RULE = (
    "- NÃO pontue a ideia com tags inline: aqui você está propondo, não "
    "reportando. Se um campo do formato pedir o embasamento, é nele que entram "
    "o dado e a origem ([fonte: …] do seu dossiê, ou [premissa: …] quando a "
    "base é sua). Ideia sem lastro é legítima nesta fase — declare-a como "
    "aposta em vez de vesti-la de fato.\n"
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
    "converge-decision-matrix": ("Monte a matriz de decisão grade-completa: TODAS as ideias finalistas (>=3 quando houver opções distintas reais) nas linhas x TODOS os critérios-guia nas colunas. Pontue cada célula de 1 a 5 com justificativa de 1 linha; total de cada ideia = score normalizado de 0 a 100, isto é " + SCORE_FORMULA + ", todos os critérios com o mesmo peso (" + SCORE_FORMULA_PESOS + "). Para CADA ideia dê também impacto (0-100) e viabilidade (0-100) derivados das notas. Ordene por total e recomende a vencedora com o porquê específico. Se só há um conceito real, diga isso em vez de encenar comparação."),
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
# Fase SEM lentes (enquadramento, clusterização por orquestrador, consolidação):
# o artefato é a saída de uma chamada só e não tem cabeçalho separado do corpo.
# Sem um '## Resumo' declarado, o `_resumo` cai no recorte do início e o briefing
# chega às fases seguintes cortado no meio da frase — foi o
# '[…]' que o designer viu no prompt
# de TODAS as fases (2026-08-05), porque o bloco cortado era sempre o mesmo: a
# fase 0. Com o bloco declarado, a compressão passa a ser escolha do autor.
_PEDE_RESUMO = (
    "ABRA o registro com uma seção '## Resumo' de no máximo 120 palavras, em "
    "texto corrido: o que esta fase concluiu, suficiente para quem só ler isso "
    "conseguir trabalhar em cima. Depois dela, o registro completo."
)

# A mesma exigência, mas para o ENQUADRAMENTO. O "depois dela, o registro
# completo" acima é um convite a escrever um documento, e numa fase que ainda
# não tem registro nenhum o modelo o preencheu com o único esqueleto que
# conhecia: o do readout final, que a postura do manifesto declara em toda
# chamada do orquestrador. Medido: o briefing da fase 0 saiu de 3.325 chars
# (23f3e8d41b47) para 11.869 (0a94fda9c127), com '# Mapa de Oportunidades'
# nomeando e ordenando cinco oportunidades antes de a primeira lente rodar. E
# esse texto é injetado em TODAS as consolidações (_briefing), então o
# pré-julgamento contaminava a sessão inteira. Regressão minha, do commit
# d4a696e; achada ao investigar os itens 10 e 11 do designer.
_PEDE_RESUMO_FRAME = (
    "ABRA com uma seção '## Resumo' de no máximo 120 palavras, em texto corrido: "
    "o enquadramento em uma passada, suficiente para quem só ler isso conseguir "
    "trabalhar em cima. Depois dela, o briefing em si. Isto é um ENQUADRAMENTO, "
    "não o readout final e não um registro de sessão: não reproduza a estrutura "
    "do documento de entrega (mapa de oportunidades, mapa de riscos, "
    "recomendação executiva), não liste nem ordene soluções e não decida nada "
    "que o time ainda vai produzir. Fica em torno de 400 palavras."
)

_AUTO_GATE_GUIDANCE = (
    "Modo autônomo, sem usuário presente para responder: derive o resultado desta "
    "fase diretamente do desafio e dos registros anteriores, em uma única passada. "
    "Não faça perguntas, não proponha turnos de conversa e não aguarde confirmação."
)


# Unidades de registro que se repetem no MESMO output (o agente entrega N delas
# numa resposta só). 'participant'/'session' são unidade única: o budget da
# primitiva já é o teto da resposta inteira.
_MULTI_UNIT = {"item", "group", "idea", "concept", "item × criterion"}

# `record.unit` vem em inglês do frontmatter da primitiva; o prompt é PT-BR e
# "Produza exatamente 5 item(s)" lê mal justamente onde o contrato precisa ser
# inequívoco. Slug desconhecido cai em "bloco".
_UNIT_LABEL = {
    "item": "ideia",
    "group": "grupo",
    "idea": "ideia",
    "concept": "conceito",
    # 'participant' é UMA unidade por resposta (o próprio agente) — "um bloco por
    # bloco" era o que saía com o rótulo genérico.
    "participant": "lente",
    "session": "registro",
    "item × criterion": "conceito",
}


def _spawn_max_tokens(word_cap: int | None = None) -> int | None:
    """Teto DURO de geração das lentes (None = default do provider). O teto suave
    via prompt não segura modelo verboso (medição-8: Haiku entregou 7,7k chars sob
    '~250 palavras'); o hard cap é a rede.

    A FOLGA importa: com o duro colado no alvo (palavras × 3 tokens), ele cortava
    exatamente quando o modelo acertava o tamanho pedido — a última frase saía
    guilhotinada e a lente parecia truncada mesmo obedecendo. Com margem, quem
    define o tamanho é a instrução do prompt e o teto duro só pega desvio real.

    `word_cap` vem do budget da fase (runner._phase_word_cap); sem ele, cai no
    CREW_SPAWN_WORD_CAP global."""
    cap = config.SPAWN_WORD_CAP if word_cap is None else word_cap
    if cap <= 0:
        return None
    return min(config.LLM_MAX_TOKENS, int(cap * 3 * config.SPAWN_TOKEN_HEADROOM))


# '## Seus dossiês' e '## Seus instrumentos' do card são DECLARAÇÃO PARA O MOTOR
# (é literalmente o que dossier.parse_declared e methods.parse_declared leem),
# não instrução para o agente. Depois de resolvidas, elas voltam ao prompt uma
# vez — como bloco injetado ou como catálogo de ferramenta — e a cópia crua no
# system vira duplicata pura (revisão do designer, 2026-08-05).
#
# E não é só token: a tabela lista TODAS as slices e TODOS os métodos do card,
# enquanto o que chega ao agente é um recorte (o bind do manifesto, a política
# da fase, o filtro de modo). Manter as duas contradiz o cabeçalho que diz "estas
# são as ÚNICAS fontes que você pode citar", e é o mesmo mecanismo do INDEX.md
# que produziu 178 das 189 tags de dossiê medidas no corpus: o modelo lê o nome
# e cita como se tivesse lido o conteúdo.
# Mesma dupla de supressão do `_RESUMO_RE` acima, pelas mesmas duas razões
# medidas: o grupo é exigido pelo S5850 (bug) e o S6019 é falso positivo.
_DECLARACOES_RE = re.compile(
    r"(?ims)^##\s+Seus\s+(?:dossi\S*|instrumentos)\s*$.*?(?=(?:^##\s)|\Z)"  # NOSONAR(S6019,S6395)
)
# Comentário HTML no card é nota de AUTORIA, endereçada a quem escreve o
# markdown, não ao agente: os 23 cards abrem com a "REGRA DE PORTABILIDADE"
# (este arquivo não pode citar times, receitas, fases numeradas…). Para o modelo
# aquilo é uma instrução sobre um arquivo que ele não está editando — ruído que
# ainda por cima fala de fases e times, justamente o que a persona não deve
# mencionar. Mesmo tratamento que as slices de dossiê já recebem
# (dossier._strip_noise). Revisão do designer, 2026-08-05.
_HTML_COMMENT_RE = re.compile(r"[ \t]{0,20}<!--.{0,20000}?-->[ \t]{0,20}\n?", re.DOTALL)
_BLANKS_RE = re.compile(r"\n{3,}")


def _so_a_tabela(m: re.Match) -> str:
    """Tira a TABELA de declaração, não a seção inteira.

    O que o motor já consumiu é a tabela (quais dossiês/métodos este agente
    declara) — ela vira injeção de conteúdo ou catálogo de ferramenta, e repetir
    o nome ao lado é o mecanismo que produz tag de fonte sem leitura.

    A PROSA dentro da mesma seção é outra coisa: é comportamento que o designer
    escreveu. Cortar o bloco inteiro a apagava sem aviso. Medido em 2026-08-09:
    10 cards, 1.858 chars, e seis deles perdiam a MESMA instrução
    anti-confabulação — "Sua âncora é X. Sem dados reais, trabalhe com ordens de
    grandeza explicitamente marcadas como estimativa; nunca invente números
    precisos". Três estão nos squads no ar (`avaliador-critico`,
    `estrategista-de-negocio`, `regulador-compliance`).

    O cabeçalho sai junto com a tabela: sem ela, "## Seus instrumentos" promete
    uma lista que não vem. A prosa restante se junta ao corpo da persona, que é
    onde ela deveria estar desde o começo.
    """
    corpo = [
        linha for linha in m.group(0).splitlines()[1:]
        if not linha.lstrip().startswith("|")
    ]
    texto = "\n".join(corpo).strip()
    return f"\n\n{texto}\n\n" if texto else ""


def _strip_declarations(persona: str) -> str:
    """A persona sem o que não é dirigido ao agente: as TABELAS que o motor já
    consumiu e os comentários de autoria do markdown."""
    limpa = _HTML_COMMENT_RE.sub("", persona or "")
    return _BLANKS_RE.sub("\n\n", _DECLARACOES_RE.sub(_so_a_tabela, limpa)).strip()


def _agent_system(
    persona: str, language: str, context: str = "", word_cap: int | None = None,
    mode: str = "", posture: list[str] | None = None,
) -> str:
    # Contexto do domínio do time (manifesto): dá aos spawns o sabor setorial que
    # antes vivia só no team.md e nunca chegava ao runtime. Vazio = sem bloco.
    ctx = f"\n\nContexto do domínio desta sessão:\n{context}" if context else ""
    # Posturas do time. Elas existiam desde sempre e chegavam SÓ ao orquestrador
    # (`_squad_system_extras`, um único call site) — e boa parte delas endereça
    # justamente quem nunca as recebia.
    #
    # O caso que decidiu isto: em `simulacao-de-impactos`, um squad NO AR, a
    # primeira postura manda "cada especialista entrega Impacto / Efeito /
    # Recomendação como listas de no máximo 4 itens curtos, sem parágrafos". É
    # contrato de formato para a lente, e nenhuma lente o via. Os três squads
    # ainda declaram uma postura de "Vocabulário: use X, evite Y" — que governa
    # o texto que as LENTES escrevem, não o que o orquestrador consolida.
    #
    # A escolha entre "fazer o campo alcançar o spawn" e "apagar as posturas mal
    # endereçadas" foi pela primeira: apagar remove requisito que o designer
    # escreveu de propósito; entregar implementa o contrato que o manifesto já
    # declara. Custo medido: ~600 tokens por spawn, ~1,4% da sessão.
    post = (
        "\n\nPosturas sempre ativas deste time:\n" + "\n".join(f"- {p}" for p in posture)
        if posture else ""
    )
    # Teto de palavras (CREW_SPAWN_WORD_CAP): o wall-time da sessão é dominado pelo
    # VOLUME gerado pelas lentes (medições 1-7 do timing.jsonl, 2026-07-22/23) — o
    # teto corta o tempo quase linearmente. Com teto, o bullet de profundidade é
    # SUBSTITUÍDO (não somado) pra não instruir em direções opostas.
    # O teto suave tem que ser o MESMO da fase (runner._phase_word_cap), senão o
    # prompt pede 250 palavras enquanto o hard cap permite 2.000 — e o modelo
    # obedece o texto, desperdiçando o orçamento que a primitiva concedeu.
    cap = config.SPAWN_WORD_CAP if word_cap is None else word_cap
    if cap > 0:
        depth = (
            f"- Responda em até ~{cap} palavras: cada frase deve "
            "mudar uma decisão; corte contexto que o time já tem.\n"
            # O teto é orçamento a distribuir, não um lugar onde parar de repente.
            # Sem esta linha o modelo escreve no ritmo normal e o texto acaba no
            # meio do último item — o que o revisor lê como truncamento, e é.
            "- Esse teto é orçamento: distribua-o entre os itens que a tarefa "
            "pede, para caberem TODOS. Prefira cada item mais curto a entregar "
            "os primeiros completos e faltar com os últimos, e sempre feche o "
            "raciocínio, nunca pare no meio de uma frase.\n"
        )
    else:
        depth = (
            "- Profundidade sobre brevidade: 3 pontos densos e específicos valem mais que "
            "8 genéricos.\n"
        )
    return (
        f"{_strip_declarations(persona)}{ctx}{post}\n\n"
        f"Escreva em {language}, com qualidade de especialista:\n"
        "- Seja concreto: mecanismos reais, exemplos nomeados, números/estimativas "
        "quando couber, táticas acionáveis.\n"
        "- Proibido floreio e platitude. Se uma frase serviria para qualquer desafio "
        "('é importante alinhar stakeholders', 'garantir qualidade'), corte-a.\n"
        "- Fique 100% na sua lente: não seja equilibrado nem cubra todos os lados; "
        "seu valor é o ângulo afiado.\n"
        f"{_GROUNDING_DIVERGENCE_RULE if mode == 'divergence' else _GROUNDING_TAG_RULE}"
        f"{depth}"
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


def _corpus_do_grounding(artifacts, *, ligado: bool):
    """Os registros das fases como corpus do grounding, com os cabeçalhos reais.

    O nome do ARQUIVO vai junto do nome da fase. A rubrica `readout-workshop`
    cobra "cada afirmação-chave tem origem num artefato `NN-*.md` da sessão", e
    o motor entregava só '## {nome da fase}': o juiz não tinha como casar
    afirmação com trilho e respondia "Não avaliado", que contava como reprovação.
    O `artifact:` da receita existe desde sempre e nunca saía do loader.

    ⚠ Cabeçalhos e texto saem da MESMA lista, e o `strict=True` do zip é o que
    garante isso. Separá-los em dois laços é como o cap do lado da síntese se
    desalinhou do prior que devia cortar — um muda, o outro tem de mudar junto.
    """
    secoes = [f"{a.artifact or a.phase_id}.md — {a.name}" for a in (artifacts or [])]
    if not (ligado and artifacts):
        return None, None
    texto = "\n\n".join(
        f"## {s}\n{a.text}" for s, a in zip(secoes, artifacts, strict=True)
    )
    return texto, secoes


def _quantos_blocos(phase: RecipePhase, unidade: str, units: int,
                    declare_count: bool) -> str:
    """A letra que governa QUANTOS blocos a lente deve produzir.

    A quantidade só é PEDIDA em divergência, onde o número é escolha de
    condução ("gere 5 ideias"). Em convergência ela tem de emergir do material,
    e o contrato desfaz a aritmética em letra — sem repetir o número. Dizer "o
    teto cobre até 8 grupos" defendia o agente da divisão (2000 ÷ 250) mas
    plantava o 8: "isso vai fazer ele se limitar na quantidade de grupos"
    (revisão do designer, 2026-08-06).
    """
    if declare_count and units > 1:
        return f"Produza exatamente {units} {_plural(unidade)}."
    elif phase.units_from == "prior" and units > 1:
        # A fase COBRE unidades que já existem: o número não é alvo nem
        # conclusão, é o que chegou. Sem esta letra o contrato dizia "não
        # existe número-alvo" enquanto a task dizia "para CADA UM dos
        # conceitos, sem pular nenhum" — e o modelo resolvia a contradição
        # entregando os primeiros. Note que NÃO se deduz de `inject.record`:
        # a clusterização também recebe o registro da fase anterior, mas as
        # unidades que ela ENTREGA (os grupos) são criação dela.
        return (
            f"Um bloco para CADA {unidade} que chegou das fases anteriores, "
            f"todos, na ordem em que aparecem lá. Não pule nenhum, não funda "
            f"dois e não invente um {unidade} novo. O orçamento de palavras "
            f"desta fase foi dimensionado para {units} — se chegarem mais, "
            "encurte cada um para caberem todos."
        )
    elif units > 1:
        return (
            f"NÃO existe número-alvo de {_plural(unidade)} neste formato: quantos "
            "são é conclusão sua, tirada do material — a não ser que a tarefa "
            "desta fase declare uma quantidade, e aí vale a dela. Se o material "
            f"render poucos, sobra orçamento; se render muitos, encurte cada "
            f"{unidade} para caberem TODOS. Nunca funda {_plural(unidade)} "
            "distintos nem invente um para bater um número."
        )
    else:
        return ""


class CrewRunner:
    def __init__(
        self,
        provider: LLMProvider | None = None,
        max_workers: int | None = None,
        synth_provider: LLMProvider | None = None,
        phase_models: dict[str, str] | None = None,
        synth_model: str | None = None,
        tenant_id: str = "",
        user_id: str | None = None,
    ):
        self.provider = provider or get_llm_provider()
        # Tenant dono desta execução, para o ledger de custo do api-app. Default vazio
        # porque o runner é construído sem tenant em todo teste e em toda instância só
        # de chat; vazio faz o evento ser descartado no `_publica_usage`, não faz a
        # sessão falhar. Quem tem o valor é a ROTA (`Depends(get_resolved_tenant_id)`),
        # e é ela que o passa — o worker não tem como resolvê-lo sozinho.
        self._tenant_id = tenant_id
        # Usuário que disparou esta execução, para o ledger de custo. Já chega validado
        # como UUID pela rota (`user_id_do_sub`); `None` é valor legítimo e não degrada
        # nada — o evento continua tendo dono (o tenant), só não tem autor. É o caso da
        # reconciliação de sessões órfãs no boot, que não tem chamador HTTP (RN-037).
        self._user_id = user_id
        # Override de modelo por fase (id da fase → spec 'provider:model'); fases sem
        # entrada usam o provider default. Cache por spec pra não reconstruir o client.
        self._phase_models: dict[str, str] = phase_models or {}
        self._provider_cache: dict[str, LLMProvider] = {}
        # Split de provider: a estruturação do entregável roda num LLM local
        # robusto (sem rate limit); as fases usam o provider principal (Groq).
        # Com provider stub (testes/offline), a síntese herda o stub — sem rede.
        if synth_provider is not None:
            self.synth_provider = synth_provider
        elif synth_model:  # override explícito vence (inclusive sobre herdar o stub)
            self.synth_provider = build_provider(synth_model)
        elif isinstance(self.provider, StubProvider):
            self.synth_provider = self.provider
        else:
            self.synth_provider = get_synth_provider()
        # Default serializado (config.MAX_WORKERS=1) pra caber no TPM do free tier.
        self.max_workers = config.MAX_WORKERS if max_workers is None else max_workers
        # Streaming de tokens ao vivo (raciocínio + resposta) e a fase corrente —
        # setados por run()/_run_phase. Com execução serializada (MAX_WORKERS=1) a
        # fase corrente é estável; com spawn paralelo os deltas de uma fase se
        # intercalam (best-effort: o display ao vivo é sinal, não o artefato final).
        self._on_token: Callable[[str, str, str], None] | None = None
        self._cur_phase_id = ""
        # Sessão corrente — só para carimbar a telemetria de timing (engine/timing.py).
        self._session_id = ""
        # Dossiês por agente da sessão corrente — DossierInjection carrega o
        # texto E a procedência (o que entrou, o que o cap cortou, o que foi
        # declarado e não existe). A procedência alimenta o log de auditoria e
        # a régua de fonte. Vazio fora de uma sessão (ex.: instância só de chat).
        self._dossiers: dict[str, DossierInjection] = {}
        # Papéis da sessão corrente (recorte por lente). Vazio fora de uma
        # sessão — e vazio desliga o recorte, que é o lado seguro do erro.
        self._session_roles: set[str] = set()
        # slug do agente -> `dossier:` do manifesto. Guardado porque a política
        # de injeção por fase re-resolve o dossiê e precisa preservar a mesma
        # restrição de binding do resolve inicial.
        self._dossier_binds: dict[str, str | None] = {}
        # Refs de dossiê ABERTAS pelos agentes no caminho de ferramenta
        # (engine/toolbox.py). Os spawns rodam em paralelo, daí o lock. Entram na
        # régua de fonte junto das pré-injetadas: o que qualquer agente teve em
        # mãos na sessão é fonte citável, e sem isto uma tag legítima de slice
        # aberta sob demanda seria contada como sem lastro.
        self._opened_refs: set[str] = set()
        self._opened_lock = threading.Lock()
        # Enquadramento da sessão corrente (o texto da PRIMEIRA fase), guardado
        # para as consolidações. Ver _briefing(): reparsear o prior atrás dele
        # não funciona, porque o texto de um artefato traz os próprios '## '.
        self._briefing_text = ""
        # Modo da sessão corrente (setado por run()): False = autônomo (default),
        # True = HITL/manual (usuário presente nos gates). Decide qual condução
        # autoral a fase de gate recebe (orchestrator × orchestrator_auto/fallback).
        self._interactive = False
        # Cancelamento cooperativo (setado por run()): a thread do runner não pode
        # ser morta de fora sem derrubar o processo, então ela mesma checa.
        self._should_cancel: Callable[[], bool] | None = None

    def _abre_a_sessao(self, session_id: str, squad: Squad, squad_slug: str,
                       recipe, challenge: str, interactive: bool) -> list[Member]:
        """Resolve as lentes do time e grava os dois registros de abertura: o guard
        de fallback e o evento `session_start`. Devolve os membros resolvidos."""
        # Auditoria (opt-in, engine/audit.py): primeiro evento da sessão, já com
        # squad e receita carregados — precisa do nome real do time/receita, não
        # só do slug pedido. `audit.record` já é no-op com a flag desligada, mas
        # Python avalia os kwargs (a comprehension de `members`) ANTES de entrar
        # na função — o `if audit.enabled()` evita montar essa lista à toa em
        # toda sessão quando a auditoria nem está ligada.
        # O `sem_fallback` ANTES do bloco de auditoria, e incondicional — mesma
        # regra dos outros dois guards do runner (`synthesizer_ausente` e
        # `modelo_da_fase_indisponivel`), pelo mesmo motivo: `CREW_AUDIT_LOG`
        # nasce DESLIGADO, então gravar só ali é trocar um `logger.warning` que
        # ninguém lê por um coletor que ninguém ligou.
        #
        # Este guard escapou da correção original e ficou 100% invisível na
        # configuração padrão: o operador pede cadeia de fallback, ela não sobe,
        # a sessão inteira roda sem rede e nenhuma superfície registra. Achado
        # pelo revisor adversarial em 2026-08-10 — e o teste que eu tinha
        # escrito para ele ligava a auditoria, codificando o defeito como
        # correto, exatamente como os testes do P9 faziam.
        if getattr(self.provider, "sem_fallback", ""):
            timing.record(
                kind="degradacao", session=session_id, qual="sem_fallback",
                detalhe=str(self.provider.sem_fallback)[:200],
            )
        if audit.enabled():
            audit.record(
                session_id, "session_start",
                squad=squad.name, squad_slug=squad_slug, recipe=recipe.name,
                challenge=challenge, interactive=interactive,
                # Vazio no caminho normal. Preenchido quando o operador pediu
                # cadeia de fallback e ela não subiu: a sessão roda sem rede, e
                # sem este campo isso só existia num `logger.warning` de startup.
                sem_fallback=getattr(self.provider, "sem_fallback", ""),
                dossier_mode=config.DOSSIER_MODE,
                agent_cap=config.DOSSIER_AGENT_MAX_CHARS,
                file_cap=config.DOSSIER_FILE_MAX_CHARS,
                model=getattr(self.provider, "model", type(self.provider).__name__),
                synth_model=getattr(
                    self.synth_provider, "model", type(self.synth_provider).__name__
                ),
                members=[{"role": m.role, "agent": m.agent} for m in squad.members],
            )
        members: list[Member] = [(loader.load_agent(m.agent), m.role) for m in squad.members]
        # Dossiês por agente (binding `dossier:` do manifesto): âncora factual da
        # lente, injetada no spawn do dono (grounding-protocol: só o próprio dossiê).
        self._dossiers = self._build_dossiers(squad, {a.slug: a for (a, _r) in members})
        self._dossier_binds = {m.agent: m.dossier for m in squad.members}
        # Os papéis DA SESSÃO INTEIRA (não os da fase): é contra eles que o
        # recorte por lente reconhece um '### Nome (papel)' no insumo. A fase 5
        # do comitê recorta material que a fase 4 escreveu, e o `validator` nem
        # participou de lá — usar só os papéis da fase corrente deixaria de
        # reconhecer exatamente os blocos que se quer cortar.
        self._session_roles = {m.role for m in squad.members}
        # Idem: o laço monta 4 comprehensions por agente com dossiê a cada
        # sessão; sem a flag ligada isso é custo puro para uma chamada que
        # depois é no-op.
        if audit.enabled():
            for slug, inj in self._dossiers.items():
                audit.record(
                    session_id, "dossier", agent=slug, mode=inj.mode, chars=inj.chars,
                    declared=[s.ref for s in inj.declared],
                    injected=[s.ref for s in inj.injected],
                    dropped_by_cap=[s.ref for s in inj.dropped_by_cap],
                    missing=[s.ref for s in inj.missing],
                )
        return members

    def _fontes_da_sessao(self) -> set[str] | None:
        """O inventário de SESSÃO da régua de fonte: a resolução de abertura por
        agente mais o que foi aberto por ferramenta.

        É deliberadamente mais largo do que o que cada spawn recebeu — o recorte
        `inject.dossier: N` da fase não entra —, porque tag herdada de qualquer
        fase continua legítima no entregável: a régua erra para o leniente e
        nunca inventa reprovação.

        `None` (e não conjunto vazio) quando nenhum membro tem dossiê: sem
        inventário não se inventa reprovação, e é `None` que desliga a régua.
        """
        return (
            {r for inj in self._dossiers.values() for r in inj.refs}
            | self._opened_refs
        ) or None

    def _monta_o_entregavel(self, squad: Squad, recipe, challenge: str,
                            session_id: str, prior: str, members: list,
                            result: SessionResult):
        """O entregável final e a telemetria dele.

        O quality-gate roda DENTRO do build, depois da estruturação: o
        verificador vê a projeção do entregável final (o que o receptor recebe),
        nunca o prior bruto truncado — e um `fail` dispara uma rodada de reparo
        antes de o selo sair reprovado.
        """
        member_names = _distinct([a.name for (a, _r) in members])
        # O verify_fn nasce mesmo sem template: receitas com fallback markdown
        # ganham a cobertura mínima do gate (verificação do markdown, sem reparo).
        verify_fn = self._build_verify_fn(squad, challenge, session_id, result.artifacts)
        _t0 = time.perf_counter()
        deliverable = build_deliverable(
            recipe=recipe,
            squad=squad,
            challenge=challenge,
            member_names=member_names,
            prior=prior,
            artifacts=result.artifacts,
            synth_provider=self.synth_provider,
            verify_fn=verify_fn,
            session_id=session_id,
            # ⚠ Fora do "Onde" de T10, e sem isto T10 seria letra morta: o parâmetro
            # existiria e ninguém o passaria. A `operation` é derivada lá dentro, por
            # fragmento — aqui viaja só a identidade da sessão.
            usage_id=self._usage_id(OP_SYNTHESIS),
            # Inventário de SESSÃO da régua de fonte (engine/deliverable.
            # _fonte_defect): a resolução de abertura por agente mais o que foi
            # aberto por ferramenta. É deliberadamente mais largo do que o que
            # cada spawn recebeu (o recorte `inject.dossier: N` da fase não
            # entra): tag herdada de qualquer fase continua legítima no
            # entregável, e a régua erra para o leniente — nunca inventa
            # reprovação. Vazio quando nenhum membro tem dossiê nesta sessão →
            # None desliga a régua (sem inventário não se inventa reprovação).
            fontes_injetadas=self._fontes_da_sessao(),
        )
        timing.record(
            kind="deliverable_total", session=session_id,
            dur_s=round(time.perf_counter() - _t0, 2), built=deliverable is not None,
            # Modelo que ESTRUTUROU o entregável (P5): sem ele o A/B
            # entregável→modelo→tempo é impossível de reconstruir depois.
            synth_model=getattr(self.synth_provider, "model", type(self.synth_provider).__name__),
        )
        if deliverable is not None:
            result.deliverable = deliverable
            result.readout = deliverable.html
            result.readout_format = "html"
            # Fail persistente do gate (P2): o status do runner reflete a
            # reprovação. As rotas só comparam com "paused", então nada quebra;
            # o consumidor decide o que fazer com o sinal (o motivo legível vai
            # em deliverable.degraded_reason / data.degradacao.motivo).
            if deliverable.degraded_reason:
                result.status = "degraded"
            logger.info(
                "[%s] entregável: degraded=%s painel=%d/%d slots_faltando=%d%s",
                session_id, deliverable.degraded, deliverable.panel_ok,
                deliverable.panel_total, len(deliverable.missing_slots),
                f" motivo={deliverable.degraded_reason}" if deliverable.degraded_reason else "",
            )
        else:
            # A síntese é a fonte preferida do readout; sem ela, o último artefato
            # produzido; sem artefato nenhum, texto vazio. Três casos em cascata —
            # escritos como ternário aninhado, ninguém lia qual vencia (`S3358`).
            synth = [a for a in result.artifacts if a.primitive == "synthesis"]
            ultimo = result.artifacts[-1].text if result.artifacts else ""
            result.readout = synth[-1].text if synth else ultimo
            # Cobertura mínima do gate para receitas sem template (fallback
            # markdown): mesma régua, sem ciclo de reparo (não há estruturação a
            # reparar). O veredito fica em result.verification; nada bloqueia.
            if verify_fn is not None and result.readout.strip():
                result.verification = verify_fn(result.readout, None)
        # Fim de verdade da sessão (NÃO a pausa em gate acima, que `return`a antes
        # daqui): é o único ponto de `session_end`, senão o ciclo de vida mentiria
        # para quem lê o log ("acabou" numa sessão que só pausou). Guarda de
        # `enabled()`: `phases`/`missing_slots` são montados por sessão à toa
        # se não guardados.
        return deliverable

    def _prior_das_feitas(self, done: list, adjustments: dict) -> list:
        """O prior de uma RETOMADA: os artefatos já concluídos, com os ajustes
        do facilitador logo abaixo do bloco que cada um substitui — senão a
        escolha o deixaria órfão."""
        prior_blocks: list[tuple[str, str, str]] = []
        for a in done:
            prior_blocks.append((a.phase_id, a.name, a.text))
            if a.phase_id in adjustments:
                prior_blocks.append(
                    (a.phase_id, "Ajuste do facilitador (substitui o acima)",
                     adjustments[a.phase_id])
                )
        # O enquadramento é o primeiro bloco — inclusive numa RETOMADA, em que
        # ele veio de `done_artifacts` e não desta execução.
        self._briefing_text = prior_blocks[0][2] if prior_blocks else ""
        return prior_blocks


    def _executa_fase(self, squad: Squad, members: list, phase: RecipePhase,
                      challenge: str, session_id: str, result: SessionResult,
                      prior_blocks: list, adjustments: dict, on_phase,
                      gate_pause) -> bool:
        """Uma fase da receita, do prior ao gate. `True` = pausar a sessão.

        Devolve booleano em vez de levantar porque a pausa em gate é desfecho
        NORMAL da sessão (HITL), não erro: o chamador precisa devolver o
        `result` com o que já rodou.
        """
        _t0 = time.perf_counter()
        # Quantos artefatos vão INTEIROS. A receita manda (`inject.direct`);
        # sem declaração, a síntese final decide a partir de clustering +
        # refinamento + priorização e leva os três, e as demais levam o
        # último. Era fixo no motor, mas é decisão de condução: a
        # priorização pontua os conceitos da fase 3 lendo o refinamento da
        # fase 4, e com 1 direto os conceitos chegavam como parágrafo.
        direct = phase.inject_direct or (
            config.PRIOR_DIRECT_SYNTHESIS if phase.primitive == "synthesis" else 1
        )
        # `inject.prior`: quais fases anteriores entram. Sem declaração,
        # todas — o encadeamento histórico. Com declaração, só as que a
        # tarefa usa: a clusterização é sobre as ideias, e a leitura setorial
        # ali é contexto que ninguém lê e todo mundo paga.
        selecionados = self._prior_blocks_for(phase, prior_blocks)
        # `inject.record`: só as fases cuja tarefa é SOBRE as unidades da
        # anterior (agrupar as ideias, detalhar os conceitos) recebem o
        # registro verbatim. As outras partem do consolidado.
        prior = _compose_prior(
            selecionados, direct=direct, record=bool(phase.inject_record)
        )
        artifact = self._run_phase(squad, members, phase, challenge, prior)
        timing.record(
            kind="phase_total", session=session_id, phase=phase.id,
            primitive=phase.primitive, dur_s=round(time.perf_counter() - _t0, 2),
            n_contributors=(artifact.contributors_total if artifact else 0),
            skipped=artifact is None,
        )
        if artifact is None:
            return False
        result.artifacts.append(artifact)
        if not prior_blocks:
            self._briefing_text = artifact.text
        prior_blocks.append((phase.id, artifact.name, artifact.text))
        if phase.id in adjustments:
            prior_blocks.append(
                (phase.id, "Ajuste do facilitador (substitui o acima)",
                 adjustments[phase.id])
            )
        logger.info("[%s] fase ok: %s (%s)", session_id, artifact.name, phase.primitive)
        if on_phase:
            on_phase(artifact)
        # Gate HITL: pausa DEPOIS da fase que produziu o que precisa de validação.
        if phase.gate and gate_pause and gate_pause(phase):
            result.status = "paused"
            result.paused_gate = PausedGate(kind=phase.gate, phase_id=phase.id)
            logger.info("[%s] pausa no gate '%s' (fase %s)", session_id, phase.gate, phase.id)
            return True
        return False

    def run(
        self,
        *,
        squad_slug: str,
        challenge: str,
        session_id: str,
        on_phase: Callable[[PhaseArtifact], None] | None = None,
        on_token: Callable[[str, str, str], None] | None = None,
        done_artifacts: list[PhaseArtifact] | None = None,
        gate_pause: Callable[[RecipePhase], bool] | None = None,
        should_cancel: Callable[[], bool] | None = None,
        adjustments: dict[str, str] | None = None,
        interactive: bool = False,
    ) -> SessionResult:
        """Roda a receita ponta a ponta. Resumível e gate-aware:

        · `done_artifacts`: fases já concluídas (retomada). Semeiam o resultado e
          reconstroem o `prior`; suas fases são puladas no laço.
        · `gate_pause(phase) -> bool`: chamado após uma fase com `gate`. Se True, o
          motor PARA e retorna `status="paused"` com `paused_gate`, sem entregável.
        · `adjustments`: {phase_id: texto} de edições do usuário, injetadas no `prior`
          como bloco autoritativo logo após a fase, sem sobrescrever o artefato.
        · `interactive`: True = HITL/manual (usuário presente); as fases de gate usam
          a condução autoral interativa (tasks.orchestrator). False (default) = sem
          interlocutor: fases de gate usam tasks.orchestrator_auto ou o fallback
          genérico — nunca o roteiro de entrevista. Snapshot do início da run; na
          retomada de um gate o chamador re-lê o modo e passa o valor fresco.

        Sem `gate_pause` (default), roda autônomo do início ao fim como antes."""
        self._on_token = on_token
        self._interactive = interactive
        self._should_cancel = should_cancel
        self._session_id = session_id
        # Relógio de parede da run. Somar os `dur_s` dos eventos NÃO dá o total:
        # com CREW_MAX_WORKERS=5 os spawns de uma fase se sobrepõem, e em
        # 0a94fda9c127 a soma dava 593s contra 561s de parede. Quem quer saber
        # quanto a sessão levou precisa do número medido, não da soma.
        _t_sessao = time.perf_counter()
        squad = loader.load_squad(squad_slug)
        recipe = loader.load_recipe(squad.recipe)
        members = self._abre_a_sessao(
            session_id, squad, squad_slug, recipe, challenge, interactive
        )
        adjustments = adjustments or {}

        result = SessionResult(
            session_id=session_id, squad=squad.name, recipe=recipe.name, challenge=challenge
        )
        # Retomada: semeia as fases já feitas e reconstrói o prior (com ajustes).
        done = list(done_artifacts or [])
        done_ids = {a.phase_id for a in done}
        result.artifacts = done
        # Blocos do prior (id da fase, nome, texto) em vez de uma string
        # acumulada: é _compose_prior quem decide, POR FASE, o que vai inteiro e
        # o que vai em resumo. Guardar a string pronta impediria essa escolha.
        # O id acompanha o bloco para a fase seguinte poder ESCOLHER quais
        # recebe (`inject.prior`); o ajuste do facilitador herda o id do artefato
        # que ele substitui, senão a escolha o deixaria órfão.
        prior_blocks = self._prior_das_feitas(done, adjustments)

        for phase in recipe.phases:
            if phase.id in done_ids:
                continue  # já concluída numa execução anterior (só dobra no prior acima)
            self._raise_if_cancelled()
            if self._executa_fase(
                squad, members, phase, challenge, session_id, result,
                prior_blocks, adjustments, on_phase, gate_pause,
            ):
                return result  # pausa em gate: sem entregável, ele só sai ao concluir

        # Entregável final estruturado (HTML navegável) a partir das fases
        # validadas. Sem template na receita → fallback no markdown da síntese.
        # O quality-gate roda DENTRO do build, DEPOIS da estruturação: o
        # verificador vê a projeção do entregável final (o que o receptor
        # recebe), nunca o prior bruto truncado — e um fail dispara uma rodada
        # de reparo antes de o selo sair reprovado.
        # O prior do ENTREGÁVEL é recomposto AQUI, não herdado do laço. A
        # variável que sobrava de `for phase in recipe.phases` era o insumo da
        # ÚLTIMA fase, montado ANTES de ela rodar — logo sem o artefato dela.
        # Como as 9 receitas terminam em `synthesis`, o que faltava era sempre a
        # Síntese Executiva: 107 de 107 sessões do banco.
        #
        # A evidência de que é seguro veio do próprio motor: o
        # `rebuild_deliverables.py` monta o prior com TODOS os artefatos e faz
        # isso há muito tempo, sem dano observado. Os dois caminhos discordavam
        # sobre o que é o prior — o rebuild não reproduzia a sessão, melhorava
        # ela em silêncio, e a bancada comparava os dois.
        #
        # `direct=PRIOR_DIRECT_SYNTHESIS` pelo mesmo motivo do prior da fase de
        # síntese: quem lê isto é uma estruturação, não uma lente. Custo medido:
        # +2.536 tokens de entrada, e 0 de 107 sessões encostam no cap do perfil
        # de nuvem (o prior máximo vai de 64.106 para 69.983 chars, 58% do teto).
        #
        # De quebra apaga o `UnboundLocalError` da retomada com todas as fases já
        # em `done_artifacts`: ali o laço não itera e `prior` nunca é atribuído.
        prior = _compose_prior(
            [(nome, texto) for _fid, nome, texto in prior_blocks],
            direct=config.PRIOR_DIRECT_SYNTHESIS,
        )
        # O retorno não é usado aqui: quem grava no `result` é o próprio método,
        # que precisa do entregável para decidir status e readout.
        self._monta_o_entregavel(
            squad, recipe, challenge, session_id, prior, members, result
        )
        if audit.enabled():
            audit.record(
                session_id, "session_end",
                # `result.status` ainda é "running" AQUI: quem carimba "done" é a
                # rota, depois de `run()` voltar. Gravar o valor cru fazia o log
                # dizer "running" numa sessão que terminou — e o `logs.md`
                # renderiza isso como "**Status:** running", que se lê como
                # sessão travada.
                #
                # Medido no acervo inteiro: `degraded` 17, `running` 2, **"done"
                # zero**. O log nunca conseguiu dizer que uma sessão deu certo,
                # desde que o campo existe. Achado no disparo ede347eb1aed.
                status="done" if result.status == "running" else result.status,
                dur_s=round(time.perf_counter() - _t_sessao, 2),
                degraded=getattr(result.deliverable, "degraded", None),
                degraded_reason=getattr(result.deliverable, "degraded_reason", ""),
                panel_ok=getattr(result.deliverable, "panel_ok", None),
                panel_total=getattr(result.deliverable, "panel_total", None),
                missing_slots=list(getattr(result.deliverable, "missing_slots", []) or []),
                phases=[a.phase_id for a in result.artifacts],
            )
        return result

    # ── quality-gate (verificação independente do entregável) ─────────────────

    def _build_verify_fn(
        self, squad: Squad, challenge: str, session_id: str,
        artifacts: list[PhaseArtifact] | None = None,
        source: str = "",
    ):
        """Callback do quality-gate quando o manifesto o liga
        (`quality_gate.enabled`); None = sem gate. O build_deliverable o chama
        DEPOIS da estruturação, passando a projeção do entregável final + as
        claims fortes — o verificador vê o que o receptor vê (fiel ao
        verificador-independente.md), não o prior bruto (que, truncado, gerava
        reprovação por defeito do próprio input). O grounding confere as claims
        contra os artefatos consolidados da sessão (`artifacts`), quando o
        manifesto não o desliga. Fail-soft: verify_deliverable nunca levanta."""
        qg = squad.quality_gate
        if not (qg and qg.enabled):
            return None
        rubric = self._load_rubric(qg.rubric)
        judge = self._judge_provider(qg)
        judge_model = qg.judge_model or f"synth:{getattr(judge, 'model', type(judge).__name__)}"
        # O env é eixo de operador e sobrepõe o manifesto: medir a dispersão
        # entre amostras é decisão do dia, não identidade do time.
        samples = max(1, config.GATE_SAMPLES or qg.samples)
        artifacts_text, artifacts_secoes = _corpus_do_grounding(
            artifacts, ligado=bool(qg.grounding)
        )

        def _verify(deliverable_text: str, claims: list[str] | None = None) -> dict:
            _t0 = time.perf_counter()
            verdict = verify_deliverable(
                sessao=session_id,
                provider=judge,
                challenge=challenge,
                deliverable_text=deliverable_text,
                language=squad.language,
                rubric_text=rubric,
                claims=claims,
                artifacts_text=artifacts_text,
                artifacts_secoes=artifacts_secoes,
                samples=samples,
                # ⚠ Fora do "Onde" de T11, e sem isto T11 seria letra morta. A
                # `operation` é derivada lá dentro, por passo: o juiz e a conferência
                # de lastro são duas chamadas distintas, com custos de ordem diferente.
                usage_id=self._usage_id(OP_QUALITY_GATE),
            )
            # Telemetria do veredito (P5): um evento por verificação com o
            # veredito derivado, status por dimensão, contagem de itens por
            # severidade, grounding e o juiz — dá pra calcular taxa de
            # pass/ressalva/fail por critério entre sessões no timing.jsonl.
            sev_counts: dict[str, int] = {}
            for it in verdict.itens:
                key = it.severidade or "sem-severidade"
                sev_counts[key] = sev_counts.get(key, 0) + 1
            dur_s = round(time.perf_counter() - _t0, 2)
            # `source` separa reprocessamento de sessão ao vivo na análise (o
            # rebuild_deliverables carimba "rebuild"). Só entra quando existe,
            # para o evento da sessão ao vivo seguir byte-idêntico ao histórico.
            _src = {"source": source} if source else {}
            timing.record(
                kind="quality_gate", session=session_id, **_src,
                dur_s=dur_s,
                ok=verdict.ok,
                veredito=verdict.veredito,
                veredito_llm=verdict.veredito_llm,
                dimensoes={d.dimensao: d.status for d in verdict.dimensoes},
                itens_por_severidade=sev_counts,
                grounding=verdict.grounding_ok,
                claims_sem_lastro=sum(1 for c in verdict.claims if c.suporte == "sem-lastro"),
                judge_model=judge_model,
                synth_model=getattr(
                    self.synth_provider, "model", type(self.synth_provider).__name__
                ),
                samples=samples,
                # Constante desde 2026-08-12, quando o modo `fast` saiu. O campo
                # fica porque o corpus histórico tem os dois valores e as
                # leituras que cruzam as duas épocas dependem dele.
                mode="full",
            )
            # Auditoria: veredito completo (dimensões + itens + claims), não só a
            # contagem por severidade do timing — o designer precisa do TEXTO do
            # que reprovou, não só de quantos itens. Guarda de `enabled()`: são
            # 3 comprehensions (dimensoes/itens/claims) por rodada de gate — as
            # que mais crescem num entregável longo com muitas claims.
            if audit.enabled():
                audit.record(
                    session_id, "quality_gate", **_src,
                    dur_s=dur_s,
                    ok=verdict.ok, veredito=verdict.veredito,
                    veredito_llm=verdict.veredito_llm,
                    dimensoes=[
                        {"dimensao": d.dimensao, "status": d.status,
                         "observacao": getattr(d, "observacao", "")}
                        for d in verdict.dimensoes
                    ],
                    itens=[i.model_dump() for i in verdict.itens],
                    claims=[c.model_dump() for c in verdict.claims],
                    grounding=verdict.grounding_ok,
                    judge_model=judge_model, samples=samples, mode="full",
                    # O lastro do ACUSADOR, que só existia em logger.info. É o
                    # número que diz se a régua "sem defeito grave" saiu da
                    # inércia: no corpus, 0 de 155 itens `alta` citavam, então o
                    # rebaixamento nunca rodou. `citacoes_conferiveis=None`
                    # significa que a defesa se DESARMOU (ninguém citou), não
                    # que ela rodou e não achou nada.
                    itens_rebaixados=verdict.itens_rebaixados,
                    citacoes_conferiveis=verdict.citacoes_conferiveis,
                    # O denominador dos dois acima. Sem ele, `citacoes_conferiveis
                    # = None` confunde "ninguém citou" com "não havia item grave".
                    itens_alta=verdict.itens_alta,
                    # E os que o CÓDIGO acrescentou, que não entram no de cima
                    # porque ele é fechado antes do grounding. Sem este campo,
                    # `fail` ao lado de `itens_alta: 0` não fecha a conta — e o
                    # selo desta base é decidido pelo dente do grounding com
                    # muito mais frequência do que pelo juiz.
                    itens_alta_grounding=verdict.itens_alta_grounding,
                    # Os dois campos do `5a7c8af`. Sem eles aqui, "não achei nos
                    # registros" e "não me deram os registros" voltam a ser
                    # indistinguíveis NA SUPERFÍCIE que alguém abre — que é
                    # exatamente o motivo de eles terem sido criados. O campo
                    # existir no `Verdict` e não chegar ao `logs.md` é a mesma
                    # classe C1 que aquele commit foi consertar, um andar acima.
                    corpus_grounding_cortado=verdict.corpus_grounding_cortado,
                    claims_rebaixadas_por_corte=verdict.claims_rebaixadas_por_corte,
                    # A dispersão entre amostras: com samples>1 o voto majoritário
                    # descartava as perdedoras, e é justamente a discordância que
                    # o disparo precisa medir.
                    vereditos_por_amostra=verdict.vereditos_por_amostra,
                    itens_por_amostra=verdict.itens_por_amostra,
                    # Sem isto, uma lista de amostras mais curta que `samples`
                    # se lê como consenso quando é perda silenciosa.
                    amostras_perdidas=verdict.amostras_perdidas,
                    amostras_perdidas_motivo=verdict.amostras_perdidas_motivo,
                    # A releitura conserta a sessão e apagaria a evidência de que
                    # houve o que consertar. Este é o único lugar onde a taxa de
                    # ilegibilidade do juiz fica medível depois do fato.
                    amostras_relidas=verdict.amostras_relidas,
                )
            return verdict.model_dump()

        return _verify

    def _judge_provider(self, qg) -> LLMProvider:
        """Provider do juiz: `quality_gate.judge_model` ('provider:model') quando
        declarado; senão o provider de síntese (comportamento anterior). Spec
        inválido cai no synth (fail-soft, não derruba a sessão)."""
        if not qg.judge_model:
            return self.synth_provider
        # Provider stub = teste/offline: o juiz herda o stub pelo MESMO motivo
        # que a síntese herda (__init__, "sem rede"). Sem este ramo, declarar
        # `judge_model` no manifesto transforma teste hermético em chamada de
        # rede — aconteceu em 2026-08-11, quando o pin do juiz do comitê fez
        # `test_quality_gate_runs_before_render_for_committee` gastar API e o
        # fail-soft `ok=False` do stub virar um veredito real.
        if isinstance(self.provider, StubProvider):
            return self.synth_provider
        try:
            return build_provider(qg.judge_model)
        except Exception as exc:
            logger.warning(
                "[LLM] juiz '%s' indisponível: %s; usando o provider de síntese",
                qg.judge_model, exc,
            )
            return self.synth_provider

    @staticmethod
    def _load_rubric(slug: str | None) -> str | None:
        """Rubrica de domínio (opcional) em library/knowledge/methods/{slug}.md. Path
        determinístico a partir do skill; ausente → None (dimensões canônicas).

        SEM o frontmatter, pelo mesmo motivo e com a mesma regex dos 44 cards de
        método (`engine.methods._read`): é metadado do LOADER, não do modelo —
        `name`, `type`, `kind`, `sources` não mudam comportamento nenhum.

        A rubrica era o ÚLTIMO arquivo do acervo que ainda entregava o próprio
        frontmatter ao modelo, e o `methods.py` já nomeava a lacuna na docstring
        do `_read` ("a rubrica NÃO passa por aqui — `runner._load_rubric` abre o
        arquivo direto"). Fechá-la é consistência com o que já roda em produção,
        não uma aposta nova.

        São 349 chars por passe no `readout-workshop` e 465 no `readout-crisis`,
        e a rubrica viaja em CADA passe do gate (17 de 19 sessões do acervo têm
        dois). Inércia PROVADA, não presumida: `_dimensoes_da_rubrica` e
        `_severidade_das_dimensoes` só olham linhas que casam a tabela
        `| nome | … | alta|média|baixa |`, e nenhuma linha de frontmatter casa —
        travado em `tests/test_gate_rubrica_frontmatter.py`.
        """
        if not slug:
            return None
        path = os.path.join(config.CREW_SKILL_DIR, "library", "knowledge", "methods", f"{slug}.md")
        try:
            from v2.engine.methods import _FRONTMATTER

            with open(path, encoding="utf-8") as f:
                return _FRONTMATTER.sub("", f.read()).strip()
        except OSError:
            logger.warning("rubrica '%s' não encontrada (%s); usando dimensões canônicas", slug, path)
            return None

    # ── por fase ────────────────────────────────────────────────────────────

    def _fase_de_orquestrador(self, squad: Squad, phase: RecipePhase,
                              challenge: str, prior: str) -> PhaseArtifact | None:
        """As fases que o orquestrador resolve sozinho: enquadramento e síntese.

        `None` quando a primitiva não é uma dessas — o chamador segue para o
        caminho de lentes.
        """
        prim = phase.primitive
        if prim == "frame-challenge":
            # A orientação autoral da fase (tasks.orchestrator) entra também aqui:
            # receitas que pedem critérios ponderados/restrições no briefing deixam
            # de perder essa instrução (antes só a consolidação a injetava).
            user = (
                "Enquadre o desafio num briefing curto e específico para o time: o "
                "problema real (não a versão genérica), o resultado buscado, e 2-3 "
                "hipóteses ou tensões iniciais concretas."
                f"{self._phase_guidance(phase)}\n\n"
                f"{_PEDE_RESUMO_FRAME}\n\n"
                f'Desafio: "{challenge}".'
            )
            return self._orch_artifact(squad, phase, user, name_fallback="Enquadramento")

        if prim == "synthesis":
            user = (
                "Sintetize a sessão num readout final DECISIVO e concreto para o "
                "cliente: a recomendação vencedora com o racional específico, os "
                "trade-offs reais, riscos nomeados e próximos passos acionáveis (quem "
                "faz o quê). Evite generalidade — se uma frase serviria para qualquer "
                f"projeto, corte.{self._phase_guidance(phase)}\n\n"
                # Idem: o prior da síntese chega com os 3 artefatos decisivos
                # inteiros. Era aqui que o _cap_context descartava clustering,
                # refinamento e priorização — e o readout saía inventado.
                f"Registros:\n{prior or '(vazio)'}"
            )
            return self._orch_artifact(squad, phase, user, name_fallback="Síntese & Readout")

        return None

    def _binda_synthesizer(self, squad: Squad, phase: RecipePhase) -> list:
        """O papel `synthesizer` é campo de TOPO do manifesto, não membro.

        `_resolve_members` não o encontra, então ele é bindado sob demanda para a
        fase que o pede (ex.: `converge-cluster`), aplicando a lente dedicada em
        vez de cair no orquestrador. Agente ausente devolve `[]` — fail-soft com
        rastro em DOIS lugares.
        """
        # Papel synthesizer: o manifesto o declara como campo de topo (squad.synthesizer),
        # não como membro, então _resolve_members não o encontra. Bindamos sob demanda
        # para a fase que o pede (ex.: converge-cluster) e aplicamos a lente dedicada
        # em vez de cair no orquestrador. Agente ausente → segue no fallback (fail-soft).
        if not (squad.synthesizer and "synthesizer" in phase.participants):
            return []
        try:
            return [(loader.load_agent(squad.synthesizer), "synthesizer")]
        except Exception as exc:  # agente ausente não derruba a fase
            logger.warning(
                "synthesizer '%s' indisponível: %s; clusterização vai pro orquestrador",
                squad.synthesizer, exc,
            )
            # Campo, não só log: a lente dedicada some e o entregável sai sem
            # nada que denuncie a troca. O `logger` do ambiente vivo vai para
            # um console que ninguém lê.
            #
            # O `timing` PRIMEIRO, e incondicional: `CREW_AUDIT_LOG` nasce
            # desligado, então gravar só na auditoria trocaria um console
            # não lido por um coletor desligado por default — o mesmo defeito
            # uma camada acima. A auditoria é superfície adicional, nunca a única.
            timing.record(
                kind="degradacao", session=self._session_id,
                qual="synthesizer_ausente", fase=phase.id, agente=squad.synthesizer,
            )
            if audit.enabled():
                audit.record(
                    self._session_id, "degradacao", qual="synthesizer_ausente",
                    fase=phase.id, agente=squad.synthesizer, erro=str(exc)[:200],
                )
        return []

    def _consolida_sem_membros(self, squad: Squad, phase: RecipePhase,
                               prior: str) -> PhaseArtifact | None:
        """Fase sem lente: o orquestrador consolida.

        A instrução autoral da fase (via `_orch_task`, sensível ao modo) vence o
        genérico; `variant` é hint.
        """
        prim = phase.primitive
        instr = self._orch_task(phase) or _ORCH_PHASE.get(
            prim, "Consolide os registros anteriores para esta fase."
        )
        hint = f" Modo desta fase: {phase.variant}." if phase.variant else ""
        user = f"{instr}{hint}\n\n{_PEDE_RESUMO}\n\nRegistros:\n{prior or '(vazio)'}"
        return self._orch_artifact(squad, phase, user, name_fallback=phase.name or prim)

    def _texto_da_fase(self, squad: Squad, phase: RecipePhase, contribs: list,
                       challenge: str, prior: str) -> tuple[str, bool]:
        """O texto do artefato: consolidado por LLM, ou o registro cru.

        `consolidate: none` não faz chamada nenhuma — o artefato é o que o agente
        escreveu. Numa fase de uma lente só, consolidar produzia um '## Resumo'
        que parafraseava a única contribuição e um '## Por lente' com uma lente:
        medido em 6527b12c4b50, 6,42 s e um prompt de 43.137 chars para devolver
        2.197 — "não tá agregando nada essa etapa" (revisão do designer,
        2026-08-06).
        """
        if phase.consolidate == "none":
            return _compile_record(contribs), all(c.ok for c in contribs)
        # A primitiva também na consolidação: é o `mode` dela que decide se esta
        # fase pode decidir (convergência) ou só registrar. `load_primitive` é
        # lru_cached — o `_spawn` já a carregou nesta mesma fase.
        cprim = loader.load_primitive(phase.primitive) if phase.primitive else Primitive(slug="")
        return self._consolidate(squad, phase, contribs, challenge, prior, cprim)

    def _run_phase(
        self, squad: Squad, members: list[Member], phase: RecipePhase, challenge: str, prior: str
    ) -> PhaseArtifact | None:
        self._cur_phase_id = phase.id
        prim = phase.primitive

        pronta = self._fase_de_orquestrador(squad, phase, challenge, prior)
        if pronta is not None:
            return pronta

        if prim == "round-robin":
            return self._run_round_robin(squad, members, phase, challenge, prior)

        selected = self._resolve_members(phase, members)
        selected = selected or self._binda_synthesizer(squad, phase)
        if not selected:
            return self._consolida_sem_membros(squad, phase, prior)

        contribs = self._spawn(
            selected, phase, challenge, prior, squad.language,
            squad.context, squad.posture,
        )
        if not contribs:
            return None
        text, cons_ok = self._texto_da_fase(squad, phase, contribs, challenge, prior)
        return PhaseArtifact(
            phase_id=phase.id,
            name=phase.name or prim,
            primitive=prim,
            text=text,
            contributors=_distinct([c.agent_name for c in contribs]),
            contributors_ok=sum(1 for c in contribs if c.ok),
            contributors_total=len(contribs),
            phase_ok=cons_ok,
            contributions=contribs,
            artifact=phase.artifact or "",
        )

    # ── helpers ───────────────────────────────────────────────────────────────

    @staticmethod
    def _resolve_members(phase: RecipePhase, members: list[Member]) -> list[Member]:
        parts = phase.participants
        if not parts:
            return []
        if "all" in parts:
            return list(members)
        return [(a, r) for (a, r) in members if r in parts]

    @staticmethod
    def _build_dossiers(
        squad: Squad, agents: dict[str, Agent]
    ) -> dict[str, DossierInjection]:
        """Dossiê por agente. Em 'legacy' só quem tem `dossier:` no manifesto
        recebe (comportamento histórico intacto). Em 'declared' o CARD manda —
        todo membro cujo card declara slices recebe — e o `dossier:` do
        manifesto, quando existe, RESTRINGE ao próprio dossiê. Era o `if
        m.dossier` que deixava 1 de 6 membros do Comitê com dossiê."""
        out: dict[str, DossierInjection] = {}
        for m in squad.members:
            if config.DOSSIER_MODE != "declared" and not m.dossier:
                continue
            agent = agents.get(m.agent)
            inj = resolve_dossier(agent.persona if agent else "", m.dossier)
            if inj.text:
                out[m.agent] = inj
        return out

    @staticmethod
    def _prior_blocks_for(
        phase: RecipePhase, blocks: list[tuple[str, str, str]]
    ) -> list[tuple[str, str]]:
        """Os blocos do prior que ESTA fase recebe, na ordem em que aconteceram.

        Sem `inject.prior`, todos — o encadeamento histórico, em que cada fase
        pagava pela sessão inteira. Com ele, só as fases declaradas. Uma seleção
        que não casa com bloco nenhum (id errado na receita, fase pulada) volta
        a ser TODOS: prompt sem insumo é pior do que prompt com insumo demais.
        """
        if not phase.inject_prior:
            return [(nome, texto) for _, nome, texto in blocks]
        querido = set(phase.inject_prior)
        escolhidos = [(nome, texto) for pid, nome, texto in blocks if pid in querido]
        if not escolhidos:
            return [(nome, texto) for _, nome, texto in blocks]
        return escolhidos

    @staticmethod
    def _lens_slices(phase: RecipePhase, role: str) -> bool:
        """Este papel recebe do insumo só a própria lente (`inject.lens`)?"""
        alvo = phase.inject_lens
        return bool(alvo) and ("all" in alvo or role in alvo)

    @staticmethod
    def _fields_for(phase: RecipePhase, role: str) -> list[str]:
        """`fields.per_unit` da fase para ESTE papel (lista simples vale p/ todos)."""
        pu = phase.per_unit
        if isinstance(pu, dict):
            return [str(x) for x in (pu.get(role) or [])]
        return [str(x) for x in (pu or [])]

    @staticmethod
    def _example_for(phase: RecipePhase, role: str) -> str:
        """`fields.example` da fase para ESTE papel (string vale p/ todos)."""
        ex = phase.example
        if isinstance(ex, dict):
            return str(ex.get(role) or "").strip()
        return str(ex or "").strip()

    @staticmethod
    def _unit_label_for(phase: RecipePhase, role: str) -> str:
        """`unit:` da fase para ESTE papel (string vale p/ todos)."""
        ul = phase.unit_label
        if isinstance(ul, dict):
            return str(ul.get(role) or "").strip()
        return str(ul or "").strip()

    @staticmethod
    def _phase_units(phase: RecipePhase, prim: Primitive, role: str = "") -> int:
        """Para quantas unidades de registro esta fase precisa ter espaço.

        A receita manda (`units:`), o env é só o fallback. O default global
        existia porque nenhuma receita declarava nada, mas ele é uma decisão de
        CONDUÇÃO — quantos conceitos um material rende não é propriedade do
        motor, e um número igual para toda fase de toda receita achatou a
        clusterização do comitê em 5 grupos onde antes saíam 8.

        `units:` DECLARADO vence a primitiva, inclusive quando ela diz que a
        unidade é única. `parallel-inquiry` registra por participante ("um bloco
        por lente"), o que descreve o inquérito genérico; no refinamento do
        comitê cada lente cobre os oito conceitos da fase 3, e tratar a fase como
        unidade única dava 1.440 palavras "por lente" onde o contrato precisava
        dizer 180 por conceito. Sem declaração, o comportamento anterior fica
        intacto: unidade única onde a primitiva assim a define.

        Por PAPEL quando a receita declara dict: na leitura setorial do comitê a
        lente de setor registra um bloco só (a leitura é uma) e a voz do cliente
        registra um por grupo-alvo, com as necessidades, dores e hipóteses dentro
        dele. Com um número único para a fase, os três campos saíam soltos e o
        leitor não sabia qual dor era de qual grupo ("o ideal é aninhar
        necessidades, dores e hipóteses dentro de grupo alvo", revisão do
        designer, 2026-08-06).
        """
        declarado = phase.units
        if isinstance(declarado, dict):
            declarado = declarado.get(role)
        if declarado and declarado > 0:
            return declarado
        if prim.record_unit not in _MULTI_UNIT:
            return 1
        return config.UNITS_PER_SPAWN

    @staticmethod
    def _budget_por_unidade(phase: RecipePhase, prim: Primitive, units: int) -> int:
        """As palavras que o contrato promete POR unidade.

        Quando a receita declara `budget:`, ele é o teto da resposta inteira e
        manda também aqui — senão o prompt carrega dois números que não fecham
        ("até ~400 palavras no total" e "até ~40 por ideia" para 5 ideias), e é
        de aritmética contraditória que o modelo tira conclusão errada sobre
        quanto (e quantos) entregar.
        """
        if phase.budget_words and units > 0:
            return max(1, phase.budget_words // units)
        return prim.budget_per_unit

    def _phase_word_cap(self, prim: Primitive, units: int, phase: RecipePhase | None = None) -> int:
        """Teto de palavras DESTA fase, do `record.budget_per_unit` da primitiva.

        O `CREW_SPAWN_WORD_CAP` é um teto único por resposta (250) aplicado a
        toda fase — mas o budget do protocolo é POR UNIDADE e varia muito:
        `parallel-inquiry` dá 400 por participante, `parallel-diverge` dá 40 por
        ideia, `synthesis` dá 800. O teto único estrangulava as fases de
        inquérito (400 pedidos, 250 entregues) e a lente era cortada no meio da
        entrega — a "resposta inútil" que o designer viu era a parte útil ficando
        do lado de fora. Nunca aperta mais que hoje: o max() garante que este
        cálculo só possa AFROUXAR o teto vigente.
        """
        # `budget:` da receita vence a primitiva: ela sabe quanto trabalho a fase
        # realmente pediu (ver RecipePhase.budget_words).
        if phase is not None and phase.budget_words:
            return max(phase.budget_words, config.SPAWN_WORD_CAP)
        if prim.budget_per_unit <= 0:
            return config.SPAWN_WORD_CAP
        derivado = prim.budget_per_unit * max(1, units)
        return max(derivado, config.SPAWN_WORD_CAP)

    def _output_contract(
        self, phase: RecipePhase, prim: Primitive, role: str, units: int,
        *, declare_count: bool = False,
    ) -> str:
        """BLOCO 8 do spawn-protocol: formato e elementos obrigatórios da saída.

        A receita já declarava `fields.per_unit` por fase (ex.: [titulo,
        descricao, problema, autor] na geração de ideias) e o runtime nunca lia
        — `RecipePhase` nem tinha o campo. Sem contrato, cada lente escolhia um
        formato, a fase seguinte tinha de reinterpretar em prosa, e o orçamento
        de tokens ia embora em parágrafo de introdução. Com contrato, a
        consolidação vira agregação.
        """
        campos = self._fields_for(phase, role)
        if not campos:
            return ""
        # `unit:` da fase vence o `record.unit` da primitiva: quem sabe o que é
        # uma unidade AQUI é a receita (ver RecipePhase.unit_label).
        unidade = self._unit_label_for(phase, role) or _UNIT_LABEL.get(
            prim.record_unit, "bloco"
        )
        # `field_notes:` da receita — o que o campo QUER dizer. Sem isto o
        # contrato mandava só o rótulo ('**problema:** <…>') e cada lente
        # inventava a semântica: 'problema' virou ora a dor do cliente, ora o
        # obstáculo da ideia. A definição existia, mas estava na task do
        # ORQUESTRADOR, que nem escreve as unidades (revisão do designer,
        # 2026-08-05).
        notas = phase.field_notes or {}
        # Unidade ÚNICA (a fase inteira é um bloco só, ex.: a leitura setorial):
        # não existe título a dar — o registro já grava a contribuição sob
        # '### Nome (papel)', e um '###' extra dentro dela é ruído. Sem esta
        # ramificação o primeiro campo virava cabeçalho e o modelo copiava o
        # placeholder: medido em 0a94fda9c127, o especialista de setor abriu a
        # fase 1 com '### <players_e_movimentos>'. Todos os campos viram linha.
        if units <= 1:
            cabeca, resto = None, campos
        else:
            cabeca, resto = campos[0], campos[1:]
        linhas = "\n".join(
            f"**{c}:** <{notas[c]}>" if notas.get(c) else f"**{c}:** <…>" for c in resto
        )
        # O cabeçalho do bloco leva o VALOR, não o rótulo. Com '### <cabeca>' o
        # modelo copiava o placeholder ao pé da letra: na fase 4 do comitê, cujo
        # primeiro campo se chama `funcionamento`, saíram 4 lentes escrevendo
        # '### <funcionamento>' como título de bloco ("ele tá repetindo essa
        # palavra sem sentido", revisão do designer, 2026-08-06). Com a definição
        # do campo no lugar do nome, o placeholder deixa de ser copiável.
        cabecalho = f"### <{notas.get(cabeca) or cabeca}>\n" if cabeca else ""
        # A quantidade só é PEDIDA em divergência, onde o número é uma escolha de
        # condução ("gere 5 ideias"). Em convergência ela tem de emergir do
        # material, e o contrato desfaz a aritmética em letra — sem repetir o
        # número. Dizer "o teto cobre até 8 grupos" defendia o agente da divisão
        # (2000 ÷ 250), mas plantava o 8: "isso vai fazer ele se limitar na
        # quantidade de grupos" (revisão do designer, 2026-08-06). O que resta é
        # a regra sem alvo nenhum: encurte para caberem todos, nunca funda nem
        # invente. A divisão continua derivável dos dois orçamentos; o que sai é
        # o número escrito por extenso no meio da instrução.
        quantos = _quantos_blocos(phase, unidade, units, declare_count)
        # Unidade única: a resposta INTEIRA é o bloco, então "um bloco por lente"
        # e "sem texto entre os blocos" descrevem uma estrutura que não existe.
        estrutura = (
            "Escreva SÓ estes campos, nesta ordem, sem parágrafo de introdução e "
            "sem conclusão:\n"
            if cabeca is None
            else f"Um bloco por {unidade}, sem parágrafo de introdução, sem "
            "conclusão e sem texto entre os blocos:\n"
        )
        # `fields.example`: um bloco preenchido de verdade. A definição do campo
        # sozinha não segurou o formato — as cinco lentes da priorização
        # entregaram a nota em quatro escalas ('5', '70/100', '100/100', '4/5')
        # na mesma fase, enquanto a única linha com formato exato E exemplo (a
        # 'NOTA <lente> — <conceito>: <n>' da task) saiu idêntica nas cinco.
        # …mas o bloco saía SEM FRONTEIRA, e é o único texto pronto num contrato
        # feito de lacunas: em 53aba4753fef o primeiro grupo-alvo do researcher
        # era o exemplo com sinônimos (mesmo público, mesmas frases, mesmo
        # desenho), e em 3a59d1cbbaf3 a vencedora tem o nome do exemplo das
        # fases 3-5. A ressalva "(o conteúdo é ilustrativo)" não segura: era
        # parênteses fraco depois de um "ao pé da letra" forte, e não existe
        # como separar forma de conteúdo quando o conteúdo RESPONDE a pergunta
        # que acabou de ser feita. Ganha o que a linha do `<>` já tem e que
        # nunca vazou: marcador sintático + verbo de proibição.
        #
        # A primeira rodada entregou só o VERBO. Medido no disparo 351ac18cc0fc:
        # a cerca e a proibição chegaram a 6 de 6 spawns com exemplo, o domínio
        # trocou e o eco de CONTEÚDO morreu — mas 8 de 8 blocos da fase 3 ainda
        # abriram o `conceito` com a frase literal do exemplo, o mesmo eco da
        # sessão pré-correção. Frase bem-formada é molde, e proibir em prosa não
        # desfaz molde.
        #
        # O marcador entrou onde faltava: no VALOR dos campos de prosa do próprio
        # `fields.example` (ver o comentário longo na receita). Campo de formato
        # mecânico — id, enum, número — segue com valor literal, que é para o que
        # o exemplo existe; campo de prosa vai em `<>`. Assim o exemplo ensina a
        # disposição sem entregar o fraseado, e copiá-lo vira não-conforme por
        # construção em vez de proibido por instrução.
        exemplo = self._example_for(phase, role)
        bloco_exemplo = (
            "Exemplo só de FORMATO, de outro setor, para você ver a disposição "
            "dos campos. O conteúdo não serve para esta sessão e não pode ser "
            f"reaproveitado, nem reescrito com outras palavras:\n"
            f"<exemplo>\n{exemplo}\n</exemplo>\n"
            "Nada de dentro de <exemplo> pode aparecer na sua resposta: nem o "
            "público, nem as palavras, nem o desenho das frases. Se um trecho "
            "seu puder ser lido como paráfrase do exemplo, refaça.\n"
            if exemplo
            else ""
        )
        return (
            f"\n\nFormato da saída (obrigatório).{' ' + quantos if quantos else ''} "
            f"{estrutura}"
            f"{cabecalho}{linhas}\n"
            "Tudo entre <> é instrução do que escrever ali: substitua pelo "
            "conteúdo, nunca copie o texto do <> nem o nome do campo.\n"
            f"{bloco_exemplo}"
            f"Até ~{self._budget_por_unidade(phase, prim, units)} palavras por {unidade}. "
            "Se um campo não tiver base, escreva 'não disponível' — nunca invente.\n"
            # Estes blocos são o registro que atravessa a sessão inteira e chega
            # ao entregável: quem os lê depois não viu o material que você está
            # vendo agora. Sem isto o output sai escrito para quem acabou de ler
            # a fase anterior, e fora dali não se sustenta (revisão do designer,
            # 2026-08-05: "as descrições parecem partir do princípio que o leitor
            # viu o conteúdo de contexto").
            f"Cada {unidade} tem de se sustentar POR SI SÓ, para quem não leu as "
            "fases anteriores: nomeie o que citar (o dado, o público, o "
            "mecanismo) em vez de apontar para ele ('o problema acima', 'esse "
            "público', 'o dado citado')."
            f"{self._phase_level_tail(phase)}"
        )

    def _phase_level_tail(self, phase: RecipePhase) -> str:
        """Os `fields.phase_level` pedidos ao AGENTE, quando não há orquestrador.

        Numa fase de `consolidate: none` ninguém consolida depois: o artefato é o
        que o agente escreveu. Os campos de nível de fase existiam mesmo assim
        (o critério de agrupamento da clusterização), e sem esta cauda eles
        sumiriam junto com a chamada que os produzia. Quem os escreve agora é
        quem tem a informação de primeira mão — o critério de agrupamento é lido
        "dos próprios conceitos", e era o orquestrador quem adivinhava o critério
        de outro.

        Só em fase de UM participante: com várias lentes, cada uma escreveria a
        sua versão do mesmo campo de fase.
        """
        if phase.consolidate != "none" or not phase.phase_level:
            return ""
        if len(phase.participants) > 1:
            return ""
        notas = phase.field_notes or {}
        itens = "\n".join(
            f"   - {c}: {notas[c]}" if notas.get(c) else f"   - {c}"
            for c in phase.phase_level
        )
        return (
            "\nDepois de TODOS os blocos, e só depois deles, feche com os campos "
            "de nível de fase, um por seção, com o título legível derivado do "
            "nome do campo ('como_podemos' vira '## Como podemos'):\n"
            f"{itens}\n"
            "Esta lista é exaustiva: nada além dela pode vir fora dos blocos."
        )

    def _phase_dossier(self, agent: Agent, phase: RecipePhase) -> DossierInjection | None:
        """O dossiê do agente NESTA fase, aplicando a política `inject.dossier`.

        Sem política (o normal), devolve o que foi resolvido uma vez no início da
        sessão — o dossiê não muda de fase para fase. Com política, re-resolve
        com o recorte: é o único jeito de o texto refletir o corte, porque o
        bloco é montado com cabeçalho de fontes citáveis e o agente é medido
        contra exatamente a lista que esse cabeçalho declara.
        """
        if phase.inject_dossier is None:
            return self._dossiers.get(agent.slug)
        if phase.inject_dossier == 0:
            return None
        bind = self._dossier_binds.get(agent.slug)
        return resolve_dossier(agent.persona, bind, limit=phase.inject_dossier)

    def _spawn_tools(
        self, provider: LLMProvider, agent: Agent, phase: RecipePhase, prim: Primitive
    ) -> toolbox.SpawnTools | None:
        """As ferramentas deste spawn, ou None para seguir na pré-injeção.

        Três condições, todas necessárias: o modo está ligado
        (`CREW_SPAWN_TOOLS`), o provider fala function calling (o stub e o SDK
        da Anthropic não, e é por isso que a suíte e a bancada seguem no caminho
        antigo sem nenhuma mudança) e o card declara alguma coisa para abrir.

        Fail-soft de propósito: qualquer problema ao montar o catálogo cai na
        pré-injeção. Um erro aqui não pode custar o material da lente.
        """
        # `getattr` e não `provider.supports_tools()`: o motor aceita provider
        # por duck typing (fakes de teste, providers de terceiros) e a única
        # coisa que a interface sempre teve é `complete`. Quem não anuncia
        # suporte segue na pré-injeção.
        suporta = getattr(provider, "supports_tools", None)
        if config.SPAWN_TOOLS == "off" or not (callable(suporta) and suporta()):
            return None
        try:
            st = toolbox.build(
                agent.persona,
                bind=self._dossier_binds.get(agent.slug),
                mode=prim.mode,
                dossier_limit=phase.inject_dossier,
                methods_limit=phase.inject_methods,
            )
        except Exception as exc:
            logger.warning("catálogo de ferramentas indisponível (%s): %s", agent.slug, exc)
            return None
        return st if st.ativo else None

    def _register_opened(self, inj: DossierInjection | None) -> None:
        """Guarda as refs que ESTE spawn abriu, para a régua de fonte da sessão."""
        if inj is None:
            return
        with self._opened_lock:
            self._opened_refs |= inj.refs

    def _raise_if_cancelled(self) -> None:
        """Ponto de parada cooperativo. A thread do runner é daemon e não pode ser
        morta de fora sem derrubar o processo (e junto as outras sessões), então
        ela mesma checa — entre fases e antes de cada membro."""
        if self._should_cancel is not None and self._should_cancel():
            raise cancel.SessionCancelled()

    def _spawn_structured(
        self, provider, sctx: structured.MatrixCtx, system: str, user: str,
        st, maxt: int | None, cb,
    ) -> str:
        """Chamada estruturada da lente + render. Levanta em QUALQUER desvio —
        o chamador refaz no contrato de texto (fail-soft por lente, nunca fase
        perdida nem sessão caída).

        O display ao vivo não recebe o JSON cru: 'reasoning' passa (as
        aberturas de dossiê continuam anunciadas, a sessão não parece travada),
        'content' é suprimido e o markdown rendido é emitido de uma vez no fim
        — a mesma régua do complete_tools, display é sinal, não artefato.
        """
        silencioso = None
        if cb is not None:
            def silencioso(kind: str, texto: str, _cb=cb) -> None:
                if kind == "reasoning":
                    _cb(kind, texto)
        # JSON gasta mais tokens que o markdown equivalente (nomes de campo,
        # aspas, chaves): 25% de folga sobre o teto da fase. Sem ela o payload
        # sai truncado, o parse falha e a lente refaz inteira no texto — o
        # desperdício que a folga custa menos do que evitar.
        maxt_est = None if maxt is None else min(config.LLM_MAX_TOKENS, int(maxt * 1.25))
        if st is not None:
            raw = provider.complete_tools(
                system, user, tools=st.tools, dispatch=st.dispatch,
                max_tokens=maxt_est, on_delta=silencioso,
                max_rounds=config.SPAWN_TOOL_ROUNDS,
                force_first=config.SPAWN_TOOLS_FORCE,
                response_format=sctx.response_format,
            )
        else:
            raw = provider.complete(
                system, user, max_tokens=maxt_est, on_delta=silencioso,
                response_format=sctx.response_format,
            )
        text = structured.render_matrix(raw, sctx)
        if cb is not None:
            cb("content", text)
        return text

    def _material_da_lente(self, provider, agent, phase: RecipePhase,
                           prim: Primitive):
        """O que a lente recebe ANTES da tarefa: catálogo de ferramenta, ou
        dossiê + métodos pré-injetados.

        Devolve `(SpawnTools|None, material, injeção de métodos, injeção de
        dossiê)`. O caminho de ferramenta só existe quando o provider fala
        function calling; senão vale a pré-injeção de sempre.
        """
        st = self._spawn_tools(provider, agent, phase, prim)
        if st is not None:
            material = f"{st.catalogo}\n"
            minj, inj = st.methods, st.dossier
        else:
            # BLOCO 2 do spawn-protocol: repertório de métodos filtrado pelo
            # modo DESTA fase. Resolvido por fase (não por agente como o
            # dossiê): o mesmo agente recebe brainstorming na divergência e
            # nada na priorização, que é o que o card declara na coluna Modos.
            minj = resolve_methods(
                agent.persona, prim.mode,
                enabled=phase.inject_methods != 0,
                limit=phase.inject_methods or None,
            )
            method_block = f"{minj.text}\n\n" if minj.text else ""
            # Dossiê do dono (grounding): base factual da lente, antes da
            # tarefa. A política da fase pode estreitá-lo; sem política, vale
            # o que foi resolvido uma vez no início da sessão.
            inj = self._phase_dossier(agent, phase)
            dossier = inj.text if inj else ""
            if not dossier:
                dossier_block = ""
            elif inj.mode == "declared":
                # O próprio bloco já traz o cabeçalho com as fontes citáveis
                # (gerado por resolve()) — não embrulhar numa segunda moldura.
                dossier_block = f"{dossier}\n\n"
            else:
                # Moldura genérica do legado: o texto é a pasta inteira
                # concatenada, sem cabeçalho de fontes citáveis embutido.
                dossier_block = (
                    "Seu dossiê (base factual desta lente; ancore afirmações setoriais "
                    "nele e declare premissa explícita quando ele não cobrir o dado):\n"
                    f"{dossier}\n\n"
                )
            # Dossiê ANTES dos métodos: o bloco de dossiê é estável por
            # agente na sessão inteira, o de métodos é filtrado pelo `mode`
            # da primitiva e muda a cada fase. Com o volátil na frente, o
            # prefixo comum entre as fases do mesmo agente morria no char 65
            # ("modo desta fase (inquiry)" vs "(divergence)") e o dossiê
            # inteiro deixava de ser cacheável.
            # Medido sobre os 203 spawns de gpt-5.4 em crew_data/logs/
            # (.tasks/prompts-review/02-medicao/medir_cache_producao.py):
            # cache hit de prefixo 16,1% → 21,1%, e NENHUMA das 13 sessões
            # piora. É reordenação de dois blocos informativos — nenhuma
            # instrução muda de lugar.
            material = f"{dossier_block}{method_block}"
        return st, material, minj, inj

    def _ctx_estruturado(self, provider, phase: RecipePhase, role: str,
                         units: int, task: str, prim: Primitive):
        """O contexto do spawn ESTRUTURADO da fase de matriz, ou None.

        A lente responde JSON conforme schema e o motor rende o markdown —
        bloco e linha NOTA saem da MESMA célula, e o contrato dispensa o
        example. Só ativa quando o provider anuncia (mesma régua do
        `supports_tools`) e quando a receita é derivável; `None` do
        `build_matrix_ctx` nunca é erro, é o fail-soft para o texto.
        """
        sctx = None
        if (
            config.PHASE_JSON_SCHEMA != "off"
            and phase.primitive == "converge-decision-matrix"
        ):
            anuncia = getattr(provider, "supports_json_schema", None)
            if callable(anuncia) and anuncia():
                sctx = structured.build_matrix_ctx(
                    phase, role, units=units, task=task,
                    per_unit_words=self._budget_por_unidade(phase, prim, units),
                )
                # Derivação que não fecha é o ÚNICO fallback sem rastro: o
                # provider anunciou, a flag está ligada, e mesmo assim o
                # spawn cai no texto sem marca no timing (a linha sai sem o
                # campo `structured`). É o cenário de drift receita×regex —
                # sem este log, o A/B mede a coisa errada em silêncio.
                if sctx is None:
                    logger.warning(
                        "caminho estruturado indisponível (fase %s, %s): a "
                        "derivação da receita não fechou; contrato de texto",
                        phase.id, role,
                    )
        return sctx

    def _tenta_estruturado(self, provider, sctx, system, base, user, st, inj, agent,
                           phase: RecipePhase, maxt, cb):
        """A tentativa do caminho estruturado. Falhou, refaz no texto — sem erro.

        Devolve `(texto, estruturado, prompt efetivo)`. `estruturado=False` marca o
        A/B de quem TENTOU e caiu; `None` (nunca tentado) fica com o chamador.
        """
        user_est = base + sctx.contract
        try:
            text = self._spawn_structured(provider, sctx, system, user_est, st, maxt, cb)
            if st is not None:
                self._register_opened(inj)
            return text, True, user_est  # o prompt EFETIVO (timing/audit)
        except Exception as exc:  # refaz no texto
            logger.warning(
                "spawn estruturado falhou (%s, fase %s): %s; "
                "refazendo no contrato de texto",
                agent.slug, phase.id, exc,
            )
            return "", False, user

    def _chama_em_texto(self, provider, system, user, st, inj, maxt, cb) -> str:
        """O contrato de texto, com ou sem laço de ferramenta."""
        if st is None:
            return provider.complete(system, user, max_tokens=maxt, on_delta=cb)
        text = provider.complete_tools(
            system, user, tools=st.tools, dispatch=st.dispatch,
            max_tokens=maxt, on_delta=cb,
            max_rounds=config.SPAWN_TOOL_ROUNDS,
            force_first=config.SPAWN_TOOLS_FORCE,
        )
        self._register_opened(inj)
        return text

    def _chama_a_lente(self, provider, sctx, system, user, base, st, inj, agent,
                       phase: RecipePhase, prim: Primitive, units: int):
        """A chamada em si, com os dois fallbacks. Devolve
        `(texto, ok, estruturado, prompt efetivo, t0)`.

        Dois degraus de degradação, nesta ordem: o caminho estruturado que falha
        refaz no contrato de texto, e a chamada que levanta vira contribuição
        indisponível — **menos** quando o erro é terminal, que sobe. Sem essa
        exceção à exceção, as 6 fases falham uma a uma e a sessão termina `done`
        com o entregável vazio.
        """
        ok = True
        # None = nunca tentado (linha do timing fica como sempre foi);
        # True/False marcam o A/B de quem tentou — é por aí que se mede.
        estruturado: bool | None = None
        _t0 = time.perf_counter()
        try:
            maxt = _spawn_max_tokens(self._phase_word_cap(prim, units, phase))
            cb = self._token_delta()
            if sctx is not None:
                text, estruturado, user = self._tenta_estruturado(
                    provider, sctx, system, base, user, st, inj, agent, phase, maxt, cb
                )
            if estruturado is not True:
                text = self._chama_em_texto(provider, system, user, st, inj, maxt, cb)
        except Exception as exc:  # fail-soft: uma lente que falha não derruba a fase
            # …mas provider morto derruba: sem isso, as 6 fases falham uma a
            # uma e a sessão termina 'done' com o entregável vazio.
            raise_if_terminal(exc, onde=f"fase {phase.id}, lente {agent.slug}")
            logger.warning("spawn falhou (%s): %s", agent.slug, exc)
            text = f"_(contribuição indisponível: {exc})_"
            ok = False
        return text, ok, estruturado, user, _t0

    def _registra_a_lente(self, prompt: tuple[str, str], material: tuple, *,
                          text, ok, estruturado, t0, agent, role,
                          fase: tuple[RecipePhase, Primitive, int], provider) -> None:
        """Timing e auditoria de UM spawn, mais o sinal de contribuição degenerada.

        `prompt` é `(system, user)`, `material` é `(st, inj, minj)` e `fase` é
        `(phase, prim, units)` — agrupados porque viajam sempre juntos, e porque
        separados levavam a assinatura a 14 parâmetros (`python:S107`, limite 13).

        ⚠️ `prim` e `units` entram DENTRO de `fase`, e não soltos, pelo mesmo
        motivo: soltos a assinatura iria a 13 e encostaria no teto da regra. Eles
        chegaram aqui tarde — a decomposição de `_spawn` moveu o bloco de
        auditoria que os lia do escopo da closure, e eles ficaram para trás como
        `NameError` sob `if audit.enabled():`.
        """
        system, user = prompt
        st, inj, minj = material
        phase, prim, units = fase
        dur_s = round(time.perf_counter() - t0, 2)
        extra = {} if estruturado is None else {"structured": estruturado}
        # Contribuição DEGENERADA: a chamada deu certo e voltou quase nada. É o
        # buraco do fail-soft acima, que só enxerga exceção — o "thinking
        # silencioso" (raciocínio adaptativo come o max_tokens) devolve 200 OK
        # com corpo vazio, e a lente some na consolidação sem um aviso.
        #
        # NÃO mexe em `ok`: ele significa "a chamada foi bem-sucedida", e
        # `phase_ok` deriva dele numa fase de lente única (deliverable.py:2542
        # → degraded). Rebaixar a entrega inteira por um piso escolhido a dedo
        # seria consequência, não visibilidade. Aqui o sinal é próprio.
        #
        # Piso medido, não arbitrado: em 219 spawns de sessões reais a mediana
        # é 3.087 chars e só 2 ficaram abaixo de 200 (33 e 119). 150 pega os
        # dois e passa longe do menor caso legítimo observado (222).
        if ok and len(text.strip()) < _MIN_SPAWN_CHARS:
            logger.warning(
                "spawn degenerado (%s, fase %s): %d chars — a lente respondeu, "
                "mas não há conteúdo utilizável",
                agent.slug, phase.id, len(text.strip()),
            )
            extra["degenerado"] = True
        timing.record(
            kind="spawn", session=self._session_id, phase=phase.id,
            agent=agent.slug, role=role,
            dur_s=dur_s,
            chars_in=len(user), chars_out=len(text), ok=ok, **extra,
        )
        # Auditoria: o prompt EFETIVO (system + user, o mesmo texto que foi ao
        # provider, não uma reconstrução) e a saída crua da lente. Guarda de
        # `enabled()`: as comprehensions de dossier_injected/dropped rodam a
        # cada spawn de cada sessão; sem isto seriam custo pago sempre, para
        # uma chamada que é no-op com a flag desligada.
        if audit.enabled():
            audit.record(
                self._session_id, "spawn", phase=phase.id, phase_name=phase.name,
                agent=agent.slug, agent_name=agent.name, role=role,
                system=system, user=user, output=text, ok=ok,
                dur_s=dur_s,
                model=getattr(provider, "model", type(provider).__name__),
                dossier_injected=[s.ref for s in inj.injected] if inj else [],
                dossier_dropped=[s.ref for s in inj.dropped_by_cap] if inj else [],
                methods_injected=minj.slugs,
                methods_dropped=[m.slug for m in minj.dropped_by_cap],
                # O que o agente DECLAROU ter aplicado (BLOCO 9). Separado do
                # que recebeu/abriu de propósito: a diferença entre as duas
                # listas é a única evidência que o log dá de que o repertório
                # virou trabalho, e não só material no prompt.
                methods_declared=parse_used_methods(text),
                phase_mode=prim.mode,
                word_cap=self._phase_word_cap(prim, units, phase),
                # Como o material chegou: 'tools' = o agente escolheu e
                # abriu; 'inject' = o motor pré-injetou. Sem isto o log
                # mostra as mesmas listas nos dois caminhos e não dá para
                # saber se uma slice ausente foi decisão do agente ou corte
                # do cap.
                material="tools" if st is not None else "inject",
                # O catálogo OFERECIDO (só no caminho de ferramenta): sem
                # ele não dá para ler a escolha do agente — 2 de 11 e 2 de 2
                # aparecem idênticos no log.
                dossier_catalog=(
                    [s.ref for s in st.dossier.declared] if st is not None else None
                ),
                # O mesmo para métodos, e ele FALTAVA. A ausência não era
                # inofensiva: `methods_declared` (logo acima) tem nome
                # parecido e significado oposto — é o que o agente DIZ ter
                # aplicado, parseado da saída dele. Quem lê o log procurando
                # "quantas opções o agente tinha" encontra aquele campo e
                # conclui errado.
                #
                # Foi o que aconteceu em 2026-08-09: medi "4 spawns pagaram
                # 2 rodadas para abrir 1 item de 1" e propus um limiar de
                # pré-injeção a partir disso. Reconstruindo o catálogo real
                # fora do log, eram DOIS com catálogo 1 — nos outros o
                # agente escolheu 1 entre 2 e 1 entre 4, onde "não há o que
                # escolher" simplesmente não vale. A proposta encolheu pela
                # metade porque o número era inventado por leitura torta.
                #
                # `None` (e não `[]`) no caminho de pré-injeção: lá não há
                # catálogo, e zero opções oferecidas é diferente de não ter
                # havido oferta nenhuma.
                methods_catalog=(
                    [m.slug for m in st.methods.declared] if st is not None else None
                ),
                # Só quando o caminho estruturado foi TENTADO: True = o texto
                # é render do JSON; False = caiu no contrato de texto.
                **extra,
            )

    def _uma_lente(self, member: Member, phase: RecipePhase, prim: Primitive,
                   challenge: str, prior: str, language: str, context: str,
                   posture: list[str] | None, declare_count: bool) -> PhaseContribution:
        """UMA lente da fase: monta o material, chama o provider, mede e registra.

        Era uma closure de 247 linhas dentro do `_spawn`, e o que ela fechava —
        fase, primitiva, desafio, prior, idioma, contexto e postura — agora é
        parâmetro explícito. Roda dentro de uma worker thread do pool.
        """
        self._raise_if_cancelled()
        agent, role = member
        # Por PAPEL: a receita pode dar unidades diferentes a lentes
        # diferentes na mesma fase (ver _phase_units).
        units = self._phase_units(phase, prim, role)
        task = phase.tasks.get(role) or _GENERIC_TASK.get(phase.primitive, _DEFAULT_TASK)
        # Provider resolvido UMA vez: reusado na chamada e no evento de
        # auditoria (o campo `model` tem que refletir quem respondeu de fato).
        provider = self._provider_for(phase.id)
        # Caminho de FERRAMENTA (decisão 9): o agente recebe o catálogo e abre
        # o que a tarefa exigir. Só existe quando o provider fala function
        # calling; senão `st` é None e vale a pré-injeção de sempre.
        st, material, minj, inj = self._material_da_lente(provider, agent, phase, prim)
        # `inject.lens`: o insumo desta lente, sem as contribuições das
        # outras. Por MEMBRO e não por fase — é a única coisa do prior que
        # depende de quem vai ler.
        meu_prior = (
            _slice_lens(prior, role, self._session_roles)
            if self._lens_slices(phase, role)
            else prior
        )
        base = (
            f'Desafio: "{challenge}".\n\n'
            f"{material}"
            # Sem _cap_context aqui: _compose_prior já entregou o insumo
            # bounded (direto inteiro + anteriores em resumo). Capar de novo
            # cortaria pelo começo e desfaria exatamente a composição.
            f"Registros das fases anteriores:\n{meu_prior or '(nenhum ainda)'}\n\n"
            f"Sua tarefa nesta fase ({phase.name}): {task}"
        )
        user = base + self._output_contract(
            phase, prim, role, units, declare_count=declare_count
        )
        system = _agent_system(
            agent.persona, language, context,
            self._phase_word_cap(prim, units, phase), prim.mode,
            posture=posture,
        )
        # Caminho ESTRUTURADO (json_schema) da fase de matriz: a lente
        # responde JSON conforme schema e o motor rende o markdown — bloco
        # e linha NOTA saem da MESMA célula, e o contrato dispensa o
        # example. Só ativa quando o provider anuncia (mesma régua do
        # supports_tools) e quando a receita é derivável; `None` de
        # build_matrix_ctx nunca é erro, é o fail-soft para o texto.
        sctx = self._ctx_estruturado(provider, phase, role, units, task, prim)
        text, ok, estruturado, user, _t0 = self._chama_a_lente(
            provider, sctx, system, user, base, st, inj, agent, phase,
            prim, units,
        )
        self._registra_a_lente(
            (system, user), (st, inj, minj),
            text=text, ok=ok, estruturado=estruturado, t0=_t0,
            agent=agent, role=role, fase=(phase, prim, units), provider=provider,
        )
        return PhaseContribution(
            agent_slug=agent.slug, agent_name=agent.name, role=role, text=text, ok=ok
        )

    def _usage_id(self, operation: str, correlation_id: str = "") -> UsageIdentity:
        """Identidade do ledger para UMA chamada desta execução.

        `correlation_id` default é a sessão: é o que liga todo evento de custo à
        sessão que o gerou, e o api-app agrupa por ele. Só `answer` passa outro valor,
        porque roda FORA de uma sessão.

        Existe como método, e não como campo montado no `__init__`, porque a `operation`
        muda por bloco — e `UsageIdentity` é `frozen`, então derivar é a única forma.
        """
        return UsageIdentity(
            tenant_id=self._tenant_id,
            correlation_id=correlation_id or self._session_id,
            operation=operation,
            user_id=self._user_id,
        )

    def _spawn(
        self, selected: list[Member], phase: RecipePhase, challenge: str, prior: str,
        language: str, context: str = "", posture: list[str] | None = None,
    ) -> list[PhaseContribution]:
        prim = loader.load_primitive(phase.primitive) if phase.primitive else Primitive(slug="")
        # Só divergência recebe a quantidade como instrução (ver _output_contract).
        declare_count = prim.mode == "divergence"


        def one_medido(member: Member) -> PhaseContribution:
            """`one` embrulhado na coleta de `usage`.

            O embrulho fica AQUI e não em volta do `ex.map`: o acumulador é
            thread-local justamente para que lentes concorrentes não somem uma na
            outra, e `one_medido` é o que roda dentro da worker thread.

            É também o único ponto de onde a 2ª rodada do laço de ferramenta é
            visível. Ela reenvia `system+user` inteiros (a API é sem estado) e
            nunca apareceu em log nenhum — medido, deixava o bloco de spawn
            subestimado em ~3×. `rodadas` no evento é a contagem real.

            ⚠ O `usage_id` do ledger REMOTO depende do mesmo posicionamento, e por um
            motivo mais forte: `threading.local()` não atravessa `ThreadPoolExecutor`.
            Um `medindo(usage_id=…)` aberto em volta do `ex.map` abaixo compila, roda,
            não emite erro e publica ZERO evento.
            """
            self._raise_if_cancelled()
            agent, role = member
            with medindo(
                usage_id=self._usage_id(OP_SPAWN),
                session=self._session_id, bloco="spawn",
                phase=phase.id, agent=agent.slug, role=role,
            ):
                return self._uma_lente(
                    member, phase, prim, challenge, prior, language,
                    context, posture, declare_count,
                )

        with ThreadPoolExecutor(max_workers=self.max_workers) as ex:
            return list(ex.map(one_medido, selected))

    def _uma_fala(self, squad: Squad, phase: RecipePhase, agent, role: str, rnd: str,
                  challenge: str, prior: str, transcript: str) -> str:
        """A vez de UM membro numa rodada: monta o prompt, chama, mede e registra.

        Fail-soft: uma lente que cai vira texto de indisponibilidade e o debate
        segue — erro terminal do provider é a exceção, e sobe.
        """
        task = phase.tasks.get(role) or _GENERIC_TASK.get("round-robin", _DEFAULT_TASK)
        visto = _cap(transcript, config.ORCH_CONTEXT_MAX_CHARS) or "(início do debate)"
        user = (
            f'Desafio: "{challenge}".\n\n'
            f"Contexto das fases anteriores:\n{prior or '(nenhum)'}\n\n"
            f"Debate até agora nesta fase:\n{visto}\n\n"
            f"Rodada «{rnd}» — sua vez. {task} Responda à luz do que já foi dito, "
            "seja específico e mantenha sua posição (não mude de lado sem argumento novo)."
        )
        provider = self._provider_for(phase.id)
        _t0 = time.perf_counter()
        try:
            # ⚠ PONTO CEGO ATÉ AQUI. Toda rodada de debate round-robin do motor v2
            # escapava das DUAS medições — nem o timing local nem o ledger a viam. Numa
            # receita com debate, isso é a maior parte das chamadas da fase.
            with medindo(
                usage_id=self._usage_id(OP_ROUND_ROBIN),
                session=self._session_id, bloco="round_robin",
                phase=phase.id, agent=agent.slug, role=role, round=rnd,
            ):
                text = provider.complete(
                    _agent_system(agent.persona, squad.language, squad.context,
                                  posture=squad.posture), user,
                    max_tokens=_spawn_max_tokens(),
                    on_delta=self._token_delta(),
                )
        except Exception as exc:  # fail-soft
            raise_if_terminal(exc, onde=f"round-robin, lente {agent.slug}")
            logger.warning("round-robin spawn falhou (%s): %s", agent.slug, exc)
            text = f"_(contribuição indisponível: {exc})_"
        dur_s = round(time.perf_counter() - _t0, 2)
        timing.record(
            kind="round_robin", session=self._session_id, phase=phase.id,
            agent=agent.slug, role=role, round=rnd, dur_s=dur_s,
            chars_in=len(user), chars_out=len(text),
        )
        # O debate não recebe dossiê hoje (fora de escopo mudar isso aqui).
        # `dossier_injected=None` marca a ausência DE PROPÓSITO, para a régua de
        # fonte da task seguinte não punir tag nascida neste evento como se
        # fosse falta de grounding.
        audit.record(
            self._session_id, "round_robin", phase=phase.id,
            phase_name=phase.name, agent=agent.slug, agent_name=agent.name,
            role=role, round=rnd, user=user, output=text, dur_s=dur_s,
            model=getattr(provider, "model", type(provider).__name__),
            dossier_injected=None,
        )
        return text

    def _run_round_robin(
        self, squad: Squad, members: list[Member], phase: RecipePhase, challenge: str, prior: str
    ) -> PhaseArtifact | None:
        """Debate SEQUENCIAL: por rodada, cada membro responde vendo o acumulado."""
        selected = self._resolve_members(phase, members)
        if not selected:
            return None
        rounds = phase.rounds or ["rodada única"]
        transcript = ""
        contributors: list[str] = []
        turn_contribs: list[PhaseContribution] = []
        for rnd in rounds:
            for agent, role in selected:
                text = self._uma_fala(
                    squad, phase, agent, role, rnd, challenge, prior, transcript
                )
                transcript += f"\n\n### [{rnd}] {agent.name} ({role})\n{text}"
                turn_contribs.append(PhaseContribution(
                    agent_slug=agent.slug, agent_name=agent.name,
                    role=f"{role} · {rnd}", text=text,
                ))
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
            contributions=turn_contribs,
            artifact=phase.artifact or "",
        )

    def _orch_task(self, phase: RecipePhase) -> str | None:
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

    def _briefing(self) -> str:
        """O enquadramento da sessão, para a consolidação saber a que as lentes
        reagem. Só ele entra (bounded): as demais fases já chegam representadas
        nas próprias contribuições.

        Vem do PRIMEIRO artefato da sessão, guardado em `run()`. A versão antiga
        reparseava o prior procurando a primeira seção '## ' — e o prior é
        montado como '## {nome da fase}\\n{texto}', com o texto do artefato
        trazendo os próprios '## ' dentro. O split casava no primeiro heading
        INTERNO, então "a primeira seção" era o título da fase e mais nada:
        medido na sessão 23f3e8d41b47, o bloco "Briefing da sessão" de toda
        consolidação continha 24 chars, o texto '## Setup & Enquadramento'. O
        enquadramento nunca chegou às consolidações.
        """
        return _cap(self._briefing_text, config.ORCH_SECTION_MAX_CHARS)

    @staticmethod
    def _join_contribs(contribs: list[PhaseContribution]) -> str:
        """As contribuições da fase como insumo da consolidação.

        O cap por contribuição é uma FATIA da janela, não um número fixo. Com
        `ORCH_SECTION_MAX_CHARS` cru, a fase 4 do comitê (4 lentes cobrindo 8
        conceitos) perdia a lente mais longa: 15.446 chars cortados em 14.000
        enquanto o total, 51.810, cabia folgado nos 70.000 da janela — material
        jogado fora sem necessidade nenhuma (revisão do designer, 2026-08-06,
        itens 6 a 9). O piso continua sendo o teto de seção: fase com muitas
        lentes curtas não aperta mais do que apertava.

        O corte total permanece como rede: se nem a fatia couber, é melhor
        entregar todas as lentes truncadas por igual do que as primeiras
        inteiras e as últimas ausentes.
        """
        if not contribs:
            return ""
        fatia = max(
            config.ORCH_SECTION_MAX_CHARS,
            config.ORCH_CONTEXT_MAX_CHARS // len(contribs),
        )
        joined = "\n\n".join(
            f"### {c.agent_name} ({c.role})\n{_cap(c.text, fatia)}" for c in contribs
        )
        return _cap(joined, config.ORCH_CONTEXT_MAX_CHARS)

    def _phase_level_rule(self, phase: RecipePhase, ordinal: str) -> str:
        """O que o orquestrador pode acrescentar ALÉM do registro, item a item.

        A lista vem de `fields.phase_level` da receita e é EXAUSTIVA. Antes o
        prompt convidava a escrever "uma decisão de nível de fase" sem dizer
        qual, e o modelo inventava a seção com o nome sugerido pelo próprio
        convite: virou '## Validação de Condução: campo problema' na fase 2 e
        '## Decisão de nível de fase' nas fases 2 e 3, esta última eliminando
        ideias três fases antes da priorização (revisão do designer, 2026-08-06,
        itens 1, 11 e 12). Sem declaração, o orquestrador não acrescenta nada.
        """
        campos = phase.phase_level
        if not campos:
            return (
                f"{ordinal}. Nada além disso. Esta fase não tem campo de nível de "
                "fase: não escreva seção de validação, de conferência, de "
                "decisão, de recomendação nem de próximo passo.\n"
            )
        notas = phase.field_notes or {}
        itens = "\n".join(
            f"   - {c}: {notas[c]}" if notas.get(c) else f"   - {c}" for c in campos
        )
        return (
            f"{ordinal}. Só então, os campos de nível de fase que ESTA fase pede, "
            "um por seção, com o título legível derivado do nome do campo "
            "('como_podemos' vira '## Como podemos'):\n"
            f"{itens}\n"
            "   Esta lista é exaustiva: nenhuma outra seção sua entra no "
            "registro. Se a orientação de condução acima fala do que as LENTES "
            "deviam entregar, ela já foi cumprida por elas — não vire isso em "
            "seção de validação, conferência ou checagem de formato.\n"
        )

    @staticmethod
    def _no_verdict_rule(prim: Primitive) -> str:
        """Fora de convergência, consolidar é registrar, não decidir.

        O orquestrador vinha escolhendo por conta própria: no refinamento (fase
        4, modo `inquiry`) abriu com '**Conceito priorizado nesta fase:** G1' e
        detalhou só ele, e o resumo da fase já dizia qual conceito tinha "fit
        fraco" — tudo isso ANTES da matriz da fase 5, que é onde a receita
        decide. "Ele não pode fazer isso. Era para apresentar apenas a
        consolidação dos conceitos sem juízo de valor ou de escolha" (revisão do
        designer, 2026-08-06, itens 10 e 11).
        """
        if prim.mode == "convergence":
            return ""
        return (
            "Esta fase REGISTRA, não decide: não ranqueie, não elimine, não "
            "recomende, não eleja vencedor nem trate um item como já escolhido. "
            "Divergência entre as lentes é resultado, não problema a resolver: "
            "registre-a como divergência. A escolha é de outra fase, com outro "
            "método. "
        )

    def _consolidate(
        self, squad: Squad, phase: RecipePhase, contribs: list[PhaseContribution],
        challenge: str = "", prior: str = "", prim: Primitive | None = None,
    ) -> tuple[str, bool]:
        prim = prim or Primitive(slug="")
        joined = self._join_contribs(contribs)
        # Contexto do que se consolida: sem o desafio e o enquadramento, o
        # orquestrador consolidava lentes que reagem a um problema que ele não
        # via — e a saída degradava para resumo do resumo (revisão do designer,
        # 2026-08-05). O prior INTEIRO não entra: as fases anteriores já estão
        # representadas nas contribuições, e repeti-las é token sem retorno.
        contexto = f'Desafio: "{challenge}".\n\n' if challenge else ""
        briefing = self._briefing()
        if briefing:
            contexto += (
                "Briefing da sessão (o enquadramento a que estas lentes reagem):\n"
                f"{briefing}\n\n"
            )
        # EXCEÇÃO ao parágrafo acima: quando a fase declara `inject.record`, o
        # objeto da tarefa são as unidades da fase anterior (os conceitos do
        # clustering), e as lentes as citam por id sem repetir o texto delas. A
        # consolidação recebia só as avaliações e tinha de adivinhar a que se
        # referiam: "aqui só temos as avaliações sem muito contexto. Falta esse
        # dado para a consolidação" (revisão do designer, 2026-08-06, item 6). É
        # o MESMO bloco que as lentes receberam, não um recorte novo.
        if phase.inject_record and prior.strip():
            contexto += (
                "Unidades da fase anterior (o objeto desta fase; as lentes abaixo "
                "as detalham e as citam por id, nunca as repetem na íntegra):\n"
                # O teto é o do CONTEXTO, não o de uma seção. `prior` já chegou
                # aqui bounded por _compose_prior (bloco direto em
                # PRIOR_DIRECT_MAX_CHARS, anteriores em PRIOR_SUMMARY_MAX_CHARS)
                # — é literalmente a mesma string que as lentes receberam, como
                # o comentário acima promete. Um segundo corte por cima, menor e
                # de outra dimensão, só podia destruir material: com
                # ORCH_SECTION_MAX_CHARS o bloco entrava com 14.000 dos 21.972
                # chars do prior da fase 4, e o corte caía dentro do conceito G2
                # — as quatro lentes detalhavam os conceitos inteiros e quem
                # consolidava o trabalho delas lia os conceitos pela metade.
                # Medido na sessão 3febcaba59e5: três cortes no MESMO offset
                # absoluto (18.751) nas fases 3, 4 e 5, assinatura de teto fixo.
                # Achado da sessão paralela, .tasks/handoff-cap-do-prior-na-
                # consolidacao.md; a constante errada foi reuso meu, não
                # orçamento pensado. ORCH_CONTEXT_MAX_CHARS fica como rede: é a
                # dimensão certa (quanto esta chamada pode carregar de contexto)
                # e não morde na receita de hoje, onde o maior prior dá 58k.
                f"{_cap(prior, config.ORCH_CONTEXT_MAX_CHARS)}\n\n"
            )
        if phase.consolidate == "record":
            return self._consolidate_record(squad, phase, contribs, contexto, joined, prim)
        if phase.consolidate == "transpose":
            transposto = _transpose_units(contribs)
            if transposto is not None:
                return self._consolidate_transpose(
                    squad, phase, contexto, joined, transposto, prim
                )
            # Nenhuma lente entregou '###': não há tabela para virar de lado.
            # Segue na consolidação por modelo em vez de gravar um artefato
            # torto — o desvio de formato é do modelo, e a fase não pode morrer
            # por causa dele.
            logger.warning(
                "fase %s pediu transpose e nenhuma contribuição tem unidade; "
                "consolidando por modelo", phase.id,
            )
        user = (
            f"{contexto}"
            f"Fase: {phase.name}.{self._phase_guidance(phase)} Consolide as contribuições "
            "abaixo num registro único em markdown, PRESERVANDO o que cada lente trouxe de "
            "mais específico e afiado (exemplos, números, táticas, discordâncias). Não "
            "suavize em resumo genérico nem repita platitude. Não invente além do que veio. "
            f"{self._no_verdict_rule(prim)}"
            # O '## Resumo' é o que as fases SEGUINTES vão receber desta aqui
            # (_compose_prior): sem ele, o resumo vira um recorte do início.
            "ABRA o registro com uma seção '## Resumo' de no máximo 120 palavras: o que esta "
            "fase concluiu, em texto corrido, suficiente para quem só ler isso conseguir "
            "trabalhar em cima. Depois dela, o registro completo. "
            # O artefato de fase não é o readout. O manifesto do time declara a
            # estrutura do documento FINAL como postura sempre ativa, e ela entra
            # no system de toda chamada do orquestrador: o resultado foi a fase 4
            # abrindo com '# Brief de Inovação' e um mapa de oportunidades
            # próprio, 34.450 chars que estouraram o teto do insumo direto e
            # truncaram as fases 5 e 6 (medido em 0a94fda9c127).
            "Este é um registro INTERMEDIÁRIO de fase, não o readout final: não "
            "reproduza a estrutura do documento de entrega (brief, mapas, "
            "recomendação executiva), não repita o briefing e não abra seção que "
            "esta fase não produziu. "
            # Sem isto o orquestrador narra falha de processo dentro do artefato
            # ("trecho truncado", "não encerrar a fase"), que vira ruído no
            # documento do cliente e não tem quem aja sobre ele em modo autônomo.
            "NÃO comente o processo nem a qualidade do insumo: nada de 'material truncado', "
            "'pendências para fechar a fase', 'não encerrar', pedido de reenvio ou avaliação "
            "de completude. Registre o que veio; a checagem de qualidade é de outra etapa. "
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

    def _consolidate_transpose(
        self, squad: Squad, phase: RecipePhase, contexto: str, joined: str,
        transposto: tuple[list[tuple[str, str, str]], str],
        prim: Primitive | None = None,
    ) -> tuple[str, bool]:
        """Artefato = corpo reagrupado em código + o pouco que só o orquestrador
        escreve, costurado dentro da unidade a que pertence.

        Na fase 4 do comitê as quatro lentes já entregam os mesmos conceitos, na
        mesma ordem, cada uma sob '### G1…### G6'. Reagrupar por conceito é um
        `groupby` — e era uma chamada de 70.567 chars de entrada para 35.802 de
        saída, toda ela paráfrase do que já existia. O que sobra para o modelo é
        o que ele realmente não tinha: o '## Resumo' que as fases seguintes
        recebem e os `fields.phase_level`, que só existem cruzando as quatro
        lentes — na fase 4 do comitê, o resumo de cada conceito para quem não
        estava na sessão. Campo que UMA lente sabe produzir sozinha não é
        `phase_level`: é campo daquela lente, senão o orquestrador o inventa na
        consolidação (revisão do designer, 2026-08-07).

        Os campos de nível vão DENTRO do bloco do conceito, nunca numa seção
        própria ("ficam descontextualizados do conceito, não dá pra entender
        direito", revisão do designer, 2026-08-06, item 13) — por isso o
        orquestrador os escreve por unidade e o motor costura pela mesma chave
        que casou as lentes. Bloco do cabeçalho que não casa com unidade nenhuma
        (um campo de fase, um id que ele inventou) não é descartado: entra como
        seção própria no fim, onde dá para ver o que aconteceu.
        """
        unidades, fora = transposto
        campos = phase.phase_level
        if campos:
            notas = phase.field_notes or {}
            itens = "\n".join(
                f"   - {c}: {notas[c]}" if notas.get(c) else f"   - {c}" for c in campos
            )
            lista = ", ".join(f"**{c}:**" for c in campos)
            pedido = (
                f"SÓ esta linha ({lista})" if len(campos) == 1
                else f"SÓ estas linhas ({lista}), uma por linha"
            )
            # "Não repita, não resuma e não comente as lentes" nasceu quando os
            # campos de nível eram rótulos curtos (maturidade, sizing) e servia
            # contra o documento parafraseado. Vira contradição no dia em que um
            # campo de nível PEDE a leitura das lentes juntas — é o caso do
            # resumo por conceito da fase 4 do comitê. O que a regra protege é a
            # duplicação do registro, e é isso que ela passa a dizer.
            pede_nivel = (
                f"2. Depois do resumo, uma seção '## <id e nome>' para CADA um "
                f"dos {len(unidades)} blocos abaixo, na mesma ordem e com o id e "
                f"o nome exatamente como aparecem lá. Dentro de cada seção, "
                f"{pedido}:\n{itens}\n"
                "   Nada mais entra nessas seções: o texto das lentes já está "
                "gravado e será reinserido embaixo do que você escrever — não o "
                "copie e não o comente.\n"
            )
        else:
            pede_nivel = ""
        # Os títulos das unidades vão no prompt: sem eles o orquestrador teria de
        # relê-los das contribuições e reescrevê-los, que é justamente onde o
        # conceito era renomeado entre uma fase e outra.
        indice = "\n".join(f"- {t}" for _k, t, _c in unidades)
        user = (
            f"{contexto}"
            f"Fase: {phase.name}.{self._phase_guidance(phase)}\n\n"
            f"Os {len(unidades)} blocos desta fase, na ordem, são:\n{indice}\n\n"
            "As contribuições das lentes já estão reagrupadas por bloco e serão "
            "gravadas NA ÍNTEGRA: não as reescreva, não as repita e não as "
            "resuma.\n\n"
            "Escreva SOMENTE:\n"
            "1. Uma seção '## Resumo' de no máximo 120 palavras, em texto "
            "corrido: o que esta fase concluiu como um todo, com o que há de "
            "específico (nomes, números, discordâncias reais).\n"
            f"{pede_nivel}"
            # A regra do POR SI SÓ vivia só no contrato dos MEMBROS, mas quem
            # mais precisa dela é o cabeçalho: é ELE que as fases seguintes leem
            # sem nunca ter visto as lentes ("essa é a mesma recomendação para a
            # fase anterior de consolidação dos conceitos", revisão do Edu,
            # 2026-08-07).
            "\nTudo o que você escrever tem de se sustentar POR SI SÓ, para quem "
            "não leu as lentes: nomeie o que citar (o dado, o público, o "
            "mecanismo) em vez de apontar para ele ('o problema acima', 'esse "
            "público', 'o dado citado').\n"
            f"\n{self._no_verdict_rule(prim or Primitive(slug=''))}"
            "Nada além disso: sem introdução, sem conclusão, sem comentário "
            "sobre a qualidade ou a completude do insumo, e sem reproduzir a "
            "estrutura do readout final (brief, mapas, recomendação executiva). "
            # A ressalva final existe porque a regra geral CONTRADIZIA a nota de
            # campo: o resumo_do_conceito da fase 4 do comitê pede "Sem as tags"
            # e este parágrafo pedia para preservá-las — duas instruções opostas
            # no mesmo prompt, e o modelo escolhia uma ao acaso. A nota do campo
            # é mais específica: ela vence.
            "Preserve as tags [fonte: …] e [premissa: …] de qualquer dado que "
            "você citar — exceto em campo cuja definição acima diga o contrário: "
            "a regra do campo vence esta."
            f"\n\n{joined}"
        )
        cabecalho, ok = self._orch_call(squad, user)
        return _merge_transpose(cabecalho, unidades, fora), ok

    def _consolidate_record(
        self, squad: Squad, phase: RecipePhase, contribs: list[PhaseContribution],
        contexto: str, joined: str, prim: Primitive | None = None,
    ) -> tuple[str, bool]:
        """Artefato = cabeçalho do orquestrador + contribuições NA ÍNTEGRA.

        A crítica do designer (decisão 8): não adianta o orquestrador gerar como
        artefato o mesmo output que as lentes já entregaram — se é para sair
        igual, é melhor sair gravado direto por elas. Aqui ele sai: o registro é
        compilado sem LLM, verbatim e rastreável, e a única chamada da fase
        produz o que ele NÃO tinha antes — a compressão que as fases seguintes
        vão receber (BLOCO 6 do spawn-protocol) e o que só o orquestrador
        produz (a formulação 'Como podemos', a validação da fase).

        O ganho é duplo: nada se perde no caminho (o clustering chega à fase 4 do
        jeito que o synthesizer escreveu, não parafraseado) e a chamada fica mais
        barata, porque a saída é um cabeçalho e não um documento inteiro.
        """
        user = (
            f"{contexto}"
            f"Fase: {phase.name}.{self._phase_guidance(phase)}\n\n"
            "As contribuições das lentes desta fase estão abaixo. Elas serão "
            "gravadas NA ÍNTEGRA logo depois do que você escrever: não as "
            "reescreva, não as repita e não as resuma uma a uma.\n\n"
            "Escreva SOMENTE o cabeçalho do registro:\n"
            "1. Uma seção '## Resumo' de no máximo 120 palavras, em texto "
            "corrido: o que esta fase concluiu como um todo, com o que há de "
            "específico (nomes, números, discordâncias reais).\n"
            # O resumo único achatava as lentes numa tese só. O cabeçalho é o
            # que as fases seguintes recebem quando não pedem o registro
            # (`inject.record`), e nele a diversidade de lentes tem de
            # sobreviver — foi o próprio designer quem pediu: "adicionar também
            # um resumo de cada lente em um parágrafo só para não perder muito"
            # (2026-08-05).
            "2. Uma seção '## Por lente' com UM parágrafo curto por "
            "contribuição abaixo, na mesma ordem e com o mesmo nome do "
            "cabeçalho dela ('**Nome (papel):** …'): o que só aquela lente "
            "trouxe, com o dado concreto que a sustenta. Nunca funda duas "
            "lentes num parágrafo, nem omita uma.\n"
            # A condução da fase às vezes fala SOBRE as lentes ("exigir de cada
            # ideia o campo problema"). Isso não é produto do orquestrador: virou
            # uma seção "Validação de Condução" que não informava ninguém
            # (revisão do designer: "achei desnecessário isso"). Agora o que ele
            # pode acrescentar é a lista fechada de `fields.phase_level`.
            f"{self._phase_level_rule(phase, '3')}"
            f"\n{self._no_verdict_rule(prim or Primitive(slug=''))}"
            "Nada além disso: sem introdução, sem conclusão, sem comentário "
            "sobre a qualidade ou a completude do insumo, e sem reproduzir a "
            "estrutura do readout final (brief, mapas, recomendação executiva) — "
            "este é um cabeçalho de fase. Preserve as tags "
            "[fonte: …] e [premissa: …] de qualquer dado que você citar."
            f"\n\n{joined}"
        )
        cabecalho, ok = self._orch_call(squad, user)
        registro = _compile_record(contribs)
        return f"{cabecalho.strip()}\n\n{_RECORD_HEADING}\n\n{registro}", ok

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
            artifact=phase.artifact or "",
        )

    def _provider_for(self, phase_id: str) -> LLMProvider:
        """Provider da fase: o override de modelo se houver, senão o default.
        Spec inválido/indisponível cai no default (fail-soft, não derruba a sessão)."""
        spec = self._phase_models.get(str(phase_id))
        if not spec:
            return self._with_phase_effort(self.provider, phase_id)
        if spec not in self._provider_cache:
            try:
                self._provider_cache[spec] = build_provider(spec)
            except Exception as exc:
                logger.warning("[LLM] modelo da fase '%s' (%s) indisponível: %s; usando default", phase_id, spec, exc)
                # timing incondicional; auditoria como superfície adicional (o
                # flag `CREW_AUDIT_LOG` nasce desligado — ver o guard do synthesizer).
                timing.record(
                    kind="degradacao", session=self._session_id,
                    qual="modelo_da_fase_indisponivel", fase=phase_id, modelo=spec,
                )
                if audit.enabled():
                    audit.record(
                        self._session_id, "degradacao", qual="modelo_da_fase_indisponivel",
                        fase=phase_id, modelo=spec, erro=str(exc)[:200],
                    )
                self._provider_cache[spec] = self.provider
        return self._with_phase_effort(self._provider_cache[spec], phase_id)

    def _with_phase_effort(self, provider: LLMProvider, phase_id: str) -> LLMProvider:
        """O mesmo provider com o esforço de raciocínio DESTA fase, se declarado.

        As fases não pedem o mesmo raciocínio: divergir (cinco ideias por lente)
        não é agrupar vinte ideias em conceitos nem pontuar uma matriz. O campo
        só chegava ao Ollama, então o perfil cloud rodava tudo no default da API.

        Provider que não fala esforço (Anthropic, stub, fake de teste) volta
        intacto — `with_effort` é a única porta, e quem não a tem segue como
        estava.
        """
        esforco = config.PHASE_EFFORT.get(str(phase_id))
        troca = getattr(provider, "with_effort", None)
        return troca(esforco) if esforco and callable(troca) else provider

    def _token_delta(self) -> Callable[[str, str], None] | None:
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
        _t0 = time.perf_counter()
        try:
            with medindo(
                usage_id=self._usage_id(OP_ORCHESTRATION),
                session=self._session_id, bloco="orch", phase=self._cur_phase_id,
            ):
                text = provider.complete(system, user, on_delta=self._token_delta())
            ok = True
        except Exception as exc:
            raise_if_terminal(exc, onde=f"orquestrador, fase {self._cur_phase_id}")
            logger.warning("orquestrador falhou: %s", exc)
            text, ok = f"_(consolidação indisponível: {exc})_", False
        dur_s = round(time.perf_counter() - _t0, 2)
        timing.record(
            kind="orch", session=self._session_id, phase=self._cur_phase_id,
            dur_s=dur_s,
            chars_in=len(user), chars_out=len(text), ok=ok,
        )
        # Funil único: frame-challenge, síntese, consolidação sem agentes,
        # consolidação de debate e _consolidate passam TODOS por aqui — um
        # audit.record cobre os cinco call sites.
        audit.record(
            self._session_id, "orch", phase=self._cur_phase_id,
            system=system, user=user, output=text, ok=ok,
            dur_s=dur_s,
            model=getattr(provider, "model", type(provider).__name__),
        )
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
            # ⚠ SEGUNDO PONTO CEGO. `answer` roda FORA de uma sessão (instância só de
            # chat), então `self._session_id` está vazio e não serve de correlation —
            # daí o uuid próprio. Não há rota v2 para este método hoje; o bloco entra
            # agora para que a rota, quando aparecer, não nasça sem medição.
            with medindo(
                usage_id=self._usage_id(OP_CHAT, correlation_id=uuid.uuid4().hex),
                session=self._session_id, bloco="chat",
            ):
                return self.provider.complete(_CHAT_SYSTEM, user)
        except Exception as exc:
            raise_if_terminal(exc, onde="chat do hub")
            logger.warning("chat falhou: %s", exc)
            return f"_(resposta indisponível: {exc})_"


def _distinct(names: list[str]) -> list[str]:
    seen: list[str] = []
    for n in names:
        if n not in seen:
            seen.append(n)
    return seen
