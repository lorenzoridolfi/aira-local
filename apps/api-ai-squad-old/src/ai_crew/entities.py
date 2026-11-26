"""As entidades que faltam ao `src/corpus/` para o modelo `ai_crew`.

Só duas, e as duas por causa da decisão **D2 — o squad absorve a receita**: no `ai_crew`
não existe entidade `recipe`, então `backbone`, `readout_template`, `roles[]` e
`phases[]` passam a viver dentro do squad. Todo o resto (agente, método, dossiê, slice,
artefato visual) é reusado de `corpus.entities` sem alteração.

`SquadDoc` herda de `ManifestDoc` — inclusive o `extra="forbid"`, que é o que faz um
campo novo no YAML quebrar o parse em vez de sumir em silêncio.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal, Optional

from corpus.entities import (
    DossierDoc,
    DossierSliceDoc,
    ManifestDoc,
    ManifestMemberDoc,
    RecipePhaseDoc,
    RecipeRoleDoc,
)
from corpus.graph import CorpusGraph
from pydantic import Field

# De onde o squad veio. É PROCEDÊNCIA, não estado de publicação: o `status`
# `draft`/`published` vive na tabela de versão (decisão D5). `recipe-template` é o squad
# sintético criado para uma receita que nenhum manifesto aponta — 5 das 9 hoje.
#
# `panel` (23/09/2026) é o squad escrito pelo Estúdio: não veio de gaveta nenhuma do
# `crew_data/` e não tem `source_path`. Continua sendo procedência — ele nasce
# `status='draft'` como qualquer outro.
SquadOrigin = Literal["squads", "squads-inprogress", "recipe-template", "panel"]


class SquadDoc(ManifestDoc):
    """Manifesto + receita absorvida.

    `recipe_origin` guarda o slug da receita de onde o payload veio. NÃO é chave
    estrangeira: depois da absorção a receita não existe como entidade, e o campo serve
    só para o validador achar duas cópias que divergiram — `crisis-committee` alimenta 4
    squads, e a divergência entre eles é o único sinal que sobra.
    """

    origin: SquadOrigin
    # Vindos da receita. `backbone` e `readout_template` mantêm o nome que têm lá.
    backbone: str = ""
    readout_template: Optional[str] = None
    recipe_origin: Optional[str] = None
    roles: list[RecipeRoleDoc] = Field(default_factory=list)
    phases: list[RecipePhaseDoc] = Field(default_factory=list)

    # ── Estado de AUTORIA (23/09/2026) ───────────────────────────────────────
    # A cadeia de objetivo do PRD §4.1 e o contexto estratégico. Só o painel os escreve:
    # nenhum YAML de `crew_data/` os traz, e o parser do manifesto não os produz — por
    # isso são opcionais e o ingestor os deixa `None`.
    #
    # `objective_decision` é a resposta da PRIMEIRA pergunta do fluxo de criação ("qual
    # decisão esta squad ajuda a tomar?"). Antes desta data ela não tinha destino: virava
    # o elo `decision` do rascunho em memória do Estúdio e morria no F5.
    objective_goal: Optional[str] = None
    objective_decision: Optional[str] = None
    objective_truth: Optional[str] = None
    context_strategic: Optional[str] = None

    # ── Os dois campos que o painel não tem como preencher ───────────────────
    # `ManifestDoc` os declara OBRIGATÓRIOS porque lá todo manifesto vem de um arquivo:
    # `source_path` é o caminho dele e `content_hash` é o SHA-256 do seu conteúdo
    # (`corpus.parser.content_hash`). Squad escrito pelo Estúdio não tem arquivo nenhum.
    #
    # `source_path` fica `None` — a coluna aceita desde a migration `c9f2a7d31b04`.
    # `content_hash` vazio é o SINAL para o escritor calculá-lo do payload canônico
    # (`writer.hash_do_payload`), que é o que faz "salvar de novo sem editar" cair em
    # `inalterado` em vez de criar versão.
    #
    # O ingestor continua preenchendo os dois, sempre: nada muda para ele.
    source_path: Optional[str] = None
    content_hash: str = ""


class DossierAutorado(DossierDoc):
    """Dossiê escrito no Estúdio — a mesma entidade, sem o arquivo debaixo dela.

    `DossierDoc` exige `source_path` e `content_hash` porque lá todo dossiê vem de
    `crew_data/library/knowledge/dossiers/<slug>/INDEX.md`: um é o caminho desse arquivo,
    o outro o SHA-256 do conteúdo dele (`corpus.parser.content_hash`). Dossiê criado pela
    tela não tem arquivo nenhum.

    A saída é a MESMA que `SquadDoc` já usa, e de propósito — ver o bloco "Os dois campos
    que o painel não tem como preencher", logo abaixo:

    - `source_path` fica `None`; a coluna aceita desde a migration `f2b8c5a91d47`.
    - `content_hash` vazio é o SINAL para o escritor calculá-lo do payload canônico
      (`writer.hash_do_payload`), que é o que faz "salvar de novo sem editar" cair em
      `inalterado` em vez de criar versão.

    O ingestor não passa por aqui: ele continua produzindo `DossierDoc` pelo parser, com
    os dois campos preenchidos. Nada muda para ele.
    """

    source_path: Optional[str] = None
    content_hash: str = ""


class DossierSliceAutorada(DossierSliceDoc):
    """Fatia escrita no Estúdio. Mesmo raciocínio de `DossierAutorado`, com um a mais.

    `ordinal` também ganha padrão, e não por conveniência: ele **não vem do corpo da
    requisição** (design §2). Quem o atribui é `writer.gravar_slice` — `MAX(ordinal)+1` na
    criação, o valor corrente no update. A tela não tem gesto de reordenar documento, e
    aceitar o campo abriria um estado que nenhuma interface consegue produzir nem
    corrigir. O padrão aqui é só o lugar onde ele espera ser sobrescrito.

    `DossierSliceDoc` não tem `source_path` — a slice sempre foi identificada por
    `(dossier, filename)` —, então só `content_hash` e `ordinal` precisam de padrão.
    """

    ordinal: int = 0
    content_hash: str = ""


@dataclass
class AiCrewBundle:
    """O corpus inteiro já absorvido, pronto para o plano de versão.

    Dataclass (e não modelo pydantic) porque `CorpusGraph` também é uma, e envolvê-la
    num `BaseModel` exigiria `arbitrary_types_allowed` sem nenhum ganho de validação.
    """

    graph: CorpusGraph
    squads: list[SquadDoc]
    members: list[ManifestMemberDoc] = field(default_factory=list)
    # slug do manifesto → gaveta de onde veio. Preenchido pelo loader; consumido pela
    # absorção, que precisa dele para carimbar `SquadDoc.origin`.
    origem_por_slug: dict[str, SquadOrigin] = field(default_factory=dict)

    def counts(self) -> dict[str, int]:
        totais = self.graph.counts()
        totais["squads"] = len(self.squads)
        totais["squad_roles"] = sum(len(s.roles) for s in self.squads)
        totais["squad_phases"] = sum(len(s.phases) for s in self.squads)
        return totais
