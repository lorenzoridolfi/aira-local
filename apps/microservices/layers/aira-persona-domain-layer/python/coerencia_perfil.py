"""Coerência de localização e ocupação na correção determinística dos perfis.

A correção de aderência (`_validar_e_corrigir_perfis`) troca valores do perfil
que não casam com os chips. Trocar um campo sozinho deixava o perfil
incoerente:

- cidade trocada com o bairro e a UF da cidade antiga ("Rio de Janeiro /
  Setor Marista", "São Paulo" em PE), em rodízio que repetia cidades e
  ignorava a região que o briefing pediu;
- "Aposentada do INSS" não casava com o chip "Aposentado" (flexão de gênero)
  e virava "Comerciante", com o cargo ainda "Aposentada do INSS".

⚠ Arquivo IDÊNTICO em
  apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/application/geracao/coerencia_perfil.py
  apps/microservices/layers/aira-persona-domain-layer/python/coerencia_perfil.py
Só stdlib, sem import do projeto: a layer da lambda importa pelo nome do
módulo e a api pelo pacote. O teste de paridade compara os dois arquivos.
"""

import re
import unicodedata
from typing import Any, Dict, Iterable, List, Optional, Set


def _norm(s: Any) -> str:
    texto = str(s or "")
    sem_acento = "".join(
        c for c in unicodedata.normalize("NFD", texto) if unicodedata.category(c) != "Mn"
    )
    return re.sub(r"\s+", " ", sem_acento).lower().strip()


def _da_vez(tags: List[Any], i: int) -> Any:
    """Mesma regra de `_tag_da_vez` do gerador: cota quando houver, senão rodízio."""
    dist = getattr(tags, "distribuicao", None)
    if dist:
        return dist[i % len(dist)]
    return tags[i % len(tags)]


# ─────────────────────────────────────────────────────────────────────────
# Geografia
# ─────────────────────────────────────────────────────────────────────────
REGIAO_POR_UF = {
    **dict.fromkeys(["AC", "AP", "AM", "PA", "RO", "RR", "TO"], "norte"),
    **dict.fromkeys(["AL", "BA", "CE", "MA", "PB", "PE", "PI", "RN", "SE"], "nordeste"),
    **dict.fromkeys(["DF", "GO", "MS", "MT"], "centro-oeste"),
    **dict.fromkeys(["ES", "MG", "RJ", "SP"], "sudeste"),
    **dict.fromkeys(["PR", "RS", "SC"], "sul"),
}

_CIDADES_POR_UF = {
    "AC": ["Rio Branco"],
    "AL": ["Maceió", "Arapiraca"],
    "AM": ["Manaus", "Parintins"],
    "AP": ["Macapá"],
    "BA": ["Salvador", "Feira de Santana", "Vitória da Conquista", "Ilhéus", "Itabuna", "Juazeiro"],
    "CE": ["Fortaleza", "Juazeiro do Norte", "Sobral", "Caucaia"],
    "DF": ["Brasília", "Taguatinga", "Águas Claras"],
    "ES": ["Vitória", "Vila Velha", "Serra", "Cariacica"],
    "GO": ["Goiânia", "Anápolis", "Aparecida de Goiânia", "Rio Verde"],
    "MA": ["São Luís", "Imperatriz"],
    "MG": ["Belo Horizonte", "Uberlândia", "Juiz de Fora", "Contagem", "Montes Claros", "Uberaba"],
    "MS": ["Campo Grande", "Dourados"],
    "MT": ["Cuiabá", "Rondonópolis", "Várzea Grande", "Sinop"],
    "PA": ["Belém", "Ananindeua", "Santarém", "Marabá"],
    "PB": ["João Pessoa", "Campina Grande"],
    "PE": ["Recife", "Olinda", "Jaboatão dos Guararapes", "Caruaru", "Petrolina"],
    "PI": ["Teresina", "Parnaíba"],
    "PR": ["Curitiba", "Londrina", "Maringá", "Ponta Grossa", "Cascavel", "Foz do Iguaçu"],
    "RJ": ["Rio de Janeiro", "Niterói", "Petrópolis", "Nova Iguaçu", "Duque de Caxias", "Campos dos Goytacazes", "Volta Redonda"],
    "RN": ["Natal", "Mossoró"],
    "RO": ["Porto Velho"],
    "RR": ["Boa Vista"],
    "RS": ["Porto Alegre", "Caxias do Sul", "Pelotas", "Santa Maria", "Canoas", "Novo Hamburgo", "Passo Fundo"],
    "SC": ["Florianópolis", "Joinville", "Blumenau", "Chapecó", "Itajaí", "Balneário Camboriú", "Criciúma"],
    "SE": ["Aracaju"],
    "SP": [
        "São Paulo", "Campinas", "Santos", "Ribeirão Preto", "Sorocaba", "São José dos Campos",
        "Guarulhos", "Osasco", "Santo André", "São Bernardo do Campo", "Jundiaí", "Piracicaba",
        "Bauru", "São José do Rio Preto", "Mogi das Cruzes", "Taubaté", "Franca", "Presidente Prudente",
    ],
    "TO": ["Palmas"],
}

UF_POR_CIDADE = {_norm(c): uf for uf, cidades in _CIDADES_POR_UF.items() for c in cidades}

# Bairros conhecidos por cidade. Só entram nomes que NÃO se repetem entre as
# capitais: "Boa Vista", "Centro", "Ponta Negra" (Natal e Manaus), "Petrópolis"
# (Natal e Porto Alegre) ficam de fora — bairro ambíguo não prova a cidade.
_BAIRROS_POR_CIDADE = {
    "São Paulo": ["Moema", "Pinheiros", "Vila Mariana", "Perdizes", "Tatuapé", "Santana", "Itaim Bibi", "Jardins", "Vila Madalena", "Mooca", "Butantã", "Brooklin", "Morumbi", "Vila Olímpia", "Aclimação", "Campo Belo", "Pacaembu", "Ipiranga"],
    "Rio de Janeiro": ["Tijuca", "Copacabana", "Ipanema", "Leblon", "Botafogo", "Flamengo", "Barra da Tijuca", "Laranjeiras", "Méier", "Recreio dos Bandeirantes", "Grajaú", "Vila Isabel", "Jacarepaguá", "Humaitá", "Gávea", "Urca", "Catete"],
    "Niterói": ["Icaraí", "Ingá", "Charitas", "Santa Rosa"],
    "Belo Horizonte": ["Savassi", "Funcionários", "Lourdes", "Sion", "Buritis", "Pampulha", "Belvedere", "Gutierrez", "Mangabeiras", "Anchieta"],
    "Campinas": ["Cambuí", "Taquaral", "Barão Geraldo", "Nova Campinas"],
    "Santos": ["Gonzaga", "Ponta da Praia", "Boqueirão", "Embaré"],
    "Curitiba": ["Batel", "Água Verde", "Bigorrilho", "Juvevê", "Cabral", "Mercês", "Champagnat", "Ecoville", "Santa Felicidade", "Alto da XV", "Hugo Lange"],
    "Porto Alegre": ["Moinhos de Vento", "Menino Deus", "Cidade Baixa", "Bom Fim", "Auxiliadora", "Três Figueiras", "Tristeza"],
    "Florianópolis": ["Lagoa da Conceição", "Jurerê", "Trindade", "Córrego Grande", "Itacorubi", "Santo Antônio de Lisboa", "Campeche"],
    "Recife": ["Boa Viagem", "Casa Forte", "Graças", "Aflitos", "Espinheiro", "Madalena", "Pina", "Poço da Panela"],
    "Salvador": ["Barra", "Rio Vermelho", "Pituba", "Itaigara", "Graça", "Caminho das Árvores", "Ondina", "Imbuí", "Horto Florestal", "Patamares"],
    "Fortaleza": ["Meireles", "Aldeota", "Mucuripe", "Cocó", "Dionísio Torres", "Varjota", "Papicu", "Praia de Iracema"],
    "Natal": ["Tirol", "Lagoa Nova", "Capim Macio"],
    "Manaus": ["Adrianópolis", "Vieiralves", "Parque Dez", "Nossa Senhora das Graças", "Aleixo"],
    "Belém": ["Nazaré", "Umarizal", "Batista Campos", "Reduto"],
    "Goiânia": ["Setor Bueno", "Setor Marista", "Setor Oeste", "Jardim Goiás", "Setor Sul"],
    "Brasília": ["Asa Sul", "Asa Norte", "Lago Sul", "Lago Norte", "Sudoeste", "Noroeste", "Park Way"],
    "Vitória": ["Praia do Canto", "Jardim Camburi", "Jardim da Penha", "Mata da Praia", "Enseada do Suá"],
    "São Luís": ["Renascença", "Calhau", "Ponta d'Areia"],
    "João Pessoa": ["Manaíra", "Tambaú", "Cabo Branco", "Bessa"],
    "Maceió": ["Ponta Verde", "Pajuçara", "Jatiúca"],
    "Aracaju": ["Atalaia", "Grageru", "Treze de Julho"],
    "Teresina": ["Jóquei", "Ininga"],
    "Cuiabá": ["Goiabeiras"],
    "Campo Grande": ["Chácara Cachoeira", "Jardim dos Estados"],
}

CIDADE_POR_BAIRRO = {_norm(b): c for c, bairros in _BAIRROS_POR_CIDADE.items() for b in bairros}

_RE_UF_NO_FIM = re.compile(r"\s*(?:,|-|/)\s*([A-Za-z]{2})\s*$")


def separar_cidade_uf(valor: Any) -> "tuple[str, str]":
    """'Recife, PE' / 'Recife - PE' / 'Recife/PE' → ('Recife', 'PE'). Sem UF → (valor, '')."""
    texto = str(valor or "").strip()
    m = _RE_UF_NO_FIM.search(texto)
    if m and m.group(1).upper() in REGIAO_POR_UF:
        return texto[: m.start()].strip(), m.group(1).upper()
    return texto, ""


def uf_da_cidade(cidade: Any) -> str:
    nome, uf = separar_cidade_uf(cidade)
    return uf or UF_POR_CIDADE.get(_norm(nome), "")


def regiao_de(cidade: Any, uf: Any = "") -> str:
    """Região pela cidade conhecida; senão pela UF informada; senão vazio."""
    sigla = uf_da_cidade(cidade) or str(uf or "").strip().upper()
    return REGIAO_POR_UF.get(sigla, "")


def cidade_do_bairro(bairro: Any) -> str:
    return CIDADE_POR_BAIRRO.get(_norm(bairro), "")


def cidade_casa(cidade: Any, tags: Iterable[Any]) -> bool:
    """Casa por substring nos dois sentidos (regra de sempre); vazio nunca casa."""
    c = _norm(cidade)
    return any(c and (c in _norm(t) or _norm(t).split(",")[0] in c) for t in tags)


def tags_genericas(tags: Iterable[Any]) -> bool:
    """'Brasil', 'Nacional' ou 'Região X' descrevem abrangência, não cidade."""
    return all(_norm(t) in ("brasil", "nacional") or "regi" in _norm(t) for t in tags)


class UsoLocal:
    """Cidades e bairros já ocupados no conjunto — o briefing costuma pedir que
    nenhuma cidade ou bairro se repita, e o rodízio puro repetia."""

    def __init__(self) -> None:
        self.cidades: Set[str] = set()
        self.bairros: Set[str] = set()

    @classmethod
    def dos_perfis(cls, perfis: List[Dict[str, Any]], tags: List[Any]) -> "UsoLocal":
        """Pré-ocupa o que os perfis que JÁ casam com os chips usam (esses não mudam)."""
        uso = cls()
        for p in perfis:
            if cidade_casa(p.get("cidade"), tags):
                uso.cidades.add(_norm(separar_cidade_uf(p.get("cidade"))[0]))
                # Bairro de outra cidade vai ser trocado: não reserva.
                if p.get("bairro") and not bairro_de_outra_cidade(p.get("cidade"), p.get("bairro")):
                    uso.bairros.add(_norm(p.get("bairro")))
        return uso


def escolher_cidade(tags: List[Any], i: int, regiao: str, uso: UsoLocal) -> Any:
    """Cota quando houver; senão chip livre da mesma região; senão chip livre; senão rodízio."""
    if getattr(tags, "distribuicao", None):
        return _da_vez(tags, i)
    livres = [t for t in tags if _norm(separar_cidade_uf(t)[0]) not in uso.cidades]
    if regiao:
        mesma = [t for t in livres if regiao_de(t) == regiao]
        if mesma:
            return mesma[0]
    if livres:
        return livres[0]
    return _da_vez(tags, i)


def escolher_bairro(cidade: Any, bairros: Iterable[Any], uso: UsoLocal, atual: Any = "") -> str:
    """O bairro atual se ele é da cidade; senão chip de bairro sabidamente da
    cidade e ainda não usado; senão vazio — repetir bairro de outra persona
    contraria o briefing ("nenhum bairro se repete")."""
    alvo = _norm(separar_cidade_uf(cidade)[0])
    if alvo and atual and _norm(cidade_do_bairro(atual)) == alvo:
        return str(atual)
    da_cidade = [str(b) for b in bairros if alvo and _norm(cidade_do_bairro(b)) == alvo]
    livres = [b for b in da_cidade if _norm(b) not in uso.bairros]
    return (livres or [""])[0]


def corrigir_localizacao(
    p: Dict[str, Any],
    i: int,
    tags: List[Any],
    bairros: Iterable[Any],
    uso: UsoLocal,
    relatorio: List[str],
    nome: str,
) -> None:
    """Troca cidade + UF + bairro juntos quando a cidade não casa com os chips.

    Quando a cidade casa (ou os chips são genéricos), a cidade fica — mas a UF
    e o bairro ainda precisam ser dela: a Fase 2 devolveu "Campinas / SP /
    Perdizes" e a validação aceitava porque só olhava a cidade (CL-10)."""
    if cidade_casa(p.get("cidade"), tags) or tags_genericas(tags):
        alinhar_uf_e_bairro(p, bairros, uso, relatorio, nome)
        return

    cidade_antiga = p.get("cidade")
    bairro_antigo = p.get("bairro")
    # Sem cidade/UF reconhecível, o bairro conhecido ainda diz a região.
    regiao = regiao_de(cidade_antiga, p.get("estado")) or regiao_de(cidade_do_bairro(bairro_antigo))
    escolhida = escolher_cidade(tags, i, regiao, uso)
    relatorio.append(f"{nome}: cidade '{cidade_antiga}' → '{escolhida}'")
    cidade, uf = separar_cidade_uf(escolhida)
    p["cidade"] = cidade
    # UF antiga nunca sobrevive à troca: "São Paulo" não pode ficar em PE.
    p["estado"] = uf or uf_da_cidade(cidade)
    uso.cidades.add(_norm(cidade))

    if bairro_antigo is None and not bairros:
        return
    novo = escolher_bairro(cidade, bairros, uso, bairro_antigo)
    if novo != (bairro_antigo or ""):
        relatorio.append(f"{nome}: bairro '{bairro_antigo}' → '{novo}'")
    p["bairro"] = novo
    if novo:
        uso.bairros.add(_norm(novo))


def bairro_de_outra_cidade(cidade: Any, bairro: Any) -> bool:
    """Bairro sabidamente de OUTRA cidade (Perdizes em Campinas). Bairro fora da
    tabela não prova nada e fica."""
    dono = cidade_do_bairro(bairro)
    return bool(dono) and _norm(dono) != _norm(separar_cidade_uf(cidade)[0])


def alinhar_uf_e_bairro(
    p: Dict[str, Any],
    bairros: Iterable[Any],
    uso: UsoLocal,
    relatorio: List[str],
    nome: str,
) -> None:
    """Cidade mantida: corrige a UF que não é dela e o bairro de outra cidade (CL-10/11)."""
    cidade = p.get("cidade")
    uf_certa = uf_da_cidade(cidade)
    estado = str(p.get("estado") or "").strip().upper()
    # Só sigla: "São Paulo" por extenso no campo estado não é incoerência.
    if uf_certa and estado in REGIAO_POR_UF and estado != uf_certa:
        relatorio.append(f"{nome}: estado '{p.get('estado')}' → '{uf_certa}' ({cidade})")
        p["estado"] = uf_certa

    bairro = p.get("bairro")
    if not bairro_de_outra_cidade(cidade, bairro):
        return
    novo = escolher_bairro(cidade, bairros, uso)
    relatorio.append(f"{nome}: bairro '{bairro}' não é de {cidade} → '{novo}'")
    p["bairro"] = novo
    if novo:
        uso.bairros.add(_norm(novo))


# ─────────────────────────────────────────────────────────────────────────
# Ocupação
# ─────────────────────────────────────────────────────────────────────────
def dobrar_genero(s: Any) -> str:
    """Forma sem flexão de gênero/número para comparar: 'Aposentada' e
    'Aposentado' → 'aposentad'; 'Servidora' e 'Servidor' → 'servidor'."""
    tokens = []
    for tok in re.findall(r"[a-z0-9]+", _norm(s)):
        if len(tok) > 3:
            if tok.endswith(("ora", "oras", "ores")):
                tok = tok[: tok.rindex("or") + 2]
            elif tok.endswith(("as", "os")):
                tok = tok[:-2]
            elif tok.endswith(("a", "o")):
                tok = tok[:-1]
        tokens.append(tok)
    return " ".join(tokens)


def casa_texto(valor: Any, tag: Any) -> bool:
    """Um contém o outro, ignorando acento, caixa e flexão de gênero. Vazio nunca casa."""
    v, t = dobrar_genero(valor), dobrar_genero(tag)
    return bool(v and t) and (t in v or v in t)


_PREPOSICOES = {"de", "do", "da", "dos", "das", "em", "no", "na", "nos", "nas", "e", "para", "com", "por", "a", "o"}


def _feminino_da_palavra(palavra: str) -> str:
    baixa = palavra.lower()
    if len(palavra) <= 2:
        return palavra
    if baixa.endswith("or"):
        return palavra + ("A" if palavra.isupper() else "a")
    if baixa.endswith("os"):
        return palavra[:-2] + ("AS" if palavra.isupper() else "as")
    if baixa.endswith("o"):
        return palavra[:-1] + ("A" if palavra[-1].isupper() else "a")
    return palavra


def flexionar_feminino(valor: Any) -> Any:
    """'Servidor público aposentado' → 'Servidora pública aposentada'.

    Só as palavras antes da primeira preposição: 'Técnico de seguro' vira
    'Técnica de seguro', não 'Técnica de segura'.
    """
    if not isinstance(valor, str):
        return valor
    palavras = valor.split(" ")
    saida = []
    for k, palavra in enumerate(palavras):
        if _norm(palavra) in _PREPOSICOES:
            saida.extend(palavras[k:])
            break
        saida.append(_feminino_da_palavra(palavra))
    return " ".join(saida)


def corrigir_ocupacao(
    p: Dict[str, Any],
    i: int,
    tags: List[Any],
    feminino: bool,
    relatorio: List[str],
    nome: str,
) -> None:
    """`profissao` coerente com os chips E com o `cargo`.

    Casa ignorando a flexão ('Aposentada do INSS' x 'Aposentado') e fica como a
    LLM escreveu. Não casando, vale o chip que casa com o cargo; só sem ele, o
    rodízio — e aí o cargo que descrevia a profissão antiga acompanha a nova.
    """
    antiga = p.get("profissao")
    if any(casa_texto(antiga, t) for t in tags):
        return

    def _gravar(tag: Any) -> Any:
        return flexionar_feminino(tag) if feminino else tag

    cargo = p.get("cargo")
    pelo_cargo = next((t for t in tags if casa_texto(cargo, t)), None)
    if pelo_cargo is not None:
        nova = _gravar(pelo_cargo)
        relatorio.append(f"{nome}: profissao '{antiga}' → '{nova}' (pelo cargo)")
        p["profissao"] = nova
        return

    nova = _gravar(_da_vez(tags, i))
    relatorio.append(f"{nome}: profissao '{antiga}' → '{nova}'")
    p["profissao"] = nova
    if cargo and antiga and casa_texto(cargo, antiga):
        relatorio.append(f"{nome}: cargo '{cargo}' → '{nova}'")
        p["cargo"] = nova


def corrigir_por_substring(
    p: Dict[str, Any], i: int, tags: List[Any], campo: str, relatorio: List[str], nome: str
) -> None:
    """Campos B2B: casa por substring ignorando a flexão; senão a tag da vez."""
    if any(casa_texto(p.get(campo), t) for t in tags):
        return
    escolhida = _da_vez(tags, i)
    relatorio.append(f"{nome}: {campo} '{p.get(campo)}' → '{escolhida}'")
    p[campo] = escolhida
