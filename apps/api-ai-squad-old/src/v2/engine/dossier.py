"""
Seleção de dossiê por card — as slices que o agente DECLARA em '## Seus dossiês'.

O modo legado concatena a pasta inteira em ordem alfabética e corta no total
(engine/loader.py:149-169): das 25 slices de setor-financeiro, sempre as mesmas
3 chegam ao agente, e o INDEX.md — que lista o nome das 25 — entra inteiro. O
modelo lê os nomes e cita como se tivesse lido o conteúdo. Este módulo troca
"a pasta toda, truncada" por "o que o card declara, na ordem do card, com cap".
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass, field

from v2 import config
from v2.engine import loader

_HEADING = re.compile(r"^##\s+Seus\s+dossi", re.IGNORECASE)
_NEXT_HEADING = re.compile(r"^##\s+")
_BACKTICK = re.compile(r"`([^`]+)`")


@dataclass(frozen=True)
class SliceRef:
    """Uma slice declarada: pasta do dossiê + nome do arquivo."""

    dossier: str
    arquivo: str
    # A coluna "Para que serve" do card — descrição escrita à mão pelo designer,
    # que diz quando aquela slice ajuda. Não participa de igualdade/hash: duas
    # referências ao mesmo arquivo são a mesma slice, com ou sem descrição.
    # É o que permite oferecer um CATÁLOGO ao agente (engine/toolbox.py) sem
    # inventar descrição nem depender de embedding: o texto já existe no card.
    purpose: str = field(default="", compare=False)

    @property
    def ref(self) -> str:
        return f"{self.dossier}/{self.arquivo}"


def _section(persona: str) -> list[str]:
    """As linhas de '## Seus dossiês' até o próximo heading de mesmo nível."""
    out: list[str] = []
    on = False
    for line in (persona or "").splitlines():
        if _HEADING.match(line):
            on = True
            continue
        if on and _NEXT_HEADING.match(line):
            break
        if on:
            out.append(line)
    return out


def _refs_da_celula(chunk: str) -> list[SliceRef]:
    """As slices de UMA linha de tabela `| dossiê | arquivo(s) | para quê |`.

    Vazio para separadora, para cabeçalho ('Dossiê | Arquivo(s)') e para célula
    sem crase — os três se parecem com declaração e não são.
    """
    cells = [c.strip() for c in chunk.strip().strip("|").split("|")]
    if len(cells) < 2:
        return []
    c1, c2 = cells[0], cells[1]
    if not c1 or set(c1) <= {"-", " ", ":"}:
        return []  # separadora
    slugs = _BACKTICK.findall(c1)
    arquivos = [a for a in _BACKTICK.findall(c2) if a.endswith(".md")]
    if not slugs or not arquivos:
        return []
    purpose = cells[2].strip() if len(cells) >= 3 else ""
    return [SliceRef(slugs[0], arq, purpose) for arq in arquivos]


def parse_declared(persona: str) -> list[SliceRef]:
    """Slices declaradas pelo card, na ordem do card, deduplicadas.

    Só linhas de TABELA contam. Prosa nunca é declaração: os cards trazem
    rodapés do tipo 'Pendente de ingestão (não referenciar até existir)' e
    cards inteiros só com prosa — parseá-los injetaria dossiê inexistente e
    recriaria exatamente a alucinação que a régua de fonte pune.
    """
    out: list[SliceRef] = []
    seen: set[tuple[str, str]] = set()
    for line in _section(persona):
        s = line.strip()
        if not s.startswith("|"):
            continue
        # Rows coladas por '||' (especialista-em-parcerias-e-ecossistema.md:62)
        # são duas declarações num único parágrafo de tabela.
        for chunk in s.split("||"):
            for ref in _refs_da_celula(chunk):
                chave = (ref.dossier, ref.arquivo)
                if chave not in seen:
                    seen.add(chave)
                    out.append(ref)
    return out


_SLICE_HEADING = re.compile(r"^### (.+\.md)$", re.MULTILINE)


@dataclass
class DossierInjection:
    """O que o agente REALMENTE recebeu, e o que ficou de fora e por quê."""

    text: str = ""
    mode: str = "legacy"
    declared: list[SliceRef] = field(default_factory=list)
    injected: list[SliceRef] = field(default_factory=list)
    dropped_by_cap: list[SliceRef] = field(default_factory=list)
    missing: list[SliceRef] = field(default_factory=list)
    chars: int = 0

    @property
    def refs(self) -> set[str]:
        """Chaves citáveis desta injeção: 'slug/arquivo.md' E 'arquivo.md'.

        As tags reais aparecem nas duas formas no corpus (347 tags medidas), e a
        régua compara por qualquer uma delas.
        """
        out: set[str] = set()
        for s in self.injected:
            out.add(s.ref)
            out.add(s.arquivo)
        return out


def _dossiers_dir() -> str:
    return os.path.join(config.CREW_SKILL_DIR, "library", "knowledge", "dossiers")


# Tetos por `S5852`: repetição ilimitada seguida de padrão que pode falhar, em busca
# parcial sobre markdown de dossiê — tempo quadrático em entrada adversa.
_HTML_COMMENT = re.compile(r"[ \t]{0,20}<!--.{0,20000}?-->[ \t]{0,20}\n?", re.DOTALL)
_FRONTMATTER = re.compile(r"\A---[ \t]*\r?\n(.*?)\r?\n---[ \t]*\r?\n?", re.DOTALL)
_FM_KEY = re.compile(r"^([A-Za-z_][\w-]*):")
# Chaves de frontmatter que só servem ao autor do dossiê: o cabeçalho gerado por
# _header() já declara de qual dossiê/slice cada bloco veio, e para o agente a
# repetição é ruído. `sources:` FICA — é a procedência real do dado, e um sistema
# que pune fonte não declarada não pode descartá-la em silêncio.
_FM_DROP = {"dossier", "slice"}
_BLANKS = re.compile(r"\n{3,}")


def _strip_noise(text: str) -> str:
    """Tira do corpo da slice o que é instrução de autoria, não base factual.

    As 25 slices do corpus carregam o mesmo comentário HTML de convenção
    ("Binding agente↔slice vive em ## Seus dossiês…") — 6.488 chars que entram
    no prompt e não dizem nada ao agente. Somado ao `dossier:`/`slice:` do
    frontmatter, é ruído que ainda disputa espaço com o cap por arquivo.
    Corrigido aqui, e não nos 25 arquivos, porque o comentário é documentação
    legítima para quem escreve o dossiê — apagar de lá o traria de volta na
    próxima slice.
    """
    text = _HTML_COMMENT.sub("", text or "")
    m = _FRONTMATTER.match(text)
    if m:
        mantidas: list[str] = []
        drop_atual = False
        for line in m.group(1).splitlines():
            k = _FM_KEY.match(line)
            if k:
                drop_atual = k.group(1).lower() in _FM_DROP
            # Sem chave = continuação da anterior (ex.: `sources:` que quebra
            # linha); segue o destino dela.
            if not drop_atual:
                mantidas.append(line)
        corpo = text[m.end():]
        bloco = "---\n" + "\n".join(mantidas) + "\n---\n" if mantidas else ""
        text = bloco + corpo
    return _BLANKS.sub("\n\n", text).strip()


def _read(path: str) -> str:
    try:
        with open(path, encoding="utf-8") as f:
            return _strip_noise(f.read())
    except OSError:
        return ""


def _cap(text: str, max_chars: int) -> str:
    if len(text) <= max_chars:
        return text
    return text[:max_chars].rstrip() + "\n[…]"


def read_slice(s: SliceRef, *, file_cap: int | None = None) -> str:
    """O bloco de UMA slice, pronto para ir ao modelo — mesmo tratamento de
    ruído e mesmo cap por arquivo da pré-injeção. Vazio = slice inexistente.

    Público porque o caminho de ferramenta (engine/toolbox.py) abre slice a
    slice sob demanda: se ele lesse o arquivo por conta própria, o agente
    receberia o material com o comentário de convenção e o frontmatter de
    autoria que `_strip_noise` existe para tirar."""
    body = _read(os.path.join(_dossiers_dir(), s.dossier, s.arquivo))
    if not body:
        return ""
    cap = config.DOSSIER_FILE_MAX_CHARS if file_cap is None else file_cap
    return _cap(f"### {s.arquivo}\n{body}", cap)


# ── superfície do LEITOR ─────────────────────────────────────────────────────
# O que segue não vai a modelo nenhum: alimenta o chip de fonte do entregável e
# a rota que o abre. Duas diferenças deliberadas em relação a `read_slice`:
#
#   · SEM cap. O cap existe para caber num prompt; para quem lê, cortar a slice
#     no meio é o defeito, não a economia.
#   · SEM o prefixo `### {arquivo}`, que é moldura para o modelo saber de onde o
#     bloco veio. O leitor já sabe: ele clicou no nome.
#
# O `_strip_noise` FICA — o comentário de convenção e as chaves de autoria do
# frontmatter são ruído para os dois públicos.

_TITULO_RE = re.compile(r"^#\s{1,20}(.{1,400}?)\s{0,20}$", re.MULTILINE)


def slice_title(body: str) -> str:
    """O `# Título` da slice, ou vazio se ela não tiver um.

    Existe para o rótulo do chip parar de sair do NOME DO ARQUIVO. Derivar de
    `estrutura-e-regulacao.md` produz "Estrutura e regulacao" — sem acento,
    porque o filename não tem — e `monetizacao-pos-consentimento.md` vira
    "Monetizacao pos consentimento", que ninguém escreveria. O título está no
    arquivo, escrito por quem o redigiu.
    """
    m = _TITULO_RE.search(body or "")
    return m.group(1).strip() if m else ""


def read_slice_for_reader(dossier: str, arquivo: str) -> tuple[str, str] | None:
    """(título, markdown) da slice inteira, ou None se ela não existir.

    None e não string vazia: a rota precisa distinguir "não existe" (404) de
    "existe e está vazia", e `_read` devolve "" para os dois.
    """
    # Travessia de caminho: os dois segmentos vêm de URL. Um `..` aqui leria
    # qualquer arquivo do disco do servidor. Barrado por lista de permissão de
    # forma, não por sanitização — sanitizar é sempre uma rodada atrás.
    for parte in (dossier, arquivo):
        if not parte or "/" in parte or "\\" in parte or parte.startswith("."):
            return None
    caminho = os.path.join(_dossiers_dir(), dossier, arquivo)
    if not os.path.isfile(caminho):
        return None
    body = _read(caminho)
    return slice_title(body), body


def _header(injected: list[SliceRef]) -> str:
    """Substitui o INDEX.md: lista SÓ o que entrou, e diz que é o conjunto todo.

    O INDEX.md lista as 25 slices por nome; o modelo lê os nomes e cita como se
    tivesse lido o conteúdo (178 das 189 tags de dossiê medidas no corpus). O
    agente não tem ferramenta de leitura — recebe um bloco pronto no spawn. Este
    cabeçalho é também o que torna a régua de fonte justa: o agente é informado
    do conjunto exato contra o qual vai ser medido.
    """
    # A coluna "Para que serve" vem junto porque a seção '## Seus dossiês' do
    # card sai do system prompt (runner._strip_declarations): sem isto, o texto
    # que o designer escreveu sobre QUANDO usar cada slice sumiria do prompt.
    # Descrição repetida entre slices (uma linha do card cobre vários arquivos)
    # é escrita uma vez só.
    grupos: list[tuple[str, list[str]]] = []
    for s in injected:
        if grupos and grupos[-1][0] == s.purpose:
            grupos[-1][1].append(s.ref)
        else:
            grupos.append((s.purpose, [s.ref]))
    linhas = "\n".join(
        "- " + ", ".join(refs) + (f" — {desc}" if desc else "")
        for desc, refs in grupos
    )
    return (
        "Seu dossiê (base factual desta lente). Estas são as ÚNICAS fontes que "
        "você pode citar em [fonte: …]:\n"
        f"{linhas}\n"
        "Fora desta lista, declare premissa explícita — não cite fonte que você "
        "não recebeu.\n"
    )


def _legacy(manifest_dossier: str | None) -> DossierInjection:
    """Comportamento histórico, intacto: loader.load_dossier da pasta inteira.

    O inventário é extraído dos '### {arquivo}' que o próprio load_dossier já
    embute, para que log e régua funcionem nos dois modos e o A/B compare
    maçã com maçã.
    """
    text = loader.load_dossier(manifest_dossier) if manifest_dossier else ""
    injected = [
        SliceRef(manifest_dossier or "", fn) for fn in _SLICE_HEADING.findall(text)
    ]
    return DossierInjection(
        text=text, mode="legacy", injected=injected, chars=len(text)
    )


def resolve(
    persona: str,
    manifest_dossier: str | None,
    *,
    mode: str | None = None,
    file_cap: int | None = None,
    agent_cap: int | None = None,
    limit: int | None = None,
) -> DossierInjection:
    """Resolve o dossiê de UM agente. Fail-soft: nunca levanta.

    `declared`: o card manda (as slices de '## Seus dossiês', na ordem do card);
    o manifesto, quando declara `dossier: X`, RESTRINGE ao dossiê X — preserva o
    grounding-protocol ("só o próprio dossiê") sem ser o gate de entrada. Sem
    `dossier:` no manifesto, entram todas as declaradas cujo dossiê exista.
    """
    mode = (mode or config.DOSSIER_MODE or "legacy").strip().lower()
    if mode != "declared":
        return _legacy(manifest_dossier)

    file_cap = config.DOSSIER_FILE_MAX_CHARS if file_cap is None else file_cap
    agent_cap = config.DOSSIER_AGENT_MAX_CHARS if agent_cap is None else agent_cap

    declared = parse_declared(persona)
    if manifest_dossier:
        declared = [s for s in declared if s.dossier == manifest_dossier]
    # `limit` = política da FASE (RecipePhase.inject_dossier): as N primeiras da
    # ordem do card. Corta antes do cap, para o recorte ser a prioridade do
    # designer e não o que sobrou de orçamento.
    if limit is not None:
        declared = declared[:limit]

    root = _dossiers_dir()
    injected: list[SliceRef] = []
    dropped: list[SliceRef] = []
    missing: list[SliceRef] = []
    corpos: list[str] = []

    for s in declared:
        body = _read(os.path.join(root, s.dossier, s.arquivo))
        if not body:
            missing.append(s)
            continue
        bloco = _cap(f"### {s.arquivo}\n{body}", file_cap)
        # O cabeçalho cresce a cada slice admitida (lista as refs injetadas) e
        # os blocos são unidos por '\n\n' — somar só os corpos deixaria os dois
        # de fora da conta e o TEXTO FINAL poderia estourar agent_cap. Montar o
        # texto-tentativa inteiro (cabeçalho + separadores + corpos) e medir
        # esse é o único jeito de garantir que o que sai nunca passa do cap.
        trial_injected = injected + [s]
        trial_corpos = corpos + [bloco]
        trial_text = _header(trial_injected) + "\n" + "\n\n".join(trial_corpos)
        if len(trial_text) > agent_cap:
            dropped.append(s)
            continue
        injected = trial_injected
        corpos = trial_corpos

    text = (_header(injected) + "\n" + "\n\n".join(corpos)) if corpos else ""
    return DossierInjection(
        text=text,
        mode="declared",
        declared=declared,
        injected=injected,
        dropped_by_cap=dropped,
        missing=missing,
        chars=len(text),
    )
