"""O assistente de composição do Squad Studio, na parte que cabe a esta casa: QUEM SENTA
em cada papel de um squad já gravado.

Porte do `studio_compose.py` do mock (`aira-squad-mock/docs/handoff-backend/
10-proposta-do-estudio/`), restrito ao elenco. Decisões em
`.specs/features/studio-suggest-experts-compose/context.md`:

- **D-1** — só o elenco. Fases, entregável, módulos, templates e `baseado_em` do mock
  ficam de fora: processo continua saindo do cliente (decisão de 23/09), e o corpus desta
  casa nem tem `gera`/módulos para alimentá-los.
- **D-1** — os dados vêm do BANCO (`ai_crew`), não do disco: quem lê é a rota; aqui só
  entram valores prontos.
- **D-3** — papel sem agente que sirva volta como LACUNA, com a lente que falta.

Três partes, na ordem em que a rota as usa:

1. `SYSTEM` + `prompt_do_usuario` — o pedido. Regras do mock: a decisão manda, o contexto
   escolhe o domínio, só slugs do acervo, lacuna declarada em vez de assento plausível.
2. `EscolhasModel` — o JSON que o modelo devolve, tolerante na forma.
3. `validar` — o JSON conferido contra papéis e acervo. Slug que não existe não senta:
   vira lacuna, como no mock ("agente desconhecido vira lacuna").

⚠ Nada daqui carrega `persona` ou `model` de agente: o que vai ao prompt volta no
`motivo`, e o `motivo` chega ao cliente.
"""

from __future__ import annotations

from dataclasses import dataclass

from pydantic import BaseModel, ConfigDict, Field

from ai_crew.scoping import ExpertVisivel

# ── O pedido ─────────────────────────────────────────────────────────────────


@dataclass(frozen=True)
class Entrada:
    """O bloco 1 do plano, como o squad gravado o guarda."""

    nome: str = ""
    decisao: str = ""
    objetivo: str = ""
    verdade: str = ""
    contexto: str = ""
    descricao: str = ""


@dataclass(frozen=True)
class Papel:
    """Um papel do processo — o assento a preencher."""

    role_id: str
    arquetipo: str = ""
    hint: str = ""


SYSTEM = """Você é o assistente de composição do Squad Studio da Aira. O processo do squad já está definido: você recebe os PAPÉIS que ele declara e o ACERVO de agentes, e escolhe quem ocupa cada papel para a decisão que a pessoa quer tomar.

Regras, nesta ordem:
1. Comece pela decisão. Cada papel existe para responder uma parte dela; escolha o agente que muda a decisão naquele papel, não o que só combina com o nome do papel.
2. O contexto escolhe o domínio: mercado, regulação, vocabulário, para quem a síntese é escrita. Um agente do setor errado não entra por parecer com o nome do papel.
3. Só slugs do acervo, no campo `agente`. Agente que não está no acervo não existe. Se nenhum agente do acervo cobre um papel, deixe `agente` nulo e descreva em `novo` a lente que falta (nome e descrição em uma frase): declarar a lacuna vale mais que sentar alguém parecido.
4. Use só os `role_id` listados, um item por papel. Um agente ocupa no máximo um papel.
5. Cada escolha tem um `motivo` de uma frase, em português do Brasil, para quem vai podar a proposta: o que naquele agente atende àquele papel nesta decisão. Sem floreio, sem CAPSLOCK, sem repetir o nome da coisa.
6. Responda só com o JSON pedido, nada antes nem depois."""


def _linha(texto: str, teto: int = 220) -> str:
    """Uma linha por peça no catálogo: a descrição inteira faria o prompt crescer com o
    corpus, e o que decide a escolha cabe na primeira frase."""
    t = " ".join((texto or "").split())
    return t if len(t) <= teto else t[: teto - 1].rstrip() + "…"


def texto_dos_papeis(papeis: list[Papel]) -> str:
    return "\n".join(
        f"- {p.role_id} [{p.arquetipo or '—'}]: {_linha(p.hint) or '—'}" for p in papeis
    )


def texto_dos_agentes(agentes: list[ExpertVisivel]) -> str:
    """Só os campos que ajudam a decidir. `persona` e `model` NÃO existem em
    `ExpertVisivel` — ver o ⚠ do topo do módulo."""
    return "\n".join(
        f"- {a.slug} — {a.name} [{a.archetype or '—'}]: {_linha(a.description) or '—'}"
        f" · tensões: {', '.join(a.tensions) if a.tensions else '—'}"
        for a in agentes
    )


def prompt_do_usuario(entrada: Entrada, papeis: list[Papel], agentes: list[ExpertVisivel]) -> str:
    campos = [
        ("Squad", entrada.nome),
        ("Decisão que o squad ajuda a tomar", entrada.decisao or "(não declarada)"),
        ("Objetivo maior", entrada.objetivo),
        ("O que precisa ser verdade ao final", entrada.verdade),
        ("Contexto (domínio, situação, vocabulário)", entrada.contexto),
        ("Descrição do squad", entrada.descricao),
    ]
    respondido = "\n".join(
        f"{rotulo}: {valor.strip()}" for rotulo, valor in campos if (valor or "").strip()
    )
    return (
        "## O que a pessoa respondeu no bloco 1 do plano\n"
        f"{respondido}\n\n"
        "## Papéis do processo (role_id [arquétipo]: o que o papel faz)\n"
        f"{texto_dos_papeis(papeis)}\n\n"
        "## Acervo de agentes (slug — nome [arquétipo]: descrição · tensões)\n"
        f"{texto_dos_agentes(agentes)}\n\n"
        "## Responda com o JSON das escolhas, um item por papel"
    )


# ── A resposta do modelo ─────────────────────────────────────────────────────


class NovoAgenteModel(BaseModel):
    nome: str = ""
    descricao: str = ""


class EscolhaModel(BaseModel):
    role_id: str
    agente: str | None = None
    novo: NovoAgenteModel | None = None
    motivo: str = ""


class EscolhasModel(BaseModel):
    """O JSON que o modelo devolve. Tolerante a campo faltando (defaults) e a campo a
    mais (ignorado): o que se confere é o CONTEÚDO, em `validar`."""

    model_config = ConfigDict(extra="ignore")

    escolhas: list[EscolhaModel] = Field(default_factory=list)


# ── A escolha válida ─────────────────────────────────────────────────────────


@dataclass(frozen=True)
class Sugestao:
    role_id: str
    agente: ExpertVisivel
    motivo: str


@dataclass(frozen=True)
class Lacuna:
    role_id: str
    nome: str
    descricao: str
    motivo: str


def validar(
    escolhas: EscolhasModel,
    papeis: list[Papel],
    agentes: list[ExpertVisivel],
    entrada: Entrada,
) -> tuple[list[Sugestao], list[Lacuna]]:
    """As escolhas conferidas contra o processo e o acervo.

    - papel que o processo não tem, ou que já foi tratado: descartado (vale a primeira);
    - agente do acervo ainda livre: senta — e é o objeto do BANCO que segue, nunca o
      texto do modelo, para `slug`/`name` da resposta saírem de lá;
    - agente nulo, desconhecido ou já sentado noutro papel: o papel vira LACUNA;
    - papel que o modelo nem citou: fica de fora das duas listas. Não houve lacuna
      declarada, e o autor já vê o assento vazio na tela.
    """
    por_slug = {a.slug: a for a in agentes}
    por_papel = {p.role_id: p for p in papeis}
    tratados: set[str] = set()
    sentados: set[str] = set()
    sugestoes: list[Sugestao] = []
    lacunas: list[Lacuna] = []

    for e in escolhas.escolhas:
        papel = por_papel.get((e.role_id or "").strip())
        if papel is None or papel.role_id in tratados:
            continue
        tratados.add(papel.role_id)
        motivo = (e.motivo or "").strip()

        agente = por_slug.get((e.agente or "").strip())
        if agente is not None and agente.slug not in sentados:
            sentados.add(agente.slug)
            sugestoes.append(Sugestao(role_id=papel.role_id, agente=agente, motivo=motivo))
            continue

        novo = e.novo or NovoAgenteModel()
        lacunas.append(
            Lacuna(
                role_id=papel.role_id,
                nome=novo.nome.strip() or papel.hint.strip() or papel.role_id,
                descricao=novo.descricao.strip()
                or f"Proposto para: {entrada.decisao or papel.role_id}",
                motivo=motivo,
            )
        )
    return sugestoes, lacunas
