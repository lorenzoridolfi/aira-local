"""
Ferramentas de spawn — o agente ESCOLHE e ABRE o que vai ler.

Até aqui o motor pré-injetava: o card declara slices de dossiê e métodos, o
runner resolvia TUDO e mandava pronto no prompt. Funciona, é reprodutível e é
barato — mas quem decide o que a lente precisa ler é o motor. A autonomia que o
skill descreve (no Claude Code o agente TEM ferramenta de leitura e escolhe a
partir da lista) não existia aqui por um motivo de arquitetura, não de stack: o
spawn era uma chamada única e sem estado.

Este módulo é o laço de ferramenta que faltava. O prompt leva o CATÁLOGO — slug
mais a coluna "Para que serve" que o card já escreve à mão — e o agente abre o
que a tarefa exigir via `abrir_dossie` / `abrir_metodo`. Nenhum embedding,
nenhum índice a manter sincronizado: a descrição de quando usar cada slice já
existe, escrita por quem conhece o material.

Contratos que continuam valendo:

  · os tetos (`DOSSIER_*`/`METHOD_*`) viram ORÇAMENTO de abertura, não filtro —
    o agente escolhe dentro deles, e o que estourar volta como recusa explícita,
    nunca como corte silencioso;
  · a política `inject:` da fase continua mandando, com outra semântica: `false`
    não oferece a ferramenta, e `N` passa a ser "no máximo N aberturas" em vez
    de "as N primeiras da ordem do card" — o recorte deixa de ser um prefixo
    cego e vira uma escolha informada dentro do mesmo custo;
  · a régua de fonte fica justa porque o inventário do que foi aberto sai daqui
    (`dossier.injected`) e é ele, não o que o card declara, que alimenta o
    grounding.

O que se paga por isso (decisão de produto, 2026-08-05): mais chamadas por
spawn e menos reprodutibilidade — duas sessões com o mesmo card podem abrir
material diferente. A auditoria compensa registrando o que cada spawn abriu.
"""

from __future__ import annotations

import json
import logging
import os
from dataclasses import dataclass, field

from v2 import config
from v2.engine import dossier as dossier_mod
from v2.engine import methods as methods_mod
from v2.engine.dossier import DossierInjection, SliceRef
from v2.engine.methods import MethodInjection, MethodRef

logger = logging.getLogger(__name__)

DOSSIER_TOOL = "abrir_dossie"
METHOD_TOOL = "abrir_metodo"


def _tool(name: str, description: str, arg: str, arg_desc: str, valores: list[str]) -> dict:
    """Uma function-tool no formato da API OpenAI (que o Ollama e o Groq também
    falam). O `enum` é deliberado: sem ele o modelo inventa nome de arquivo, e
    uma abertura que falha é uma rodada de chamada jogada fora."""
    return {
        "type": "function",
        "function": {
            "name": name,
            "description": description,
            "parameters": {
                "type": "object",
                "properties": {
                    arg: {"type": "string", "enum": valores, "description": arg_desc},
                },
                "required": [arg],
                "additionalProperties": False,
            },
        },
    }


@dataclass
class SpawnTools:
    """As ferramentas de UM spawn, mais o inventário do que ele abriu.

    Instância por spawn (nunca compartilhada entre threads): o orçamento
    consumido e a lista de aberturas são estado desta chamada.
    """

    tools: list[dict] = field(default_factory=list)
    catalogo: str = ""
    # Inventário no MESMO formato da pré-injeção, para auditoria, régua de fonte
    # e telemetria seguirem funcionando sem saber por qual caminho o material
    # chegou. `injected` cresce a cada abertura bem-sucedida.
    dossier: DossierInjection = field(
        default_factory=lambda: DossierInjection(mode="tools")
    )
    methods: MethodInjection = field(default_factory=MethodInjection)

    _slices: dict[str, SliceRef] = field(default_factory=dict, repr=False)
    _metodos: dict[str, MethodRef] = field(default_factory=dict, repr=False)
    _dossier_budget: int = 0
    _method_budget: int = 0
    _dossier_left: int = 0
    _method_left: int = 0

    @property
    def ativo(self) -> bool:
        return bool(self.tools)

    def dispatch(self, name: str, arguments: str) -> str:
        """Executa uma tool call. NUNCA levanta: um erro aqui viraria fase
        perdida, e o modelo lida melhor com uma recusa em texto do que com uma
        exceção que estoura o laço."""
        try:
            args = json.loads(arguments or "{}")
        except (TypeError, ValueError):
            args = {}
        if not isinstance(args, dict):
            args = {}
        if name == DOSSIER_TOOL:
            return self._abrir_dossie(str(args.get("arquivo") or "").strip())
        if name == METHOD_TOOL:
            return self._abrir_metodo(str(args.get("metodo") or "").strip())
        return f"Ferramenta desconhecida: {name}."

    # ── aberturas ─────────────────────────────────────────────────────────────

    def _abrir_dossie(self, chave: str) -> str:
        s = self._slices.get(chave) or self._slices.get(os.path.basename(chave))
        if s is None:
            return (
                f"'{chave}' não está no seu catálogo. Abra apenas o que foi listado."
            )
        if any(j.ref == s.ref for j in self.dossier.injected):
            return f"'{s.ref}' já foi aberto nesta tarefa — o conteúdo está acima."
        if self._dossier_left <= 0:
            self.dossier.dropped_by_cap.append(s)
            return (
                "Você atingiu o número de aberturas de dossiê desta fase. Trabalhe "
                "com o que já abriu e declare premissa explícita para o resto."
            )
        bloco = dossier_mod.read_slice(s)
        if not bloco:
            self.dossier.missing.append(s)
            return f"'{s.ref}' está declarado no seu card mas não existe no acervo."
        if len(bloco) > self._dossier_budget:
            self.dossier.dropped_by_cap.append(s)
            return (
                f"'{s.ref}' não cabe no que resta do seu orçamento de leitura. "
                "Escolha uma slice menor ou siga com o que já abriu."
            )
        self._dossier_budget -= len(bloco)
        self._dossier_left -= 1
        self.dossier.injected.append(s)
        self.dossier.chars += len(bloco)
        return bloco

    def _abrir_metodo(self, slug: str) -> str:
        m = self._metodos.get(slug)
        if m is None:
            return f"'{slug}' não está no seu repertório para esta fase."
        if any(j.slug == m.slug for j in self.methods.injected):
            return f"'{m.slug}' já foi aberto nesta tarefa — o conteúdo está acima."
        if self._method_left <= 0:
            self.methods.dropped_by_cap.append(m)
            return "Você atingiu o número de aberturas de método desta fase."
        bloco = methods_mod.read_card(m.slug)
        if not bloco:
            self.methods.missing.append(m)
            return f"'{m.slug}' está declarado no seu card mas não existe no acervo."
        if len(bloco) > self._method_budget:
            self.methods.dropped_by_cap.append(m)
            return f"'{m.slug}' não cabe no que resta do seu orçamento de leitura."
        self._method_budget -= len(bloco)
        self._method_left -= 1
        self.methods.injected.append(m)
        self.methods.chars += len(bloco)
        return bloco


def _linhas(itens: list[tuple[str, str]]) -> str:
    """Uma linha por item, agrupando os que COMPARTILHAM a descrição.

    No card, uma linha de tabela costuma cobrir vários arquivos — as 6 slices de
    tendências STEEPL do especialista setorial dividem a mesma célula "Para que
    serve". Renderizar item a item repetia aquele parágrafo 6 vezes no prompt,
    ~1.000 chars de nada. Agrupar devolve ao catálogo a forma que o card já tem.
    """
    grupos: list[tuple[str, list[str]]] = []
    for chave, desc in itens:
        if grupos and grupos[-1][0] == desc:
            grupos[-1][1].append(chave)
        else:
            grupos.append((desc, [chave]))
    return "\n".join(
        "- " + ", ".join(f"`{k}`" for k in chaves) + (f" — {desc}" if desc else "")
        for desc, chaves in grupos
    )


def _chaves_das_slices(slices: list[SliceRef]) -> dict[str, SliceRef]:
    """Índice de resolução do `dispatch`: a ref completa e, quando não há
    ambiguidade, o nome puro do arquivo.

    O nome puro entra porque o modelo tende a escrever o arquivo sem a pasta.
    Fica de fora quando dois dossiês trazem o mesmo nome — aí adivinhar qual é
    seria pior que recusar.
    """
    por_ref: dict[str, SliceRef] = {s.ref: s for s in slices}
    por_arquivo: dict[str, list[SliceRef]] = {}
    for s in slices:
        por_arquivo.setdefault(s.arquivo, []).append(s)
    for arq, refs in por_arquivo.items():
        if len(refs) == 1:
            por_ref.setdefault(arq, refs[0])
    return por_ref


def _arma_dossie(st: SpawnTools, slices: list[SliceRef], limite: int | None) -> str:
    """Registra a ferramenta de dossiê e devolve o bloco de catálogo dela."""
    st._slices = _chaves_das_slices(slices)
    st.dossier = DossierInjection(mode="tools", declared=list(slices))
    st._dossier_budget = config.DOSSIER_AGENT_MAX_CHARS
    st._dossier_left = len(slices) if limite is None else limite
    st.tools.append(
        _tool(
            DOSSIER_TOOL,
            "Abre uma slice do seu dossiê e devolve o conteúdo integral. "
            "Chame ANTES de afirmar qualquer coisa factual sobre o setor: só "
            "o que você abrir pode ser citado em [fonte: …].",
            "arquivo",
            "Referência da slice, no formato 'dossie/arquivo.md' do catálogo.",
            # As refs COMPLETAS, únicas. `st._slices` guarda duas chaves por
            # slice (ref e nome puro) de propósito, para o `dispatch` aceitar
            # as duas formas — mas passar o dicionário inteiro ao enum fazia
            # cada dossiê aparecer DUAS vezes no catálogo que o agente lê:
            # medido, enum de 22 entradas para 11 slices reais.
            sorted({s.ref for s in slices}),
        )
    )
    return (
        f"Seu dossiê (até {st._dossier_left} aberturas nesta fase). Abra pela "
        "ferramenta `abrir_dossie` o que a tarefa exigir, e só isso:\n"
        + _linhas([(s.ref, s.purpose) for s in slices])
    )


def _arma_metodos(st: SpawnTools, metodos: list[MethodRef], limite: int | None,
                  mode: str) -> str:
    """Registra a ferramenta de método e devolve o bloco de catálogo dela."""
    st._metodos = {m.slug: m for m in metodos}
    st.methods = MethodInjection(declared=list(metodos), eligible=list(metodos))
    st._method_budget = config.METHOD_AGENT_MAX_CHARS
    st._method_left = len(metodos) if limite is None else limite
    st.tools.append(
        _tool(
            METHOD_TOOL,
            "Abre o card de um método do seu repertório e devolve o passo a "
            "passo. Chame quando quiser EXECUTAR o método, não para citá-lo.",
            "metodo",
            "Slug do método, exatamente como aparece no catálogo.",
            sorted(st._metodos),
        )
    )
    escopo = f" para o modo desta fase ({mode})" if mode else ""
    return (
        f"Seu repertório de métodos{escopo} (até {st._method_left} aberturas). "
        "Abra pela ferramenta `abrir_metodo` o que melhor servir à tarefa e "
        "EXECUTE-O de fato, não o descreva:\n"
        + _linhas([(m.slug, m.purpose) for m in metodos])
        # BLOCO 9 do spawn-protocol. Vale AINDA MAIS aqui do que na pré-injeção:
        # abrir um card é fácil de ver no log e não prova nada sobre aplicar a
        # técnica. Sem esta linha o log responde "quais métodos o agente pegou"
        # quando a pergunta é "qual ele usou".
        + f"\n{methods_mod._DECLARACAO}"
    )


def _slices_declaradas(persona: str, bind: str | None, limite: int | None) -> list[SliceRef]:
    if limite == 0:
        return []
    slices = dossier_mod.parse_declared(persona)
    return [s for s in slices if s.dossier == bind] if bind else slices


def _metodos_declarados(persona: str, limite: int | None, mode: str) -> list[MethodRef]:
    if limite == 0 or config.METHODS_MODE == "off":
        return []
    return [m for m in methods_mod.parse_declared(persona) if m.eligible(mode)]


def build(
    persona: str,
    *,
    bind: str | None = None,
    mode: str = "",
    dossier_limit: int | None = None,
    methods_limit: int | None = None,
) -> SpawnTools:
    """Monta as ferramentas de um spawn a partir do que o CARD declara.

    `dossier_limit`/`methods_limit` vêm da política `inject:` da fase: 0 não
    oferece a ferramenta; None deixa o teto de aberturas igual ao tamanho do
    catálogo (o orçamento em chars continua sendo o freio real).
    """
    st = SpawnTools()
    slices = _slices_declaradas(persona, bind, dossier_limit)
    metodos = _metodos_declarados(persona, methods_limit, mode)
    if not slices and not metodos:
        return st

    partes: list[str] = []
    if slices:
        partes.append(_arma_dossie(st, slices, dossier_limit))
    if metodos:
        partes.append(_arma_metodos(st, metodos, methods_limit, mode))

    st.catalogo = (
        "Material disponível para esta tarefa. Nada dele está neste prompt: você "
        "abre o que precisar, uma chamada por item, antes de responder. O que "
        "você NÃO abrir não pode ser citado como fonte — nesse caso declare "
        "premissa explícita.\n\n" + "\n\n".join(partes) + "\n"
    )
    return st
