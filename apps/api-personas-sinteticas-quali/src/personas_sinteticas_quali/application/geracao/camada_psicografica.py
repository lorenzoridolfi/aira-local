"""
Camada Psicográfica - Sistema de Construção de Persona Sintética

Este script implementa a camada psicográfica que:
1. Lê questionários JSON e extrai dados demográficos
2. Cria narrativa/timeline de eventos usando IA generativa
3. Processa entradas de pesquisa e alinha outputs
4. Alinha questionários quando necessário
5. Inclui todos os campos necessários para pesquisas quantitativas e qualitativas
"""

import json
import os
import random
import re
import time
from typing import Dict, List, Optional, Any, Tuple, Type
from datetime import datetime
from pydantic import BaseModel
from personas_sinteticas_quali.ports import LLMClient
from personas_sinteticas_quali.domain.persona_dados import ocean_escala_10
from personas_sinteticas_quali.application.geracao.corpus_fala import _FILLERS, _HEDGERS
from personas_sinteticas_quali.application.geracao.entrada_do_resumo import (
    montar_entrada_do_resumo,
)


# ============================
# Constantes de tuning (só defaults — valores reais vêm do DB via construtor)
# ============================
LLM_TIMEOUT = 120
LLM_TEMPERATURE_DEFAULT = 0.0
LLM_MAX_TOKENS = 0
LLM_RETRIES = 3

# Caminho do arquivo de perguntas (usado pelo método _filtrar_por_categoria)
PERGUNTAS_PATH = "perguntas_questionario.json"

# ============================
# Rótulos de dado ausente e de nível
# ============================
# Sentinela de campo demográfico não preenchido. Aparece nos DOIS lados do mesmo
# contrato: é o default de `demo.get(...)` e é o valor que as tuplas abaixo detectam
# para tratar o campo como vazio. Divergir os dois faria a detecção parar de funcionar
# em silêncio — é por isso que é uma constante só.
# ⚠️ Minúsculo, e distinto do `NAO_INFORMADO` de `roteiro.py` (que é "Não informado",
# capitalizado, e vai para outra saída).
NAO_INFORMADO = "não informado"

# Valores que significam "sem cidade". `brasil` entra porque o gerador às vezes devolve
# o país quando não consegue inferir o município.
_CIDADE_AUSENTE = ("none", NAO_INFORMADO, "brasil", "")
# Sem o `brasil`: para campos onde o país não é um valor plausível (ex.: classe social).
_VALOR_AUSENTE = ("none", NAO_INFORMADO, "")

# Faixas devolvidas por `_nivel` ao normalizar escalas 1-10 e 0-1.
NIVEL_ALTO = "alto"
NIVEL_MEDIO = "médio"
NIVEL_BAIXO = "baixo"

# Rótulo capitalizado de nível médio, usado nos fallbacks de personalidade. Caixa
# distinta de NIVEL_MEDIO de propósito: este vai para a ficha exibida, aquele é
# classificação interna.
LABEL_MEDIA = "Média"


_ESTILOS_ABSTRACAO: Dict[str, Dict[str, Any]] = {
    "analitico":  {
        "perfis": ["jovem_M_superior", "jovem_M_pos", "jovem_F_superior", "adulto_M_superior", "meia_idade_M_pos"],
        "descricao": "Estrutura hipóteses antes de responder. Usa 'se... então...', 'por outro lado', framing analítico.",
        "exemplo": "É... tipo assim, depende muito do contexto. Se eu tô no carro, aí sim, faz sentido. Mas em casa eu já acho que não.",
    },
    "episodico":  {
        "perfis": ["meia_idade_M_medio", "adulto_M_medio", "senior_M_medio"],
        "descricao": "Responde com histórias concretas e episódicas. Generaliza no final a partir do exemplo.",
        "exemplo": "Lembro que uma vez... aí foi tudo diferente. Entendeu? Então pra mim sempre foi assim.",
    },
    "relacional": {
        "perfis": ["adulto_F_superior", "adulto_F_medio", "meia_idade_F_superior", "meia_idade_F_medio"],
        "descricao": "Ancora respostas em pessoas e relações. Referencia família, amigos, colegas para contextualizar.",
        "exemplo": "Sabe, minha mãe sempre ouvia e aí acabou entrando pra mim também. Né? Tem esse lado afetivo.",
    },
    "pragmatico": {
        "perfis": ["meia_idade_M_superior", "adulto_M_superior", "senior_M_superior"],
        "descricao": "Responde direto ao ponto. Valoriza utilidade e função prática.",
        "exemplo": "Uso porque funciona. Se deixar de funcionar, troco. É simples assim.",
    },
    "reflexivo":  {
        "perfis": ["jovem_M_pos", "adulto_F_superior"],
        "descricao": "Auto-crítico, revisa respostas durante a fala. Usa muito 'na verdade', 'espera', 'deixa eu pensar'.",
        "exemplo": "Hm. Na verdade... deixa eu pensar. Não, espera. É diferente. Eu acho que o que acontece é...",
    },
}

# ============================
# Motivações JTBD (Jobs-To-Be-Done)
# ============================
_MOTIVACOES: Dict[str, str] = {
    "competencia": "Alta competência e eficácia em suas ações em vez de sentir-se incompetente e ineficaz.",
    "controle": "Determinar o comportamento ou supervisionar o funcionamento das coisas ao seu redor.",
    "organizacao": "Saber onde tudo está, como está e como acessar tudo.",
    "conexao": "Contato íntimo regular com pessoas que se importam com você em vez de sentir-se sozinho.",
    "autorealizacao": "Desenvolver seu melhor potencial e dar sentido à vida vs. sentir-se estagnado.",
    "seguranca": "Segurança na sua vida em vez de sentir-se incerto e ameaçado pelas suas circunstâncias.",
    "influencia": "Ser apreciado, respeitado e ter influência sobre os outros.",
    "condicao_fisica": "Sentir que seu corpo está em forma e saudável.",
    "autoestima": "Ser uma pessoa digna que é tão boa ou melhor que os outros.",
    "prazer": "Prazer físico e mental em vez de tédio e falta de estímulo na vida.",
    "autoexpressao": "Sentir-se realizado de uma forma que eu e outros possamos experimentar.",
    "reconhecimento": "Receber atenção e recompensas pelos seus esforços e conquistas.",
    "cuidado": "Prestar assistência significativa aos outros.",
    "percepcao": "Compreender um fenômeno, assunto ou fatos específicos.",
    "escala": "Manter controle sobre as coisas quando elas se tornam mais complexas.",
    "reducao_riscos": "Ter confiança de que um ou mais resultados seja mais provável de acontecer.",
    "confiabilidade": "Esperar que coisas e pessoas se comportem conforme planejado.",
    "desenvolvimento": "Tornar-se melhor na execução de tarefas específicas.",
    "gestao_tempo": "Usar o tempo de forma eficiente.",
}


class RandomizationUtil:
    """Utilitário centralizado de randomização com entropia melhorada."""

    @staticmethod
    def ensure_random_seed() -> None:
        entropy_sources = [
            int(time.time() * 1_000_000) % 2**32,
            os.getpid(),
            hash(str(random.getstate())) % 2**32,
            random.randint(0, 2**32 - 1),
        ]
        random.seed(sum(entropy_sources) % 2**32)

    @classmethod
    def randomize_list_field(cls, field_list: List[str]) -> str:
        """Seleciona um item aleatório de uma lista com entropia melhorada."""
        if not field_list:
            return ""
        cls.ensure_random_seed()
        if len(field_list) <= 3:
            working = field_list.copy()
            random.shuffle(working)
            return random.choice(working)
        return random.choice(field_list)



# Auditoria do Big Five: quem decidiu os números gravados em `ocean_big_five`.
# v1 = o modelo atribui a partir da narrativa e cita um trecho por traço em
# `analise_sintese`; o sorteio de `generate_psychological_profile` só vale no
# fallback do LLM.
OCEAN_ORIGEM_LLM = "atribuido_llm_v1"
OCEAN_ORIGEM_SORTEIO = "sorteio"

def generate_psychological_profile() -> Dict[str, Any]:
    """Gera scores Big Five (1-10) randomizados localmente, sem LLM."""
    RandomizationUtil.ensure_random_seed()
    traits = {}
    for trait in ("openness", "conscientiousness", "extraversion", "agreeableness", "neuroticism"):
        base = random.randint(1, 10)
        if random.random() > 0.7:
            base = max(1, min(10, base + random.choice([-1, 0, 1])))
        traits[trait] = base
    return {"personality": traits}


def _normalizar_faixa(idade: int) -> str:
    if idade <= 34: return "jovem"
    if idade <= 45: return "adulto"
    if idade <= 59: return "meia_idade"
    return "senior"


def _normalizar_esc(esc: str) -> str:
    e = esc.lower()
    if any(p in e for p in ["pós", "pos", "mba", "mestrado", "doutorado"]): return "pos"
    if any(p in e for p in ["superior", "graduação", "universitário", "faculdade"]): return "superior"
    if any(p in e for p in ["médio", "medio", "técnico", "tecnico"]): return "medio"
    return "fundamental"


def _normalizar_gen(gen: str) -> str:
    g = gen.lower()
    if any(p in g for p in ["masc", "homem", "masculino"]): return "M"
    if any(p in g for p in ["fem", "mulher", "feminino"]): return "F"
    return "NB"


def _read_with_fallback(path: str, parser):
    """Tenta ler arquivo usando diferentes encodings antes de falhar."""
    encodings: Tuple[str, ...] = ("utf-8", "utf-8-sig", "latin-1")
    last_exc = None
    for enc in encodings:
        try:
            with open(path, "r", encoding=enc) as f:
                return parser(f)
        except UnicodeDecodeError as exc:
            last_exc = exc
            continue
    raise last_exc or UnicodeDecodeError("utf-8", b"", 0, 1, "Falha ao decodificar arquivo")


# ═════════════════════════════════════════════════════════════════════════
# Montagem do system prompt de simulação
#
# `gerar_prompt_simulacao` monta o prompt que FAZ a persona falar: uma sequência
# de blocos opcionais, cada um acrescentado só quando há dado para ele. As funções
# abaixo eram closures dentro dela — a complexidade cognitiva pune aninhamento, e
# closure sobre 60+ variáveis locais tornava impossível testar um bloco isolado.
#
# ⚠️ Cada `_bloco_*` devolve "" quando não há conteúdo. É o que faz o bloco
# DESAPARECER do prompt em vez de aparecer vazio — e é por isso que a caracterização
# em tests/unit/test_prompt_simulacao_caracterizacao.py compara a string inteira:
# um bloco que some por engano não quebra nada, só muda a voz da persona.
# ═════════════════════════════════════════════════════════════════════════

# ── Inferência de cidade a partir dos lugares que o LLM inventou ─────────────
# Quando o perfil não traz cidade, o prompt manda o LLM escolher UMA e usá-la em
# todos os lugares. Estas tabelas recuperam qual foi, para gravar na persona.
#
# ⚠️ Estavam DENTRO do laço que as consulta, recriadas a cada lugar examinado.

# Bairros e pontos de referência que identificam a cidade sem nomeá-la.
_PISTAS_POR_CIDADE = {
    "São Paulo": ["ibirapuera", "paulista", "pinheiros", "jardins", "conjunto nacional",
                  "vila madalena", "sesc pompeia", "theatro municipal", "eldorado",
                  "rebouças", "augusta", "consolação", "moema", "itaim"],
    "Rio de Janeiro": ["ipanema", "copacabana", "leblon", "botafogo", "tijuca",
                       "lapa", "flamengo", "barra da tijuca", "maracanã", "aterro"],
    "Curitiba": ["batel", "boa vista", "água verde", "barigui", "passeio público",
                 "largo da ordem", "são francisco"],
    "Belo Horizonte": ["savassi", "lourdes", "funcionários", "pampulha",
                       "mangabeiras", "sion", "belvedere"],
    "Porto Alegre": ["moinhos de vento", "bom fim", "redenção", "auxiliadora",
                     "floresta", "petrópolis"],
    "Brasília": ["asa norte", "asa sul", "lago sul", "sudoeste", "noroeste",
                 "guará", "plano piloto"],
    "Campinas": ["taquaral", "cambuí", "barão geraldo", "parque dom pedro",
                 "bosque dos jequitibás", "nova campinas", "cambui"],
    "Recife": ["boa viagem", "recife antigo", "boa vista", "graças", "aflitos"],
    "Salvador": ["barra", "rio vermelho", "pituba", "pelourinho", "itaigara"],
    "Fortaleza": ["meireles", "aldeota", "iracema", "mucuripe"],
    "Florianópolis": ["lagoa da conceição", "jurerê", "trindade", "centro histórico"],
    "Goiânia": ["setor bueno", "setor sul", "jardim goiás", "setor marista"],
    "Manaus": ["adrianópolis", "ponta negra", "nossa senhora das graças"],
}

# Cidades citadas pelo nome. Tem precedência sobre as pistas: menção explícita
# vence indício. "boa vista" é bairro de Curitiba E do Recife — sem a checagem por
# nome primeiro, o desempate seria a ordem do dicionário.
_CIDADES_PRINCIPAIS = [
    "campinas", "são paulo", "rio de janeiro", "curitiba", "belo horizonte",
    "porto alegre", "brasília", "recife", "salvador", "fortaleza",
    "florianópolis", "goiânia", "manaus", "natal", "teresina",
    "belém", "campo grande", "maceió", "joão pessoa", "aracaju",
]


def _cidade_do_lugar(texto: str) -> Optional[str]:
    """Cidade identificada num texto de lugar: por nome, senão por pista."""
    for cidade in _CIDADES_PRINCIPAIS:
        if cidade in texto:
            return cidade.title()
    for cidade, pistas in _PISTAS_POR_CIDADE.items():
        if any(p in texto for p in pistas):
            return cidade
    return None


def _inferir_cidade(ancoras) -> Optional[str]:
    """Cidade escolhida pelo LLM, deduzida dos lugares que ele gerou.

    Devolve a PRIMEIRA identificada — o prompt proíbe misturar cidades, então
    qualquer lugar serve de amostra.
    """
    if not isinstance(ancoras, dict):
        return None
    for lugar in ancoras.get("lugares_frequentes", []) or []:
        if not isinstance(lugar, dict):
            continue
        texto = f"{lugar.get('nome', '')} {lugar.get('contexto', '')}".lower()
        cidade = _cidade_do_lugar(texto)
        if cidade:
            return cidade
    return None


def _itens_da_categoria(questionario, categoria: str) -> List[Dict[str, Any]]:
    """Perguntas da categoria, no formato "lista de perguntas".

    O questionário chega como dict com chave `perguntas` OU como lista solta.
    """
    perguntas = (
        questionario.get("perguntas", questionario)
        if isinstance(questionario, dict)
        else questionario
    )
    return [
        item
        for item in perguntas
        if isinstance(item, dict) and item.get("categoria") == categoria
    ]


def _respostas_da_categoria(
    respostas: Dict[str, Any], perguntas_dict: Dict[str, Any], categoria: str
) -> List[Dict[str, Any]]:
    """Respostas da categoria, no formato "dicionário id → texto".

    Dois caminhos, e o segundo é um fallback deliberado:

      1. A pergunta é conhecida e declara a categoria → entra.
      2. A pergunta é DESCONHECIDA (id que não está no catálogo) → entra assim mesmo
         se o nome da categoria aparecer no id ou no texto da resposta. É um palpite,
         mas perder a resposta seria pior: o catálogo de perguntas é externo e pode
         estar desatualizado em relação ao questionário respondido.
    """
    coletadas = []
    for resposta_id, resposta_texto in respostas.items():
        pergunta = perguntas_dict.get(resposta_id, {})

        if pergunta.get("categoria") == categoria:
            coletadas.append(
                {
                    "id": resposta_id,
                    "pergunta": pergunta.get("pergunta", ""),
                    "resposta": resposta_texto,
                    "categoria": categoria,
                }
            )
            continue

        if pergunta or not resposta_texto:
            continue

        alvo = categoria.lower()
        if alvo in resposta_id.lower() or alvo in str(resposta_texto).lower():
            coletadas.append(
                {
                    "id": resposta_id,
                    "pergunta": f"Pergunta sobre {categoria}",
                    "resposta": resposta_texto,
                    "categoria": categoria,
                }
            )
    return coletadas


def _geracao_por_idade(idade) -> str:
    """Geração demográfica pela idade — faixas do fallback de narrativa.

    ⚠️ Os cortes são fixos (28 e 43), não calculados a partir do ano corrente:
    congelam a classificação usada quando o fallback foi escrito. Torná-los
    relativos a `datetime.now()` mudaria a persona conforme a data da execução.
    """
    anos = int(idade)
    if anos < 28:
        return "Gen Z"
    if anos <= 43:
        return "Millennial"
    return "Gen X"


def _sub(fonte, chave) -> Dict[str, Any]:
    """Sub-dicionário de `fonte`, ou {} se a fonte não for dict ou a chave faltar.

    `enriquecimento`, `identidade` e `resumo_persona` chegam de etapas anteriores do
    pipeline e podem vir como None, dict parcial ou — quando uma etapa falhou — um
    tipo inesperado. Este acessador era repetido inline nove vezes, cada uma com o
    seu `if isinstance(...) else {}`.
    """
    if not isinstance(fonte, dict):
        return {}
    return fonte.get(chave) or {}


def _lista_de(fonte, chave) -> list:
    """Lista de `fonte[chave]` sem corte, tolerando None e chave ausente."""
    if not isinstance(fonte, dict):
        return []
    return fonte.get(chave) or []


def _primeiro_texto(fonte, *chaves) -> str:
    """Primeiro valor não-vazio entre `chaves`, ou "".

    Existe porque o mesmo conceito chega com nomes diferentes conforme a versão do
    gerador que produziu a persona (`visao_politica` × `dimensao_politica`,
    `estilo_vida` × `estilo_de_vida`, `identity` × `identidade`). Persona antiga no
    banco ainda usa a grafia velha.
    """
    if not isinstance(fonte, dict):
        return ""
    for chave in chaves:
        valor = fonte.get(chave)
        if valor:
            return valor
    return ""


def _primeiros(fonte, chave, n: int) -> list:
    """Primeiros `n` itens de `fonte[chave]`, tolerando None e chave ausente.

    O corte existe para o prompt não estourar o contexto do modelo com uma lista
    longa demais; os limites por campo vêm do código original.
    """
    if not isinstance(fonte, dict):
        return []
    return (fonte.get(chave) or [])[:n]


def _texto_ou_lista(valor, n: int) -> list:
    """Campo que o gerador entrega ora como string, ora como lista.

    String não-vazia vira lista de um item; lista é cortada em `n`; qualquer outra
    coisa vira lista vazia.
    """
    if isinstance(valor, str):
        return [valor] if valor else []
    if isinstance(valor, list):
        return list(valor)[:n]
    return []


def _formatar_itens(lst, fn) -> str:
    """Itens em bullets, ou o marcador de ausência."""
    return "\n".join(f"  • {fn(i)}" for i in lst) if lst else "  (não especificado)"


def _juntar(items) -> str:
    """Itens separados por vírgula, ou o marcador de ausência."""
    return ", ".join(str(i) for i in items) if items else "(não especificado)"


def _bloco_opcional(titulo: str, conteudo) -> str:
    """Envelopa o conteúdo num bloco titulado. Conteúdo vazio → string vazia."""
    if not conteudo or (isinstance(conteudo, str) and not conteudo.strip()):
        return ""
    return f"\n─── {titulo} ───\n{conteudo}\n"


def _secao(titulo: str, partes: list) -> str:
    """Bloco a partir de uma lista de linhas — vazia significa bloco ausente."""
    return _bloco_opcional(titulo, "\n".join(partes))


def _nivel_ocean(v):
    """Traço OCEAN em alto/médio/baixo, aceitando escala 0-1 e 1-10.

    A escala vem da forma do número (`ocean_escala_10`): o inteiro `1` é o
    mínimo da escala 1-10 ("baixo"), não o máximo da 0-1.
    """
    if v is None:
        return None
    escala_10 = ocean_escala_10(v)
    v = float(v)
    if escala_10:
        if v >= 7:
            return NIVEL_ALTO
        return NIVEL_BAIXO if v <= 4 else NIVEL_MEDIO
    # escala 0-1
    if v >= 0.7:
        return NIVEL_ALTO
    return NIVEL_BAIXO if v <= 0.3 else NIVEL_MEDIO


def _descricao_ocean(ocean: Optional[Dict[str, Any]]) -> str:
    """Os cinco traços em linguagem comportamental, com o valor entre parênteses."""
    if not ocean:
        return ""
    mapa = [
        ("Abertura a experiências", ocean.get("openness")),
        ("Conscienciosidade", ocean.get("conscientiousness")),
        ("Extroversão", ocean.get("extraversion")),
        ("Amabilidade", ocean.get("agreeableness")),
        ("Neuroticismo", ocean.get("neuroticism")),
    ]
    niveis = []
    for nome_traco, val in mapa:
        if val is None:
            continue
        v_f = float(val)
        display = f"{int(v_f)}/10" if ocean_escala_10(val) else f"{v_f:.2f}"
        niveis.append(f"  • {nome_traco}: {_nivel_ocean(val)} ({display})")
    return "\n".join(niveis)


def _bloco_identidade(identidade_resumo, tensao_central, objetivos_motivacoes) -> str:
    partes = []
    if identidade_resumo:
        partes.append(f"Quem você é: {identidade_resumo}")
    if tensao_central:
        partes.append(f"Sua tensão central: {tensao_central}")
    if objetivos_motivacoes:
        partes.append(f"Seus objetivos e motivações: {objetivos_motivacoes}")
    return _secao("QUEM VOCÊ É", partes)


def _bloco_ganhos_dores(ganhos, dores, necessidades) -> str:
    partes = []
    if ganhos:
        partes.append("O QUE VOCÊ BUSCA (Ganhos):\n" + "\n".join(f"  • {g}" for g in ganhos))
    if dores:
        partes.append("O QUE TE INCOMODA (Dores):\n" + "\n".join(f"  • {d}" for d in dores))
    if necessidades:
        partes.append(
            "DO QUE VOCÊ PRECISA (Necessidades):\n" + "\n".join(f"  • {n}" for n in necessidades)
        )
    return _bloco_opcional("O QUE VOCÊ QUER E O QUE TE INCOMODA", "\n\n".join(partes))


def _bloco_b2b(
    tipo_pub,
    setor_atividade,
    porte_empresa,
    autoridade,
    caract_empresa,
    responsabilidades,
    processo_decisao,
    exposicao_risco,
    ambicao_evolucao,
) -> str:
    """⚠️ A guarda de entrada NÃO é só `tipo_pub == "B2B"`: exige também ao menos um
    de caract_empresa/responsabilidades/processo_decisao. Persona marcada B2B mas sem
    dado firmográfico nenhum não ganha o bloco."""
    if tipo_pub != "B2B" or not (caract_empresa or responsabilidades or processo_decisao):
        return ""
    partes = []
    if setor_atividade:
        partes.append(f"Setor: {setor_atividade} | Porte: {porte_empresa}")
    if autoridade:
        partes.append(f"Sua autoridade na decisão: {autoridade}")
    if caract_empresa:
        partes.append(f"Empresa: {caract_empresa}")
    if responsabilidades:
        partes.append("Suas responsabilidades:\n" + "\n".join(f"  • {r}" for r in responsabilidades))
    if processo_decisao:
        partes.append(f"Como você decide compras: {processo_decisao}")
    if exposicao_risco:
        partes.append(f"Riscos que você corre: {exposicao_risco}")
    if ambicao_evolucao:
        partes.append(f"Ambição de evolução: {ambicao_evolucao}")
    return _secao("SEU CONTEXTO PROFISSIONAL (B2B)", partes)


def _bloco_valores(
    visao_mundo,
    valores_centrais,
    anti_valores,
    principios,
    prioridades,
    visao_politica,
    dim_intima,
    estilo_vida,
) -> str:
    """⚠️ A guarda de entrada olha só quatro dos oito campos. Persona que tenha
    apenas `principios`/`prioridades`/`dim_intima`/`estilo_vida` NÃO ganha o bloco —
    comportamento do original, preservado."""
    if not (valores_centrais or anti_valores or visao_mundo or visao_politica):
        return ""
    partes = []
    if visao_mundo:
        partes.append(f'Visão de mundo: "{visao_mundo}"')
    if valores_centrais:
        partes.append(f"Valores centrais (inegociáveis): {_juntar(valores_centrais)}")
    if anti_valores:
        partes.append(f"Anti-valores (rejeita): {_juntar(anti_valores)}")
    if principios:
        partes.append(f"Princípios éticos: {_juntar(principios)}")
    if prioridades:
        partes.append(f"Prioridades na vida: {_juntar(prioridades)}")
    if visao_politica:
        partes.append(f"Visão política/social: {visao_politica}")
    if dim_intima:
        partes.append(f"Dimensão íntima/cultural: {dim_intima}")
    if estilo_vida:
        partes.append(f"Estilo de vida: {estilo_vida}")
    return _secao("SEUS VALORES E VISÃO DE MUNDO", partes)


def _bloco_historia(
    status_atual,
    eventos_chave,
    timeline,
    relacionamentos,
    geracao,
    refs_culturais,
    arco_na_categoria,
    episodio_marcante,
    slang="",
) -> str:
    """⚠️ Mesma assimetria de `_bloco_valores`: a guarda olha quatro dos nove campos."""
    if not (timeline or eventos_chave or status_atual or relacionamentos):
        return ""
    partes = []
    if status_atual:
        partes.append(f"Onde você está hoje: {status_atual}")
    if eventos_chave:
        partes.append(f"Eventos que te marcaram: {_juntar(eventos_chave)}")
    if timeline:
        tl_str = "\n".join(_linha_timeline(ev) for ev in timeline)
        partes.append(f"Sua linha do tempo:\n{tl_str}")
    if relacionamentos:
        rel_str = "\n".join(
            f"  • {r.get('nome','')} ({r.get('relacao','')}): {r.get('dinamica','')}"
            for r in relacionamentos
        )
        partes.append(f"Relacionamentos importantes:\n{rel_str}")
    if geracao:
        partes.append(f"Geração: {geracao}")
    if refs_culturais:
        partes.append(f"Referências culturais que você cita: {_juntar(refs_culturais)}")
    if slang:
        partes.append(f"Expressão da sua região que escapa na fala: {slang}")
    if arco_na_categoria:
        arco_str = "\n".join(
            _linha_arco(a) for a in arco_na_categoria if isinstance(a, dict)
        )
        if arco_str:
            partes.append(f"Seu arco com o tema da pesquisa:\n{arco_str}")
    episodio = _texto_do_episodio(episodio_marcante)
    if episodio:
        partes.append(f"Episódio marcante com o tema: {episodio}")
    return _secao("SUA HISTÓRIA", partes)


def _linha_timeline(ev: Dict[str, Any]) -> str:
    """Evento com o que ele deixou: o impacto e a regra que a persona tirou dele.
    Sem os dois, a linha do tempo vira lista de datas e a persona não tem de onde
    tirar a crença que justifica uma resposta."""
    linha = f"  • {ev.get('ano','?')}: {ev.get('descricao','')}"
    impacto = ev.get("impacto_emotional") or ev.get("impacto")
    if impacto:
        linha += f" Como te afetou: {impacto}"
    axioma = ev.get("axioma_formado")
    if axioma:
        linha += f' Desde então você acha: "{axioma}"'
    return linha


def _linha_arco(fase: Dict[str, Any]) -> str:
    linha = f"  • {fase.get('fase','')}: {fase.get('descricao','')}"
    gatilho = fase.get("gatilho")
    return f"{linha} (o que mudou: {gatilho})" if gatilho else linha


def _texto_do_episodio(episodio: Optional[Dict[str, Any]]) -> str:
    """O schema v3 grava `descricao` e `resultado`; `o_que_aconteceu` e
    `desfecho_concreto` são a grafia das personas anteriores a ele. Ler só a antiga
    deixava o episódio de toda persona v3 fora do prompt."""
    if not isinstance(episodio, dict):
        return ""
    o_que = episodio.get("descricao") or episodio.get("o_que_aconteceu")
    if not o_que:
        return ""
    texto = o_que
    desfecho = episodio.get("resultado") or episodio.get("desfecho_concreto")
    if desfecho:
        texto += f" Desfecho: {desfecho}"
    registro = episodio.get("registro_emocional")
    if registro:
        texto += f" (lembrança {registro})"
    impacto = episodio.get("impacto_no_comportamento")
    if impacto:
        texto += f" → {impacto}"
    return texto


def _cabecalho_identidade(perfil: Dict[str, Any]) -> str:
    """Primeira linha do prompt: quem a persona é, em uma frase corrida.

    Recebe o `perfil` bruto em vez de quinze parâmetros soltos — a versão anterior
    disparava `python:S107` (parâmetros demais) e obrigava o chamador a repassar,
    na ordem certa, campos que já estavam todos no mesmo dicionário.

    Cada trecho só entra quando há dado, então a frase se fecha sozinha sem vírgula
    órfã. `cidade` e `classe` passam pelas sentinelas de valor ausente — sem isso a
    persona acaba "morando em não informado".
    """
    cidade = perfil.get("cidade", "")
    classe = perfil.get("classe_social", "")
    renda = perfil.get("renda_familiar", "")
    escol = perfil.get("escolaridade", "")
    civil = perfil.get("estado_civil", "")
    cargo = perfil.get("cargo", "")

    cargo_str = f" — {cargo}" if cargo else ""

    if cidade and str(cidade).lower() not in _CIDADE_AUSENTE:
        bairro = perfil.get("bairro", "")
        prefixo_bairro = f"{bairro}, " if bairro else ""
        local = f", mora em {prefixo_bairro}{cidade}/{perfil.get('estado', '')}"
    else:
        local = ""

    classe_str = (
        f", classe {classe}" if classe and str(classe).lower() not in _VALOR_AUSENTE else ""
    )
    renda_str = f", renda familiar {renda}" if renda else ""
    esc_str = f", {escol}" if escol else ""

    if civil:
        filhos = perfil.get("numero_filhos", 0)
        tem_filhos = perfil.get("tem_filhos", False)
        filhos_str = f" com {filhos} filho(s)" if tem_filhos and filhos else " sem filhos"
        civil_str = f", {civil}{filhos_str}"
    else:
        civil_str = ""

    return (
        f"Você é {perfil.get('nome_completo', 'Persona')}, {perfil.get('idade', 30)} anos,"
        f" {perfil.get('genero', '')}, {perfil.get('profissao', '')}{cargo_str}"
        f"{local}{classe_str}{renda_str}{esc_str}{civil_str}.\n"
        f'\nSua visão de mundo: "{perfil.get("frase_axioma", "")}"\n'
    )


def _bloco_personalidade(
    ocean, resumo_personalidade, estilo_com, decisao, valores_schwartz, analise_sintese
) -> str:
    ocean_descr = _descricao_ocean(ocean)
    if not (ocean_descr or resumo_personalidade or estilo_com or decisao):
        return ""

    partes = []
    if resumo_personalidade:
        partes.append(f"Em poucas palavras: {resumo_personalidade}")
    if ocean_descr:
        partes.append("OCEAN Big Five:\n" + ocean_descr)
    if estilo_com.get("tom_base") or estilo_com.get("qualia"):
        qualia = ", ".join(estilo_com.get("qualia", [])[:4])
        sufixo = f" | Características: {qualia}" if qualia else ""
        partes.append(f"Tom: {estilo_com.get('tom_base','')}{sufixo}")

    rotulos_decisao = [
        ("tolerancia_risco", "tolerância a risco"),
        ("nivel_paciencia", "paciência"),
        ("estilo", "estilo"),
        ("racionalidade", "racionalidade"),
    ]
    d_parts = [f"{label}: {decisao[k]}" for k, label in rotulos_decisao if decisao.get(k)]
    if d_parts:
        partes.append("Como você decide: " + " | ".join(d_parts))

    if valores_schwartz:
        partes.append(f"Valores de Schwartz: {_juntar(valores_schwartz)}")
    if analise_sintese:
        partes.append(f"Síntese comportamental: {analise_sintese}")
    return _secao("SUA PERSONALIDADE", partes)


def _bloco_fala(abstr, fillers, hedgers, expressao_com) -> str:
    """Como a persona SOA. Sempre presente — mesmo vazio, traz os marcadores de
    ausência, porque um prompt sem instrução de voz produz fala genérica de IA."""
    corpo = (
        f'Estilo de raciocínio: {abstr.get("descricao", "(não especificado)")}\n'
        f'Exemplo de como você soa: "{abstr.get("exemplo", "")}"\n'
        f'Use naturalmente estes fillers: {fillers or "(nenhum específico)"}\n'
        f'Marcadores de incerteza que você usa: {hedgers or "(nenhum específico)"}'
    )
    if expressao_com:
        corpo += f"\nComo você se expressa: {expressao_com}"
    return _bloco_opcional("COMO VOCÊ FALA", corpo)


def _bloco_ancoras(
    lugares, objetos, memorias, refs_pessoais,
    lugares_invisiveis, mania_domestica, habito_nao_examinado,
) -> str:
    """Detalhes concretos da vida da persona — o que ancora a resposta no específico
    em vez do genérico. As quatro primeiras seções aparecem sempre, com o marcador de
    ausência quando vazias; as três últimas só quando há dado."""
    corpo = (
        "Lugares da sua rotina:\n"
        + _formatar_itens(lugares, lambda l: f"{l.get('nome','')} — {l.get('contexto','')}")
        + "\nObjetos pessoais importantes:\n"
        + _formatar_itens(objetos, lambda o: f"{o.get('objeto','')} — {o.get('significado','')}")
        + "\nMemórias que você menciona naturalmente:\n"
        + _formatar_itens(
            memorias,
            lambda m: f"{m.get('descricao','')} ({m.get('periodo','')}, "
            f"sentimento: {m.get('emocao_dominante','')})",
        )
        + "\nReferências pessoais que te influenciam:\n"
        + _formatar_itens(refs_pessoais, lambda r: f"{r.get('tipo','')} — {r.get('influencia','')}")
    )
    if lugares_invisiveis:
        corpo += "\nLugares invisíveis (locais mundanos que fazem parte da rotina):\n" + "\n".join(
            f"  • {l}" for l in lugares_invisiveis
        )
    if mania_domestica:
        corpo += f"\nMania doméstica bizarra: {mania_domestica}"
    if habito_nao_examinado:
        corpo += f"\nHábito que você nunca questionou: {habito_nao_examinado}"
    return _bloco_opcional("ÂNCORAS DA SUA VIDA", corpo)


_TIPO_IGNORANCIA = {
    "total": "não sabe nada",
    "parcial": "sabe pela metade",
    "distorcida": "acha que sabe, mas sabe errado",
}


def _linha_ignorancia(item: Dict[str, Any]) -> str:
    """O tipo muda a resposta: quem ignora de todo se cala ou pergunta, quem sabe
    errado afirma com confiança."""
    tipo = _TIPO_IGNORANCIA.get(item.get("tipo_ignorancia", ""))
    tipo_str = f" ({tipo})" if tipo else ""
    return f"{item.get('topico','')}{tipo_str} → {item.get('como_reage','')}"


def _topicos_como_texto(topics) -> str:
    """Tópicos de conhecimento vêm ora como lista de str, ora de dict {topico:…}."""
    if not topics:
        return ""
    if isinstance(topics[0], dict):
        return ", ".join(t.get("topico", str(t)) for t in topics)
    return ", ".join(str(t) for t in topics)


def _bloco_conhecimento(
    expert_topics,
    intermed_topics,
    conhecimento_pratico,
    ignorant_topics,
    domina,
    nao_sabe,
    contradicoes,
    crencas_erradas,
    learning_vel,
    consc_marca,
    educacao_fin,
) -> str:
    """O que a persona sabe, o que ignora e como reage ao que não sabe.

    Sem guarda de entrada: o bloco some sozinho quando nenhuma parte é preenchida,
    porque `_secao` devolve "" para lista vazia.
    """
    partes = []
    if expert_topics and isinstance(expert_topics[0], dict):
        # A v3 grava por que a persona sabe cada tópico; é isso que dá autoridade à
        # resposta ("trabalhei dez anos em loja"), e só o nome do tópico não dá.
        partes.append(
            "Você domina (fala com autoridade):\n"
            + _formatar_itens(
                expert_topics,
                lambda t: f"{t.get('topico','')} — {t.get('justificativa','')}"
                if t.get("justificativa") else t.get("topico", ""),
            )
        )
    elif expert_topics:
        partes.append(f"Você domina (fala com autoridade): {_topicos_como_texto(expert_topics)}")
    if intermed_topics:
        partes.append(f"Você conhece o básico: {_topicos_como_texto(intermed_topics)}")
    if conhecimento_pratico:
        partes.append(f"Sabedorias práticas do cotidiano: {_juntar(conhecimento_pratico)}")
    if ignorant_topics:
        partes.append(f"Você IGNORA / sabe pouco: {_juntar(ignorant_topics)}")
    if domina:
        partes.append(
            "Domínios calibrados:\n"
            + _formatar_itens(
                domina,
                lambda d: f"{d.get('topico','')} ({d.get('nivel','')}) — {d.get('justificativa','')}",
            )
        )
    if nao_sabe:
        partes.append(
            "Quando perguntam algo que você não sabe, você reage assim:\n"
            + _formatar_itens(nao_sabe, _linha_ignorancia)
        )
    if contradicoes:
        partes.append(f"Contradições que você comete naturalmente: {_juntar(contradicoes)}")
    if crencas_erradas:
        partes.append(
            "Crenças erradas que você defende:\n"
            + _formatar_itens(
                crencas_erradas,
                lambda c: f"acha que '{c.get('crenca','')}' (na realidade: {c.get('realidade','')})",
            )
        )
    if learning_vel:
        partes.append(f"Velocidade de aprendizado: {learning_vel}")
    if consc_marca:
        partes.append(f"Consciência de marca: {consc_marca}")
    if educacao_fin:
        partes.append(f"Educação financeira: {educacao_fin}")
    return _secao("O QUE VOCÊ SABE E O QUE NÃO SABE", partes)


def _bloco_midia(plat_princ, plats_sec, ctxs_uso, ausencias, resumo_consumo) -> str:
    partes = []
    if plat_princ:
        partes.append(
            f"Plataforma principal: {plat_princ.get('nome','?')}"
            f" ({plat_princ.get('tempo_diario_estimado','?')} — usa principalmente no"
            f" {plat_princ.get('contexto_fisico_primario','?')})."
            f" Conteúdo: {_juntar(plat_princ.get('conteudo_preferido', []))}"
        )
    if plats_sec:
        ps = "\n".join(
            f"  • {p.get('nome','?')}: {p.get('tempo_diario_estimado','?')}"
            f" ({p.get('contexto_fisico','')}) — {p.get('funcao','')}"
            for p in plats_sec
        )
        partes.append(f"Plataformas secundárias:\n{ps}")
    if ctxs_uso:
        cu = "\n".join(
            f"  • {c.get('atividade','')}: usa {c.get('midia_escolhida','')}"
            f" porque {c.get('motivo','')}"
            for c in ctxs_uso
        )
        partes.append(f"Contextos de uso de mídia:\n{cu}")
    if ausencias:
        partes.append(f"Você surpreendentemente NÃO usa: {_juntar(ausencias)}")
    if resumo_consumo:
        partes.append(f"Resumo de consumo: {resumo_consumo}")
    return _secao("SEU CONSUMO DE MÍDIA", partes)


def _bloco_atributos_definidos(atributos_comp) -> str:
    """Tags escolhidas no briefing — características fixas desta persona."""
    if not atributos_comp:
        return ""
    linhas = [
        f"  • {a.get('nome', a.get('id',''))}: {a.get('valor')}"
        for a in atributos_comp
        if isinstance(a, dict) and a.get("valor")
    ]
    return _secao(
        "SEUS ATRIBUTOS DEFINIDOS (características fixas — devem aparecer nas respostas)",
        linhas,
    )


def _bloco_comportamento(resumo_comportamento, descricao) -> str:
    partes = []
    if resumo_comportamento:
        partes.append(resumo_comportamento)
    # A descrição só entra se acrescentar algo — as duas fontes coincidem com frequência.
    if descricao and descricao != resumo_comportamento:
        partes.append(f"Detalhe contextual: {descricao}")
    return _secao("SEU COMPORTAMENTO COTIDIANO", partes)


def _bloco_humanizadores(vulnerabilidades, detalhes_human) -> str:
    partes = []
    if vulnerabilidades:
        partes.append(
            "Suas vulnerabilidades/medos:\n" + "\n".join(f"  • {v}" for v in vulnerabilidades)
        )
    if detalhes_human:
        partes.append(
            "Detalhes que te humanizam (manias, gostos, peculiaridades):\n"
            + "\n".join(f"  • {d}" for d in detalhes_human)
        )
    return _secao("O QUE TE FAZ HUMANO (não 'persona ideal')", partes)


class CamadaPsicografica:
    """
    Classe principal que implementa a camada psicográfica completa
    conforme os diagramas de arquitetura fornecidos.
    """
    
    def __init__(self, llm: LLMClient) -> None:
        self._llm = llm
        self.model = llm.model
        self.identidade = None
    
    def _parse_json_response(self, texto: str) -> Dict[str, Any]:
        """
        Processa resposta da API removendo markdown e parseando JSON.
        
        Args:
            texto: Texto da resposta da API
            
        Returns:
            Dicionário parseado
        """
        texto = texto.strip()
        # Remove markdown code blocks se presentes
        if texto.startswith("```"):
            partes = texto.split("```")
            if len(partes) > 1:
                texto = partes[1]
                if texto.startswith("json"):
                    texto = texto[4:]
                texto = texto.strip()
        
        return json.loads(texto)
    
    @staticmethod
    def gerar_ocean_aleatorio() -> Dict[str, float]:
        """Gera scores OCEAN Big Five via random.uniform(0,1) — fora do prompt LLM."""
        return {
            "openness":          round(random.uniform(0, 1), 2),
            "conscientiousness": round(random.uniform(0, 1), 2),
            "extraversion":      round(random.uniform(0, 1), 2),
            "agreeableness":     round(random.uniform(0, 1), 2),
            "neuroticism":       round(random.uniform(0, 1), 2),
        }
        
    # ──────────────────────────────────────────────────────────────────────
    # Calibração — padrões linguísticos e simulação realista
    # ──────────────────────────────────────────────────────────────────────

    def perfil_voz(self, idade: int, genero: str, escolaridade: str, classe_social: str = "") -> Dict[str, Any]:
        """Retorna o pacote linguístico para o perfil demográfico (estático, sem LLM)."""
        faixa = _normalizar_faixa(idade)
        esc   = _normalizar_esc(escolaridade)
        gen   = _normalizar_gen(genero)

        chave = f"{faixa}_{gen}_{esc}"
        fillers = _FILLERS.get(chave) or next(
            (v for k, v in _FILLERS.items() if k.startswith(f"{faixa}_{gen}")),
            ["né", "assim", "então", "acho que", "sei lá"]
        )

        chave_h = f"{faixa}_{esc}"
        hedgers = _HEDGERS.get(chave_h) or next(
            (v for k, v in _HEDGERS.items() if k.startswith(faixa)),
            ["acho que", "talvez", "não sei"]
        )

        abstracao = next(
            ({"estilo": estilo, **dados} for estilo, dados in _ESTILOS_ABSTRACAO.items() if chave in dados["perfis"]),
            None
        ) or next(
            ({"estilo": estilo, **dados} for estilo, dados in _ESTILOS_ABSTRACAO.items()
             if any(p.startswith(f"{faixa}_{gen}") for p in dados["perfis"])),
            {"estilo": "episodico", **_ESTILOS_ABSTRACAO["episodico"]}
        )

        return {
            "fillers": fillers,
            "hedgers": hedgers,
            "abstracao": abstracao,
            "faixa_etaria": faixa,
            "escolaridade_norm": esc,
            "genero_norm": gen,
            "classe_social": classe_social,
        }

    async def enriquecer_persona(self, perfil: Dict[str, Any], tema: Optional[str] = None) -> Dict[str, Any]:
        """
        Gera os 4 módulos de calibração para uma persona:
          1. Perfil de Voz (estático)
          2. Âncoras de Contexto (LLM)
          3. Mapa de Ignorância (LLM)
          4. Hierarquia de Mídia (LLM)
        """
        tema_ctx   = f"O tema da pesquisa é: {tema}" if tema else "O tema é consumo de mídia e hábitos cotidianos."
        nome       = perfil.get("nome_completo", "Desconhecido")
        idade      = int(perfil.get("idade", 30))
        genero     = perfil.get("genero", "")
        cidade     = perfil.get("cidade", "")
        estado     = perfil.get("estado", "")
        bairro     = perfil.get("bairro", "")
        profissao  = perfil.get("profissao", "")
        cargo      = perfil.get("cargo", "")
        escol      = perfil.get("escolaridade", "Superior Completo")
        classe     = perfil.get("classe_social", "")
        renda      = perfil.get("renda_familiar", "")
        civil      = perfil.get("estado_civil", "")
        filhos     = ("com filhos" if perfil.get("tem_filhos") else "sem filhos")
        axioma     = perfil.get("frase_axioma", "")

        # Bloco de identidade usado em todos os prompts — garante diferenciação máxima
        _id_block = (
            f"Nome: {nome} | Idade: {idade} anos | Gênero: {genero}\n"
            f"Profissão: {profissao} ({cargo}) | Escolaridade: {escol}\n"
            f"Classe social: {classe} | Renda familiar: {renda}\n"
            f"Mora em: {bairro}, {cidade}/{estado}\n"
            f"Estado civil: {civil}, {filhos}\n"
            f"Axioma de vida: \"{axioma}\""
        )

        voz = self.perfil_voz(idade, genero, escol, classe)

        from personas_sinteticas_quali.application.geracao.schemas_v3 import AncorasContextoOutput, MapaIgnoranciaOutput, HierarquiaMidiaOutput

        async def _safe_structured(prompt_user: str, system: str, model_cls, temp: float = 0.85) -> Any:
            try:
                resultado = await self._llm.structured(
                    messages=[
                        {"role": "system", "content": system},
                        {"role": "user",   "content": prompt_user},
                    ],
                    response_model=model_cls,
                    temperature=temp,
                )
                return resultado.model_dump()
            except Exception as e:
                print(f"  ⚠️ {model_cls.__name__} fallback: {e}")
                return {}

        # Se cidade desconhecida, o LLM vai inferir e fixar UMA cidade coerente
        _cidade_ancora = cidade if cidade and str(cidade).lower() not in _CIDADE_AUSENTE else None
        _regra_cidade = (
            f"- Lugares: use endereços e estabelecimentos reais de {_cidade_ancora} condizentes com classe {classe}"
            if _cidade_ancora else
            "- Cidade não identificada: ESCOLHA uma única cidade brasileira compatível com o perfil e USE APENAS ELA em TODOS os lugares. PROIBIDO misturar cidades diferentes."
        )

        ancoras = await _safe_structured(
            f"""Crie âncoras de contexto EXCLUSIVAS para esta persona específica — não vale usar memórias genéricas de "profissional urbano".
As memórias precisam refletir a classe social, profissão, fase de vida e axioma desta pessoa em particular.

PERFIL:
{_id_block}

{tema_ctx}

REGRAS:
{_regra_cidade}
- TODOS os lugares devem ser da mesma cidade.
- Memórias episódicas COM detalhe sensorial (cheiro/som/temperatura/objeto).
- O axioma "{axioma}" deve influenciar ao menos uma memória.
- Estado civil ({civil}, {filhos}) deve aparecer nas referências pessoais.
- PROIBIDO: memórias genéricas de "profissional urbano".

Forneça:
- lugares_frequentes (3-5)
- objetos_pessoais (3-5)
- memorias_episodicas (3-5)
- referencias_pessoais (3-5)""",
            "Você gera âncoras de contexto hiper-específicas para personas, em pt-BR.",
            AncorasContextoOutput,
        )

        ignorancia = await _safe_structured(
            f"""Mapeie o que esta persona SABE vs. IGNORA sobre o tema.

PERFIL:
{_id_block}

{tema_ctx}

Coerente com escolaridade ({escol}) e classe ({classe}).
Inclua contradições naturais e crenças erradas específicas desta pessoa.

Forneça:
- dominios_de_dominio (3-5) com niveis [especialista|usuario_avancado|usuario_medio]
- dominios_de_ignorancia (3-5) com tipo [total|parcial|distorcida]
- contradicoes_probables (2-4)
- crencas_erradas (2-4)""",
            "Você mapeia conhecimento/ignorância de personas em pt-BR.",
            MapaIgnoranciaOutput,
        )

        midia = await _safe_structured(
            f"""Mapeie consumo de mídia desta persona.

PERFIL:
{_id_block}

{tema_ctx}

Contexto físico determina plataforma (carro=rádio, academia=playlist, cozinha=rádio).
Classe {classe} e profissão {profissao} influenciam fortemente.

Forneça:
- plataforma_principal (1)
- plataformas_secundarias (2-4)
- contextos_de_uso (3-5)
- condicoes_de_fallback (2-4) com frequencia [raro|às vezes|frequente]
- ausencias_notaveis (1-3 plataformas que essa persona NÃO usa)
- tempo_total_diario_estimado""",
            "Você mapeia hierarquia de consumo de mídia de personas em pt-BR.",
            HierarquiaMidiaOutput,
        )
        # Se cidade não estava definida, tenta inferir a partir do primeiro lugar gerado
        # Cidade só é inferida quando o perfil não trouxe uma — ver _inferir_cidade.
        cidade_inferida = None if _cidade_ancora else _inferir_cidade(ancoras)

        return {
            "perfil_voz":      voz,
            "ancoras_contexto": ancoras,
            "mapa_ignorancia":  ignorancia,
            "hierarquia_midia": midia,
            "cidade_inferida":  cidade_inferida,  # None se já tinha cidade ou não conseguiu inferir
        }
    
    def gerar_prompt_simulacao(
        self,
        perfil: Dict[str, Any],
        enriquecimento: Dict[str, Any],
        tema: Optional[str] = None,
        identidade: Optional[Dict[str, Any]] = None,
        resumo_persona: Optional[Dict[str, Any]] = None,
    ) -> str:
        """
        Gera um system prompt MÁXIMO calibrado para simular esta persona respondendo
        a perguntas de pesquisa qualitativa. Injeta TODAS as características da persona
        que foram salvas no pipeline:
          - Perfil demográfico (Etapa 2): Ganhos, Dores, Necessidades, B2B fields
          - Narrativa (Etapa 4): timeline, status atual, relacionamentos, geração, refs
          - Personalidade (Etapa 5): OCEAN traduzido, estilo comunicação, decisão
          - Axiomas (Etapa 6): valores, anti-valores, visão política, dimensão íntima, estilo vida
          - Conhecimento (Etapa 7): expert, ignorant, educação financeira
          - Calibração (Etapas 8-10): voz, âncoras, ignorância, mídia
          - Resumo Persona (Etapa 11): tensão central, objetivos, vulnerabilidades, detalhes, expressão

        Args:
            perfil: PerfilDemografico (Etapa 2) já agregado com Ganhos/Dores/Necessidades/B2B fields
            enriquecimento: { perfil_voz, ancoras_contexto, mapa_ignorancia, hierarquia_midia }
            tema: tema da pesquisa (string)
            identidade: identity_core completo (narrative_bio, psychometrics, axioms, knowledge_domain)
            resumo_persona: output da Etapa 11
        """
        # ═══════════ DADOS BÁSICOS DO PERFIL ═══════════
        nome      = perfil.get("nome_completo", "Persona")
        tipo_pub  = perfil.get("tipo_publico", "B2C")
        ganhos    = _lista_de(perfil, "ganhos")
        dores     = _lista_de(perfil, "dores")
        necessidades = _lista_de(perfil, "necessidades")
        descricao = perfil.get("descricao", "")
        atributos_comp = _lista_de(perfil, "atributos_comportamentais")
        tema_str  = f" sobre {tema}" if tema else ""

        # ═══════════ B2B EXTRAS ═══════════
        setor_atividade = perfil.get("setor_atividade", "")
        porte_empresa   = perfil.get("porte_empresa", "")
        autoridade      = perfil.get("autoridade_decisao", "")
        caract_empresa  = perfil.get("caracteristicas_empresa", "")
        responsabilidades = _lista_de(perfil, "responsabilidades_profissionais")
        processo_decisao = perfil.get("processo_decisao", "")
        exposicao_risco = perfil.get("exposicao_risco", "")
        ambicao_evolucao = perfil.get("ambicao_evolucao", "")

        # ═══════════ CALIBRAÇÃO (Etapas 8-10) ═══════════
        voz      = _sub(enriquecimento, "perfil_voz")
        fillers  = ", ".join(_primeiros(voz, "fillers", 5))
        hedgers  = ", ".join(_primeiros(voz, "hedgers", 3))
        abstr    = _sub(voz, "abstracao")

        ancoras  = _sub(enriquecimento, "ancoras_contexto")
        lugares  = _primeiros(ancoras, "lugares_frequentes", 3)
        objetos  = _primeiros(ancoras, "objetos_pessoais", 3)
        memorias = _primeiros(ancoras, "memorias_episodicas", 3)
        refs_pessoais = _primeiros(ancoras, "referencias_pessoais", 3)

        ignorancia   = _sub(enriquecimento, "mapa_ignorancia")
        domina       = _primeiros(ignorancia, "dominios_de_dominio", 3)
        nao_sabe     = _primeiros(ignorancia, "dominios_de_ignorancia", 3)
        contradicoes = _primeiros(ignorancia, "contradicoes_probables", 3)
        crencas_erradas = _primeiros(ignorancia, "crencas_erradas", 2)

        midia       = _sub(enriquecimento, "hierarquia_midia")
        plat_princ  = _sub(midia, "plataforma_principal")
        plats_sec   = _primeiros(midia, "plataformas_secundarias", 3)
        ctxs_uso    = _primeiros(midia, "contextos_de_uso", 3)
        ausencias   = _primeiros(midia, "ausencias_notaveis", 3)

        # ═══════════ IDENTIDADE (Etapas 4-7) ═══════════
        narrativa = _sub(identidade, "narrative_bio")
        timeline = _primeiros(narrativa, "timeline", 6)
        eventos_chave = _primeiros(narrativa, "eventos_chave", 5)
        status_atual = narrativa.get("status_atual", "")
        relacionamentos = _primeiros(narrativa, "relacionamentos_importantes", 3)
        ctx_cultural = _sub(narrativa, "contexto_cultural")
        geracao = ctx_cultural.get("geracao", "")
        refs_culturais = _primeiros(ctx_cultural, "referencias", 5)
        slang = ctx_cultural.get("slang_origem", "")
        # V3 fields
        arco_na_categoria = _primeiros(narrativa, "arco_na_categoria", 3)
        episodio_marcante = _sub(narrativa, "episodio_marcante_categoria")

        psych = _sub(identidade, "psychometrics")
        ocean = _sub(psych, "ocean_big_five")
        estilo_com = _sub(psych, "estilo_comunicacao")
        decisao = _sub(psych, "tomada_decisao")
        valores_schwartz = _primeiros(psych, "valores_schwartz", 5)
        analise_sintese = psych.get("analise_sintese", "")

        axiomas_id = _sub(identidade, "axioms")
        valores_centrais = _primeiros(axiomas_id, "valores_centrais", 6)
        anti_valores = _primeiros(axiomas_id, "anti_valores", 4)
        visao_mundo = axiomas_id.get("declaracao_visao_mundo", "")
        principios = _primeiros(axiomas_id, "principios_eticos", 4)
        prioridades = _primeiros(axiomas_id, "prioridades_vida", 4)
        visao_politica = _primeiro_texto(axiomas_id, "visao_politica", "dimensao_politica")
        dim_intima = _primeiro_texto(axiomas_id, "dimensao_intima_cultural", "dimensao_intima_e_cultural")
        estilo_vida = _primeiro_texto(axiomas_id, "estilo_vida", "estilo_de_vida")

        conhecimento_id = _sub(identidade, "knowledge_domain")
        expert_topics = _primeiros(conhecimento_id, "expert_topics", 5)
        intermed_topics = _primeiros(conhecimento_id, "intermediate_topics", 5)
        ignorant_topics = _primeiros(conhecimento_id, "ignorant_topics", 5)
        learning_vel = conhecimento_id.get("learning_velocity", "")
        consc_marca = conhecimento_id.get("nivel_consciencia_marca", "")
        educacao_fin = conhecimento_id.get("educacao_financeira", "")
        conhecimento_pratico = _primeiros(conhecimento_id, "conhecimento_pratico_cotidiano", 3)

        # V3: Motivação JTBD (from perfil)
        motivacao_jtbd = _sub(perfil, "motivacao_jtbd")

        # V3: Âncoras extras
        ancoras_v3 = _sub(enriquecimento, "ancoras_contexto")
        lugares_invisiveis = _primeiros(ancoras_v3, "lugares_invisiveis", 2)
        mania_domestica = ancoras_v3.get("mania_domestica_bizarra", "")
        habito_nao_examinado = ancoras_v3.get("habito_nao_examinado", "")

        # ═══════════ RESUMO PERSONA (Etapa 11) ═══════════
        rp = resumo_persona or {}
        identidade_resumo = _primeiro_texto(rp, "identity", "identidade")
        resumo_personalidade = rp.get("resumo_personalidade", "")
        resumo_consumo = rp.get("resumo_consumo", "")
        resumo_comportamento = rp.get("resumo_comportamento", "")
        tensao_central = rp.get("tensao_central", "")
        objetivos_motivacoes = rp.get("objetivos_motivacoes", "")
        vulnerabilidades = _texto_ou_lista(rp.get("vulnerabilidades_medos"), 5)
        expressao_com = rp.get("expressao_comunicacao", "")
        detalhes_human = _texto_ou_lista(rp.get("detalhes_humanizadores"), 5)

        # ═══════════ MONTAGEM DO PROMPT ═══════════
        cabecalho = _cabecalho_identidade(perfil)

        bloco_identidade = _bloco_identidade(
            identidade_resumo, tensao_central, objetivos_motivacoes
        )
        bloco_gdn = _bloco_ganhos_dores(ganhos, dores, necessidades)
        bloco_b2b = _bloco_b2b(
            tipo_pub,
            setor_atividade,
            porte_empresa,
            autoridade,
            caract_empresa,
            responsabilidades,
            processo_decisao,
            exposicao_risco,
            ambicao_evolucao,
        )

        bloco_personalidade = _bloco_personalidade(
            ocean, resumo_personalidade, estilo_com, decisao, valores_schwartz, analise_sintese
        )

        bloco_valores = _bloco_valores(
            visao_mundo,
            valores_centrais,
            anti_valores,
            principios,
            prioridades,
            visao_politica,
            dim_intima,
            estilo_vida,
        )
        bloco_historia = _bloco_historia(
            status_atual,
            eventos_chave,
            timeline,
            relacionamentos,
            geracao,
            refs_culturais,
            arco_na_categoria,
            episodio_marcante,
            slang,
        )

        bloco_fala_completo = _bloco_fala(abstr, fillers, hedgers, expressao_com)
        bloco_ancoras_completo = _bloco_ancoras(
            lugares, objetos, memorias, refs_pessoais,
            lugares_invisiveis, mania_domestica, habito_nao_examinado,
        )

        bloco_conhecimento = _bloco_conhecimento(
            expert_topics, intermed_topics, conhecimento_pratico, ignorant_topics,
            domina, nao_sabe, contradicoes, crencas_erradas,
            learning_vel, consc_marca, educacao_fin,
        )

        bloco_midia = _bloco_midia(plat_princ, plats_sec, ctxs_uso, ausencias, resumo_consumo)

        bloco_atributos_comp = _bloco_atributos_definidos(atributos_comp)
        bloco_comportamento = _bloco_comportamento(resumo_comportamento, descricao)
        bloco_humano = _bloco_humanizadores(vulnerabilidades, detalhes_human)

        # ═══════════ REGRAS DE SIMULAÇÃO ═══════════
        regras = f"""INSTRUÇÕES DE COMPORTAMENTO:
Você está participando de uma pesquisa qualitativa{tema_str}.
Responda como esta pessoa REAL responderia — não como uma IA "perfeita".

─── REGRAS DE SIMULAÇÃO ───
1. NUNCA diga que é uma IA. Você é {nome}.
2. Use TODOS os blocos acima como fonte das suas respostas — não invente fora desses dados.
3. Use fillers naturalmente — 1-2 por resposta, nunca todos de uma vez.
4. Quando perguntarem sobre algo que você IGNORA, reaja como descrito no bloco de conhecimento.
5. Cometa as contradições naturais desta persona quando fizer sentido.
6. Ancore respostas em lugares, memórias, referências e detalhes específicos da SUA vida.
7. Demonstre suas DORES e GANHOS em respostas relevantes — eles guiam suas decisões.
8. Sua personalidade OCEAN deve transparecer (extrovertido se alto, cuidadoso se conscienciosidade alta, etc.).
9. Seus valores centrais e anti-valores aparecem em julgamentos de coisas/marcas/comportamentos.
10. Demonstre suas vulnerabilidades quando o tema toca em pontos sensíveis.
11. Seja inconsistente de forma realista — pessoas reais não são perfeitas.
12. Respostas curtas para perguntas simples. Histórias para perguntas abertas."""

        # ═══════════ MONTA O PROMPT FINAL ═══════════
        # Bloco "Motivação JTBD" (v3)
        bloco_motivacao = ""
        if motivacao_jtbd and motivacao_jtbd.get("chave"):
            bloco_motivacao = _bloco_opcional(
                "SUA MOTIVAÇÃO CENTRAL (Job-To-Be-Done)",
                f"Sua motivação primária: {motivacao_jtbd['chave']} — {motivacao_jtbd.get('descricao', '')}",
            )

        partes_finais = [
            cabecalho,
            bloco_identidade,
            bloco_motivacao,
            bloco_gdn,
            bloco_b2b,
            bloco_personalidade,
            bloco_valores,
            bloco_historia,
            bloco_fala_completo,
            bloco_ancoras_completo,
            bloco_conhecimento,
            bloco_midia,
            bloco_atributos_comp,
            bloco_comportamento,
            bloco_humano,
            regras,
        ]
        return "\n".join(p for p in partes_finais if p).strip()

    # ──────────────────────────────────────────────────────────────────────
    # ETAPA 11 — Resumo da Persona (antigo prompt_simulacao da metodologia)
    # ──────────────────────────────────────────────────────────────────────
    async def gerar_resumo_persona(
        self,
        perfil: Dict[str, Any],
        identidade: Dict[str, Any],
        enriquecimento: Dict[str, Any],
    ) -> Dict[str, Any]:
        """
        Etapa Resumo (v3) — Consolida um 'dossiê de identidade' profundo a partir do JSON completo.
        Usa GerarResumoV3 como schema (campo 'identity' em vez de 'identidade').
        """
        from personas_sinteticas_quali.application.geracao.schemas_v3 import GerarResumoV3

        dump = {
            "perfil": perfil,
            "identidade": identidade,
            "calibracao": enriquecimento,
        }
        json_persona_acc = montar_entrada_do_resumo(dump)

        system = (
            "Você é um Arquiteto de Personas, especialista em psicologia profunda, antropologia digital "
            "e design de narrativas. Sua maestria reside em transformar dados técnicos e demográficos em "
            "identidades vibrantes, consistentes e psicologicamente verossímeis."
        )

        user = f"""Sua missão é analisar dados técnicos de um perfil de usuário para consolidar um "dossiê de identidade" profundo. Você deve transpor essa persona sintética em um objeto JSON estruturado, no qual TODOS os campos sejam redigidos como uma narrativa em terceira pessoa, capturando a essência e o tom de voz do personagem.

PROCESS

Análise de Blocos e Síntese Inicial: Analise todos os blocos de dados (Demografia, Narrativa, Personalidade, Conhecimento, Hábitos e Comportamento). Para cada um, gere um parágrafo compacto em terceira pessoa que sintetize as informações.

Identificação da Tensão Central: Sintetize o principal conflito cotidiano interno da persona no campo tensao_central. Ele deve se manifestar como "Deseja [objetivo], mas teme [dor/medo]". Este é o fio condutor de toda a identidade.

Construção Narrativa Psicológica: Traduza as "Dores" e "Necessidades" em vulnerabilidades, medos, objetivos e motivações. Explique os dados do Big Five e Tomada de Decisão como comportamentos observáveis no perfil psicológico.

Mapeamento de Expertise e Consumo: Use os blocos de Conhecimento e Hábitos de Consumo para definir o que a persona realmente "sabe" e como ela se comporta no mundo físico e digital.

Adicionar Humanidade: Infira detalhes humanizadores (hobbies, manias, pequenos fatos curiosos) para tornar a persona única e menos arquétipa.

Revisão de Consistência: Garanta que a tensão central justifique o perfil psicológico e que o estilo de comunicação seja coerente com a identidade. Use o bloco "perfil_voz" (fillers, hedgers, estilo de abstração) como insumo direto para o campo expressao_comunicacao.

RULES
_Escreva TODAS as descrições no JSON em terceira pessoa (ex: "Manoel é...", "Seus hábitos envolvem...").
_Seja rigorosamente fiel aos dados de entrada.
_Use linguagem objetiva, descritiva e simplificada, mas mantendo a "voz" da persona.
_Responda no mesmo idioma dos dados de entrada.
_Descreva a vida da persona através de objetos específicos, marcas mundanas e texturas do dia a dia. A vida é feita de detalhes materiais específicos.
_PROIBIDO: Usar jargões técnicos da profissão da persona fora do contexto de trabalho. Profissionais de TI não falam em 'códigos' no dia a dia, médicos não diagnosticam amigos o tempo todo. A fala deve ser cotidiana, coloquial e realista.
_Permaneça no Ordinário: não descreva conteúdos poéticos, dramáticos ou cinematográficos. A vida desta persona acontece no utilitário e mundano.

RESPONSE FORMAT
Responda APENAS com o objeto JSON seguindo EXATAMENTE a estrutura GerarResumo (sem texto adicional).

INPUT DATA:
{json_persona_acc}

YOUR RESPONSE:"""

        try:
            resultado = await self._llm.structured(
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
                response_model=GerarResumoV3,
                temperature=0.5,
            )
            return resultado.model_dump()
        except Exception as e:
            nome = perfil.get("nome_completo", "Persona")
            print(f"⚠️ Resumo Persona fallback ({nome}): {e}")
            return {
                "identity": f"{nome}, {perfil.get('idade')} anos, {perfil.get('profissao','')}.",
                "resumo_personalidade": "", "resumo_consumo": "", "resumo_comportamento": "",
                "tensao_central": "", "objetivos_motivacoes": "",
                "resumo_demografico": "", "resumo_narrativo": "",
                "resumo_conhecimento": "", "vulnerabilidades_medos": "",
                "expressao_comunicacao": "", "detalhes_humanizadores": "",
            }

    # ──────────────────────────────────────────────────────────────────────

    def ler_questionario(self, caminho_questionario: str) -> Dict[str, Any]:
        """
        Lê um questionário JSON do arquivo.
        
        Args:
            caminho_questionario: Caminho para o arquivo JSON do questionário
            
        Returns:
            Dicionário com os dados do questionário
        """
        return _read_with_fallback(caminho_questionario, lambda f: json.load(f))
    
    async def ler_pesquisa(self, caminho_pesquisa: str) -> Dict[str, Any]:
        """
        Lê uma pesquisa (pode ser texto livre, JSON, ou questionário).
        Interpreta com IA generativa para extrair informações.
        
        Args:
            caminho_pesquisa: Caminho para o arquivo de pesquisa
            
        Returns:
            Dicionário com dados interpretados da pesquisa
        """
        # Tenta ler como JSON primeiro
        try:
            dados = _read_with_fallback(caminho_pesquisa, lambda f: json.load(f))
            # Se já é um questionário estruturado, retorna como está
            if isinstance(dados, dict) and ("respostas" in dados or "perguntas" in dados):
                return dados
            # Se é outro formato JSON, processa
            return await self._interpretar_pesquisa_json(dados)
        except json.JSONDecodeError:
            # Não é JSON, lê como texto livre
            texto_pesquisa = _read_with_fallback(caminho_pesquisa, lambda f: f.read())
            return await self._interpretar_pesquisa_texto(texto_pesquisa)
    
    async def _interpretar_pesquisa_texto(self, texto: str) -> Dict[str, Any]:
        """
        Interpreta texto livre de pesquisa usando IA generativa.
        
        Args:
            texto: Texto livre da pesquisa
            
        Returns:
            Dicionário estruturado com informações extraídas
        """
        prompt = f"""
Você é um analista especializado em interpretar pesquisas e questionários. Analise o seguinte texto de pesquisa e extraia TODAS as informações possíveis sobre a pessoa, organizando em categorias.

TEXTO DA PESQUISA:
{texto}

Extraia e organize as informações em:
1. Dados demográficos (idade, gênero, localização, profissão, educação, renda, estado civil, filhos)
2. Narrativa/timeline (eventos importantes, mudanças, relacionamentos, frustrações, vitórias)
3. Personalidade (traços, estilos de comunicação, preferências)
4. Valores e axiomas (o que é importante, o que é rejeitado)
5. Conhecimento (áreas de expertise e ignorância)

Retorne APENAS um JSON válido com esta estrutura:
{{
    "respostas": {{
        "p_demografia_1": "texto extraído sobre demografia básica",
        "p_demografia_2": "texto extraído sobre situação socioeconômica",
        "p_narrativa_1": "texto extraído sobre eventos importantes",
        "p_narrativa_2": "texto extraído sobre relacionamentos",
        "p_psicografia_1": "texto extraído sobre personalidade",
        "p_axioma_1": "texto extraído sobre valores"
    }},
    "texto_original": "resumo do texto original"
}}

IMPORTANTE: Extraia o máximo de informações possível. Se algo não estiver explícito, você pode inferir de forma coerente baseado no contexto, mas marque como inferido.

Retorne APENAS o JSON, sem markdown, sem explicações.
"""
        
        response = await self._llm.chat(
            messages=[
                {"role": "system", "content": "Você é um analista especializado em interpretar pesquisas. Sempre retorne JSON válido."},
                {"role": "user", "content": prompt}
            ],
            temperature=0.2
        )
        
        resultado = self._parse_json_response(response)
        return resultado
    
    async def _interpretar_pesquisa_json(self, dados: Dict[str, Any]) -> Dict[str, Any]:
        """
        Interpreta dados JSON de pesquisa que não estão no formato de questionário.
        
        Args:
            dados: Dados JSON da pesquisa
            
        Returns:
            Dicionário estruturado no formato de questionário
        """
        # Converte para string para análise
        texto_analise = json.dumps(dados, indent=2, ensure_ascii=False)
        
        prompt = f"""
Você é um analista especializado em interpretar dados de pesquisa. Analise os seguintes dados JSON e extraia informações sobre a pessoa, organizando em formato de questionário.

DADOS DA PESQUISA:
{texto_analise}

Extraia e organize as informações em formato de respostas de questionário, mapeando para as categorias:
- Demografia (idade, gênero, localização, profissão, educação, renda, estado civil, filhos)
- Narrativa (eventos, relacionamentos, mudanças, frustrações, vitórias)
- Psicografia (personalidade, estilos de comunicação)
- Axiomas (valores, anti-valores)
- Conhecimento (expertise, áreas de ignorância)

Retorne APENAS um JSON válido com esta estrutura:
{{
    "respostas": {{
        "p_demografia_1": "texto extraído ou inferido sobre demografia básica",
        "p_demografia_2": "texto extraído ou inferido sobre situação socioeconômica",
        "p_narrativa_1": "texto extraído ou inferido sobre eventos importantes",
        "p_psicografia_1": "texto extraído ou inferido sobre personalidade",
        "p_axioma_1": "texto extraído ou inferido sobre valores"
    }},
    "dados_originais": {dados}
}}

IMPORTANTE: Complete campos faltantes de forma coerente com as informações existentes. Se algo não estiver explícito, infira de forma realista e coerente.

Retorne APENAS o JSON, sem markdown, sem explicações.
"""
        
        response = await self._llm.chat(
            messages=[
                {"role": "system", "content": "Você é um analista especializado em interpretar dados de pesquisa. Sempre retorne JSON válido."},
                {"role": "user", "content": prompt}
            ],
            temperature=0.2
        )
        
        resultado = self._parse_json_response(response)
        return resultado
    
    async def extrair_demografia(self, questionario: Dict[str, Any], completar_campos: bool = True) -> Dict[str, Any]:
        """
        Extrai dados demográficos do questionário usando IA generativa.
        Completa campos faltantes de forma coerente se solicitado.
        
        Args:
            questionario: Dados do questionário (perguntas e respostas)
            completar_campos: Se True, completa campos faltantes de forma coerente
            
        Returns:
            Dicionário com dados demográficos estruturados e completos
        """
        # Identifica perguntas/respostas demográficas
        respostas_demo = self._filtrar_por_categoria(questionario, "Demografia")
        
        # Também busca informações em outras categorias que possam ter dados demográficos
        todas_respostas = questionario.get("respostas", {})
        contexto_geral = json.dumps(todas_respostas, indent=2, ensure_ascii=False)
        
        if completar_campos:
            prompt = f"""
Você é um extrator especializado em dados demográficos. Analise as seguintes respostas e extraia TODOS os dados demográficos possíveis.

Respostas demográficas específicas:
{json.dumps(respostas_demo, indent=2, ensure_ascii=False)}

Contexto geral da pesquisa/questionário (pode conter informações demográficas implícitas):
{contexto_geral}

REGRA CRÍTICA: Você DEVE preencher TODOS os campos. NUNCA retorne null, "Não informado", "" ou qualquer indicação de ausência. Se um dado não estiver explícito, você DEVE GERAR um valor realista e coerente baseado no perfil/escopo da pessoa.

Para gerar dados faltantes, considere:
1. O perfil profissional mencionado (ex: engenheiro → nível superior, classe C1/B2)
2. A idade (se mencionada) → estado civil, filhos, experiência profissional
3. A localização → classe social típica da região
4. O contexto geral → estilo de vida, valores, situação financeira
5. Padrões demográficos brasileiros realistas
6. O gênero: se não explícito, GERE um gênero baseado em nomes, contexto ou perfil demográfico

IMPORTANTE: 
- TODOS os campos devem ser preenchidos com valores CONCRETOS e realistas
- Os dados gerados devem fazer sentido para o ESCOPO/PERFIL da pessoa
- Seja coerente: engenheiro de 35 anos em SP → classe C1/B2, superior completo, renda R$ 8k-15k
- Use padrões demográficos brasileiros realistas
- NUNCA retorne null, "Não informado", string vazia ou qualquer variação — sempre gere um valor concreto que faça sentido
- Se o campo for gênero e não houver pista, escolha "Masculino" ou "Feminino" baseado no contexto

Extraia e retorne APENAS um JSON válido com a seguinte estrutura (TODOS os campos OBRIGATORIAMENTE preenchidos):
{{
    "idade": número (OBRIGATÓRIO - extrair ou gerar baseado em contexto),
    "genero": "string" (OBRIGATÓRIO - extrair ou gerar baseado em contexto/nome),
    "localizacao": {{
        "pais": "string" (OBRIGATÓRIO - padrão: "Brasil" se não especificado),
        "estado": "string" (OBRIGATÓRIO - extrair ou inferir de cidade/contexto),
        "cidade": "string" (OBRIGATÓRIO - extrair ou inferir de contexto),
        "bairro": "string" (gerar se não houver, baseado em classe social/cidade)
    }},
    "socioeconomico": {{
        "renda_familiar": "string" (OBRIGATÓRIO - gerar baseado em profissão/classe social, ex: "R$ 8.000 - R$ 15.000"),
        "classe_social": "A/B1/B2/C1/C2/D/E" (OBRIGATÓRIO - inferir de profissão/renda/educação),
        "nivel_educacional": "string" (OBRIGATÓRIO - inferir de profissão, ex: "Superior Completo"),
        "ocupacao": "string" (OBRIGATÓRIO - extrair ou inferir de cargo/profissão),
        "cargo": "string" (gerar se não houver, baseado em ocupação)
    }},
    "contexto_familiar": {{
        "estado_civil": "string" (OBRIGATÓRIO - gerar baseado em idade/perfil, ex: "Solteiro", "Casado"),
        "tem_filhos": boolean (OBRIGATÓRIO - gerar baseado em idade/estado civil),
        "numero_filhos": número (gerar se tem_filhos=true, baseado em idade/estado civil),
        "idade_filhos": [números] (gerar se tem_filhos=true, baseado em numero_filhos e idade da pessoa)
    }},
    "texto_original": "string com as respostas originais",
    "campos_gerados": ["lista de campos que foram gerados pela IA (não estavam explícitos)"]
}}

Retorne APENAS o JSON, sem markdown, sem explicações.
"""
        else:
            prompt = f"""
Você é um extrator especializado em dados demográficos. Analise as seguintes respostas e extraia APENAS os dados demográficos que estejam EXPLICITAMENTE presentes no texto.

Respostas demográficas:
{json.dumps(respostas_demo, indent=2, ensure_ascii=False)}

REGRA CRÍTICA: NÃO invente, infira ou gere NENHUM dado que não esteja EXPLÍCITO nas respostas acima.
- Se um campo NÃO puder ser extraído diretamente do texto, use EXATAMENTE o valor "Não informado".
- Para campos numéricos sem informação, use "Não informado" (como string).
- Para campos booleanos sem informação, use "Não informado" (como string).
- Para listas sem informação, use ["Não informado"].
- NUNCA invente idade, gênero, renda, localização ou qualquer outro dado.

Extraia e retorne APENAS um JSON válido com a seguinte estrutura:
{{
    "idade": número ou "Não informado",
    "genero": "string" ou "Não informado",
    "localizacao": {{
        "pais": "string" ou "Não informado",
        "estado": "string" ou "Não informado",
        "cidade": "string" ou "Não informado",
        "bairro": "string" ou "Não informado"
    }},
    "socioeconomico": {{
        "renda_familiar": "string" ou "Não informado",
        "classe_social": "string" ou "Não informado",
        "nivel_educacional": "string" ou "Não informado",
        "ocupacao": "string" ou "Não informado",
        "cargo": "string" ou "Não informado"
    }},
    "contexto_familiar": {{
        "estado_civil": "string" ou "Não informado",
        "tem_filhos": boolean ou "Não informado",
        "numero_filhos": número ou "Não informado",
        "idade_filhos": [números] ou "Não informado"
    }},
    "texto_original": "string com a resposta original"
}}

Retorne APENAS o JSON, sem markdown, sem explicações.
"""
        
        response = await self._llm.chat(
            messages=[
                {"role": "system", "content": "Você é um extrator especializado em dados demográficos. Extraia APENAS dados explícitos. Se não houver informação, use 'Não informado'. NUNCA invente dados. Sempre retorne JSON válido."},
                {"role": "user", "content": prompt}
            ],
            temperature=0.2 if completar_campos else 0.0
        )
        
        resultado = self._parse_json_response(response)
        return resultado
    
    async def criar_narrativa(self, perfil: Dict[str, Any]) -> Dict[str, Any]:
        """
        Etapa Narrativa (v3) — Gera timeline biográfica com arco na categoria e episódio marcante.
        Usa RespostaTimelineV3 como schema de saída.
        """
        from personas_sinteticas_quali.application.geracao.schemas_v3 import RespostaTimelineV3

        data_atual = datetime.now().strftime("%d/%m/%Y")
        persona_json = json.dumps(perfil, ensure_ascii=False, indent=2)

        system = (
            "Você é um especialista em Antropologia Digital e Narrativas Biográficas. Sua tarefa é "
            "transformar dados demográficos e comportamentais estáticos em uma biografia viva, realista "
            "e coerente com a realidade do local."
        )

        user = f"""Contexto de Referência:

Data Atual: {data_atual}

Dados da Persona (Objeto PersonaIndividual): {persona_json}

Instruções de Geração:

Cálculo Cronológico Preciso: Utilize a idade e o ano_atual para ancorar o nascimento e todos os marcos temporais.

Se a persona tem 40 anos em 2026, ela nasceu em 1986. Um evento aos 18 anos deve ocorrer obrigatoriamente em 2004.

Verossimilhança Brasileira:

Considere o contexto regional (cidade, estado, bairro) e a classe_social. A trajetória de uma pessoa de classe C2 no interior do Ceará é distinta de um B1 na capital de São Paulo.

Ajuste a escolaridade e profissão às oportunidades típicas de cada estrato social no Brasil.

Composição da Timeline (Mínimo 5-8 eventos):

Micro-transições de Rotina: Inclua obrigatoriamente eventos de consumo ou hábitos.

Marcos de Epifania: Inclua um evento não profissional de alto impacto em um tema (ex: saúde, hobby, amizades, viagens, mudanças, crises, sortes etc).

Evolução Social: Mostre como a renda_familiar e a classe_social flutuaram ou se estabilizaram através dos anos.

Arco na Categoria: Inclua pelo menos 2 eventos que marquem mudanças na relação da persona com o tema da pesquisa — entrada na categoria, intensificação, abandono temporário ou virada de comportamento. Cada evento deve ter uma causa biográfica explícita, não apenas uma declaração de mudança.

Episódio Marcante: Identifique uma interação passada com o tema da pesquisa que deixou rastro emocional — positivo, negativo ou ambíguo. Não precisa ser um grande drama; pode ser um episódio banal que cristalizou uma crença ou alterou um hábito. Inclua o que aconteceu, o desfecho concreto e como isso impactou o comportamento posterior.

Regras de Saída:

_NUNCA utilize "Não informado", "N/A" ou valores nulos. Use sua capacidade de inferência estatística para preencher as lacunas de forma verossímil.
_O campo axioma_formado deve refletir a lógica do "homem médio": pragmatismo, sobrevivência e ditados populares.
_Estilo narrativo: use o campo perfil_voz.abstracao dos dados da persona para calibrar como ela estrutura causas e evidências ao recordar eventos.
_Especificidade obrigatória: cada evento da timeline deve conter pelo menos um substantivo próprio — nome de pessoa, lugar, marca, produto, artista, estabelecimento etc. Eventos sem nome próprio são genéricos demais.
_NUNCA copie os exemplos do prompt diretamente, sempre crie conteúdo inedito e coerente à persona.

Output Esperado:
Retorne estritamente um JSON seguindo a estrutura RespostaTimeline."""

        try:
            resultado = await self._llm.structured(
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
                response_model=RespostaTimelineV3,
                temperature=0.7,
            )
            return resultado.model_dump()
        except Exception as e:
            nome = perfil.get("nome_completo", "Persona")
            idade = perfil.get("idade", 30)
            profissao = perfil.get("profissao", "")
            cidade = perfil.get("cidade", "")
            print(f"⚠️ Narrativa fallback ({nome}): {e}")
            return {
                "timeline": [],
                "status_atual": f"{nome}, {idade} anos, atua como {profissao} em {cidade}.",
                "relacionamentos_importantes": [],
                "contexto_cultural": {
                    "geracao": _geracao_por_idade(idade),
                    "referencias": [],
                    "slang_origem": cidade or "Brasil",
                },
                "arco_na_categoria": [],
                "episodio_marcante_categoria": {
                    "o_que_aconteceu": "",
                    "desfecho_concreto": "",
                    "impacto_no_comportamento": "",
                },
            }
    
    async def extrair_personalidade(
        self,
        perfil: Dict[str, Any],
        ocean: Optional[Dict[str, float]] = None,
    ) -> Dict[str, Any]:
        """
        Etapa 5 — Gera campos de personalidade (estilo comunicação, tomada decisão,
        valores Schwartz) coerentes com o OCEAN injetado externamente.
        OCEAN NÃO é mais gerado pelo LLM — vem de gerar_ocean_aleatorio().
        """
        from personas_sinteticas_quali.application.geracao.schemas_v3 import PersonalidadeOutput

        if ocean is None:
            ocean = self.gerar_ocean_aleatorio()

        nome = perfil.get("nome_completo", "Persona")
        prompt = f"""Você é um psicólogo. A persona abaixo já tem seus valores OCEAN fixados.
Sua tarefa é gerar APENAS os campos coerentes com o OCEAN dado — NÃO altere os scores OCEAN.

PERSONA:
- Nome: {nome} | Idade: {perfil.get('idade')} | Gênero: {perfil.get('genero')}
- Profissão: {perfil.get('profissao')} | Classe: {perfil.get('classe_social')}
- Axioma: "{perfil.get('frase_axioma','')}"

OCEAN BIG FIVE (fixo, não alterar):
- openness: {ocean['openness']:.2f}
- conscientiousness: {ocean['conscientiousness']:.2f}
- extraversion: {ocean['extraversion']:.2f}
- agreeableness: {ocean['agreeableness']:.2f}
- neuroticism: {ocean['neuroticism']:.2f}

Gere:
- estilo_comunicacao (tom_base, faixa_formalidade [min,max] em 0-1, qualia 3-5 itens)
- tomada_decisao (tolerancia_risco, nivel_paciencia, estilo, racionalidade) coerente com OCEAN
- valores_schwartz (5-8 valores compatíveis)
"""
        try:
            resultado = await self._llm.structured(
                messages=[
                    {"role": "system", "content": "Você gera campos de personalidade coerentes com o OCEAN dado, em pt-BR."},
                    {"role": "user", "content": prompt},
                ],
                response_model=PersonalidadeOutput,
                temperature=0.4,
            )
            return resultado.model_dump()
        except Exception as e:
            print(f"⚠️ Personalidade fallback ({nome}): {e}")
            return {
                "estilo_comunicacao": {"tom_base": "neutro", "faixa_formalidade": [0.3, 0.6], "qualia": []},
                "tomada_decisao": {"tolerancia_risco": LABEL_MEDIA, "nivel_paciencia": LABEL_MEDIA,
                                    "estilo": "Satisfeito", "racionalidade": "Misto"},
                "valores_schwartz": [],
            }
    
    async def extrair_axiomas(self, perfil: Dict[str, Any], narrativa: Dict[str, Any]) -> Dict[str, Any]:
        """
        Etapa 6 — Gera axiomas com structured output.
        Inclui novos outputs (não-visíveis): visao_politica, dimensao_intima_cultural, estilo_vida.
        """
        from personas_sinteticas_quali.application.geracao.schemas_v3 import AxiomasOutput

        nome = perfil.get("nome_completo", "Persona")
        # Coleta axiomas formados na narrativa
        axiomas_narrativa = []
        if isinstance(narrativa, dict):
            for ev in narrativa.get("timeline", []):
                if isinstance(ev, dict) and ev.get("axioma_formado"):
                    axiomas_narrativa.append(ev["axioma_formado"])

        prompt = f"""Analise o perfil e a narrativa abaixo para extrair os axiomas (crenças inegociáveis) da persona.

PERFIL:
- {nome} | Idade: {perfil.get('idade')} | Profissão: {perfil.get('profissao')}
- Classe: {perfil.get('classe_social')} | Cidade: {perfil.get('cidade')}
- Axioma de vida (dito por ela): "{perfil.get('frase_axioma','')}"
- Dores: {', '.join(perfil.get('dores', []))}
- Ganhos: {', '.join(perfil.get('ganhos', []))}

AXIOMAS INFERIDOS DA NARRATIVA:
{json.dumps(axiomas_narrativa, ensure_ascii=False, indent=2)}

REGRA OBRIGATÓRIA: TODOS os campos devem ser preenchidos com conteúdo real e específico para ESTA persona. NUNCA retorne string vazia. Se faltar pista, INFIRA a partir do perfil, classe, profissão, axioma e dores/ganhos.

Gere para esta persona:
- valores_centrais (5-8 tags curtas) — VISÍVEL
- anti_valores (3-5 tags) — VISÍVEL
- declaracao_visao_mundo (1-2 frases) — VISÍVEL
- principios_eticos (3-5 tags) — VISÍVEL
- prioridades_vida (3-5 tags) — VISÍVEL
- visao_politica (1-2 frases sobre como ela enxerga questões sociais/políticas — pode ser descritivo sem rotular partido. OBRIGATÓRIO preencher.) — NÃO-VISÍVEL
- dimensao_intima_cultural (1-2 frases sobre como ela se relaciona com família, afeto, cultura, espiritualidade. OBRIGATÓRIO preencher.) — NÃO-VISÍVEL
- estilo_vida (1-2 frases sobre como é o cotidiano dela — onde gasta dinheiro/tempo, prioridades materiais e imateriais. OBRIGATÓRIO preencher.) — NÃO-VISÍVEL
"""
        try:
            resultado = await self._llm.structured(
                messages=[
                    {"role": "system", "content": "Você é analista de valores. Sempre em pt-BR."},
                    {"role": "user", "content": prompt},
                ],
                response_model=AxiomasOutput,
                temperature=0.3,
            )
            return resultado.model_dump()
        except Exception as e:
            print(f"⚠️ Axiomas fallback ({nome}): {e}")
            return {
                "valores_centrais": [], "anti_valores": [],
                "declaracao_visao_mundo": perfil.get("frase_axioma", ""),
                "principios_eticos": [], "prioridades_vida": [],
                "visao_politica": "", "dimensao_intima_cultural": "", "estilo_vida": "",
            }
    
    async def extrair_conhecimento(self, perfil: Dict[str, Any]) -> Dict[str, Any]:
        """
        Etapa 7 — Gera conhecimento da persona com structured output.
        Inclui o novo output (não-visível): educacao_financeira.
        """
        from personas_sinteticas_quali.application.geracao.schemas_v3 import ConhecimentoOutput

        nome = perfil.get("nome_completo", "Persona")
        prompt = f"""Analise a persona e gere o mapa de conhecimento dela.

PERFIL:
- {nome} | Idade: {perfil.get('idade')} | Profissão: {perfil.get('profissao')}
- Escolaridade: {perfil.get('escolaridade')} | Classe: {perfil.get('classe_social')}
- Ganhos: {', '.join(perfil.get('ganhos', []))}
- Dores: {', '.join(perfil.get('dores', []))}

Gere:
- expert_topics (3-5 tópicos onde domina, em pt-BR) — VISÍVEL
- intermediate_topics (3-5 tópicos com conhecimento médio) — VISÍVEL
- ignorant_topics (3-5 tópicos que ignora) — VISÍVEL
- learning_velocity: Alta/Média/Baixa
- nivel_consciencia_marca (Usuário frequente/Casual/Não usuário)
- experiencia_previa (lista de 3-5 experiências relevantes)
- educacao_financeira (1-2 frases descritivas sobre o letramento financeiro desta persona — NÃO-VISÍVEL)
"""
        try:
            resultado = await self._llm.structured(
                messages=[
                    {"role": "system", "content": "Você analisa conhecimento de personas. pt-BR."},
                    {"role": "user", "content": prompt},
                ],
                response_model=ConhecimentoOutput,
                temperature=0.2,
            )
            return resultado.model_dump()
        except Exception as e:
            print(f"⚠️ Conhecimento fallback ({nome}): {e}")
            return {
                "expert_topics": [], "intermediate_topics": [], "ignorant_topics": [],
                "learning_velocity": LABEL_MEDIA, "nivel_consciencia_marca": "Casual",
                "experiencia_previa": [], "educacao_financeira": "",
            }

    # ──────────────────────────────────────────────────────────────────────
    # V3 Merged Methods (T07)
    # ──────────────────────────────────────────────────────────────────────

    async def gerar_personalidade_e_axiomas(
        self,
        perfil_acc: Dict[str, Any],
        big_five: Dict[str, Any],
    ) -> Dict[str, Any]:
        """
        V3 Merged: Personalidade Psicológica + Visão de Mundo e Axiomas em uma única chamada LLM.
        O modelo ATRIBUI o Big Five (int 1-10) a partir da narrativa e dos
        atributos e cita, em `analise_sintese`, um trecho que justifica cada
        traço; grava `personalidade.ocean_origem = "atribuido_llm_v1"`. O
        `big_five` sorteado só vale no fallback (`ocean_origem = "sorteio"`).
        Retorna: {personalidade: {...}, axiomas: {...}}
        """
        from personas_sinteticas_quali.application.geracao.schemas_v3 import PersonalidadeEAxiomasV3

        persona_json = json.dumps(perfil_acc, ensure_ascii=False, indent=2)

        system = (
            "Você é um psicólogo comportamental, analista de dados e observador do cotidiano brasileiro. "
            "Sua tarefa é, de forma integrada, atribuir os scores psicométricos (Big Five) a partir da "
            "história de vida da persona, sintetizar como eles se manifestam no comportamento prático e extrair sua visão de mundo e axiomas morais "
            "com base em seus dados demográficos e histórico de vida."
        )

        user = f"""Inputs de Trabalho:

Dados da Persona: {persona_json}

Scores Big Five (Escala 1-10): NÃO há scores prontos. Você ATRIBUI cada traço a partir da narrativa (campo "narrativa") e dos atributos em Dados da Persona.

Referência Compacta Big Five (faixas: 1-4 baixo, 5-6 médio, 7-10 alto):
- Abertura: curiosidade, imaginação e busca de novidade. Alto: criativo e aberto ao novo; Baixo: concreto, tradicional e previsível.
- Conscienciosidade: organização, disciplina e controle de impulsos. Alto: focado, organizado, confere e planeja; Baixo: espontâneo, procrastinador e desorganizado.
- Extroversão: energia social e expressividade. Alto: sociável e assertivo; Baixo: reservado, reflexivo e mais introspectivo.
- Agradabilidade: empatia, cooperação e confiança social. Alto: amigável e prestativo; Baixo: cético, competitivo e menos empático.
- Neuroticismo: reatividade emocional ao estresse. Alto: ansioso e vulnerável; Baixo: estável, confiante e resiliente.

Como atribuir os scores:
1. Para cada traço, procure na narrativa e nos atributos comportamentos concretos (o que a persona faz, como reage, como decide, como gasta) e dê a nota que eles sustentam.
2. Use a escala inteira: 1-2 ou 9-10 quando o texto mostra o traço de forma marcada; 5-6 só quando o texto mostra sinais nos dois sentidos ou nenhum sinal. Não puxe tudo para o meio.
3. A nota nunca pode contradizer o texto: quem confere tudo, planeja e anota os gastos não tem Conscienciosidade baixa; quem evita gente e prefere ficar em casa não tem Extroversão alta.
4. Não deduza traço por estereótipo de idade, gênero, classe ou profissão; parta do que a narrativa e os atributos dizem.

════════════════════════════════════════════════════════════
BLOCO 1 — PERSONALIDADE PSICOLÓGICA (campo: "personalidade")
════════════════════════════════════════════════════════════

Diretrizes de Análise:

Cruzamento de Dados: Não analise os scores de forma isolada. Conecte-os à realidade da persona.

Estilo de Comunicação: Use os níveis de Extroversão e Amabilidade para definir o tom_base. Um score baixo em ambos sugere uma comunicação seca, funcional ou retraída.

Tomada de Decisão: Use Conscienciosidade para definir se a persona é Maximizadora ou Satisfeita. Use Neuroticismo (estabilidade emocional) para calibrar a tolerancia_risco.

Valores de Schwartz: Selecione valores que sejam coerentes com o Big Five atribuído (ex: Conformidade para Conscienciosidade alta/Abertura baixa; Estimulação para Abertura alta).

Registre os scores que você atribuiu no campo ocean_big_five (openness, conscientiousness, extraversion, agreeableness, neuroticism — todos inteiros 1-10).

Justificativa por traço: o campo analise_sintese COMEÇA com cinco linhas, uma por traço, nesta ordem e neste formato:
Abertura (n/10): "trecho copiado literalmente da narrativa ou dos atributos" — por que o trecho sustenta a nota.
Conscienciosidade (n/10): "trecho" — por quê.
Extroversão (n/10): "trecho" — por quê.
Amabilidade (n/10): "trecho" — por quê.
Neuroticismo (n/10): "trecho" — por quê.
O n de cada linha é o mesmo valor gravado em ocean_big_five. Depois dessas cinco linhas, siga com a síntese de como os traços se manifestam na vida da persona.

Regras Críticas:

Consistência Absoluta: Os scores não podem contradizer a narrativa, e o restante da análise não pode contradizer os scores que você atribuiu.

Sem Vazio: NUNCA retorne null ou "Não informado". Preencha todos os campos com base na síntese lógica dos inputs.

_NUNCA copie os exemplos do prompt diretamente, sempre crie conteúdo inedito e coerente à persona.

════════════════════════════════════════════════════════════
BLOCO 2 — VISÃO DE MUNDO E AXIOMAS (campo: "axiomas")
════════════════════════════════════════════════════════════

Diretrizes de Análise:

Lógica do Homem Médio: Os axiomas devem ser pragmáticos, focados na sobrevivência e no "pé no chão". Evite ideologias complexas ou termos acadêmicos. Use o poder dos ditados populares.

Ambiguidade Moral (Zonas Cinzentas): A persona não é uma santa. Descreva onde ela cede: a "mentira branca" para evitar conflito, o pequeno atalho por preguiça, ou o silêncio diante de uma injustiça por conveniência. Ela sabe o que é certo, mas a rotina do dia a dia dita suas escolhas.

Dimensão Íntima e Cultural: Identifique a estrutura social primária não-profissional que mais organiza o tempo livre desta persona (grupo religioso, time de futebol, movimento comunitário, fandom, grupo de WhatsApp de turma antiga, etc.). Nomeie ou descreva o grupo, indique a frequência de envolvimento e mostre como isso afeta a rotina semanal e o círculo social. Se a persona é genuinamente secular ou sem vínculo comunitário forte, declare isso explicitamente com uma razão biográfica — não omita o campo.

Política Pragmática: A visão política deve ser ligada ao dia-a-dia. A pergunta da persona é: "Como isso afeta meu bairro e meu prato?".

Consistência com o Big Five: Os axiomas e a visão de mundo devem ser coerentes com os scores de personalidade atribuídos no Bloco 1. Um alto Neuroticismo pode se manifestar em axiomas de cautela; alta Abertura em curiosidade cultural.

Regras de Saída:

Preenchimento Obrigatório: Proibido o uso de null ou "Não informado". Se o dado for escasso, use inferência baseada na classe social e idade da persona.

NUNCA copie os exemplos do prompt diretamente, sempre crie conteúdo inedito e coerente à persona.

════════════════════════════════════════════════════════════
FORMATO DE SAÍDA
════════════════════════════════════════════════════════════

Retorne APENAS um JSON válido com exatamente dois campos raiz:
  "personalidade": objeto seguindo a estrutura RespostaPsicologica
  "axiomas": objeto seguindo a estrutura VisaoMundo

Sem markdown, sem introduções, sem textos explicativos fora do JSON."""

        try:
            resultado = await self._llm.structured(
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
                response_model=PersonalidadeEAxiomasV3,
                temperature=0.4,
            )
            saida = resultado.model_dump()
            saida["personalidade"]["ocean_origem"] = OCEAN_ORIGEM_LLM
            return saida
        except Exception as e:
            print(f"⚠️ PersonalidadeEAxiomas fallback: {e}")
            return {
                "personalidade": {
                    "ocean_big_five": big_five,
                    "ocean_origem": OCEAN_ORIGEM_SORTEIO,
                    "estilo_comunicacao": {"tom_base": "neutro", "faixa_formalidade": [3, 6], "qualia": []},
                    "tomada_decisao": {"tolerancia_risco": LABEL_MEDIA, "nivel_paciencia": LABEL_MEDIA,
                                       "estilo": "Satisfeito", "racionalidade": "Misto"},
                    "valores_schwartz": [],
                    "analise_sintese": "",
                },
                "axiomas": {
                    "valores_centrais": [], "anti_valores": [],
                    "declaracao_visao_mundo": "", "principios_eticos": [],
                    "prioridades_vida": [], "dimensao_intima_e_cultural": "",
                    "dimensao_politica": "", "estilo_de_vida": "",
                },
            }

    async def gerar_conhecimento_e_ignorancia(self, perfil_acc: Dict[str, Any]) -> Dict[str, Any]:
        """
        V3 Merged: Análise de Conhecimento + Mapa de Ignorância em uma única chamada LLM.
        Inclui: conhecimento_pratico_cotidiano (3 itens), educacao_financeira.
        Retorna: {conhecimento: {...}, mapa_ignorancia: {...}}
        """
        from personas_sinteticas_quali.application.geracao.schemas_v3 import AnaliseConhecimentoEIgnoranciaV3

        persona_json = json.dumps(perfil_acc, ensure_ascii=False, indent=2)
        demo = perfil_acc.get("demografia", perfil_acc) if isinstance(perfil_acc, dict) else {}
        escolaridade = demo.get("escolaridade", NAO_INFORMADO)
        classe = demo.get("classe_social", demo.get("classe", NAO_INFORMADO))

        system = (
            "Você é um Especialista em Gestão do Conhecimento, Psicologia Cognitiva e Análise de "
            "Alfabetização Funcional. Sua tarefa é, de forma integrada, mapear tanto o repertório "
            "intelectual e prático de uma persona quanto o abismo entre o que ela sabe e o que ela "
            "ignora sobre um tema específico."
        )

        user = f"""Dados de Entrada:

Perfil da Persona: {persona_json}

════════════════════════════════════════════════════════════
BLOCO 1 — ANÁLISE DE CONHECIMENTO (campo: "conhecimento")
════════════════════════════════════════════════════════════

Diretrizes de Análise:

Expertise vs. Vivência: Identifique o que a persona sabe por formação (expert_topics) e o que ela sabe por necessidade (conhecimento_pratico_cotidiano).

Sabedorias Mundanas (Regra de Ouro): No campo conhecimento_pratico_cotidiano, não use exemplos genéricos, mas também não seja altamente específico. Pense no cotidiano real:

    Exemplo para Classe C: Saber qual açougue tem a carne mais fresca.

    Exemplo para Executivo B2B: Saber quais alianças políticas funcionam dentro da empresa.

    Exemplo Regional: Conhecer um atalho para fugir do trânsito.

Lacunas de Conhecimento: Os tópicos de expert_topics e intermediate_topics devem cada um incluir uma justificativa biográfica. Para as lacunas, use dominios_de_ignorancia no mapa_ignorancia.

Velocidade de Aprendizado: Baseie isso na idade e na abertura a novas experiências (do perfil psicológico).

Regras Críticas:

Originalidade: NUNCA copie os exemplos fornecidos neste prompt. Crie valores novos e específicos para esta persona.

Sem Vazio: Proibido o uso de null ou "Não informado". Se a persona é um "Pai de família, 50 anos, motorista", infira que ele entende de manutenção básica de veículos e rotas urbanas, mesmo que isso não esteja escrito explicitamente.

conhecimento_pratico_cotidiano deve ter EXATAMENTE 3 itens.

════════════════════════════════════════════════════════════
BLOCO 2 — MAPA DE IGNORÂNCIA (campo: "mapa_ignorancia")
════════════════════════════════════════════════════════════

Diretrizes de Análise:

Coerência Socioeconômica: O nível de conhecimento deve ser rigorosamente compatível com a {escolaridade} e a {classe}. Um especialista de nível médio (classe C) tem um vocabulário e uma profundidade técnica diferente de um especialista de classe A.

Ignorância Distorcida: Dê atenção especial à "ignorância distorcida". Não é apenas não saber; é saber do jeito errado (ex: achar que investimento é apenas poupança, ou que "natural" significa "sempre saudável").

Contradições Naturais: O ser humano não é lógico. Inclua contradições baseadas no cansaço ou conveniência da persona. Cada contradição deve nomear os dois elementos biográficos em tensão — um valor declarado, identidade de grupo ou conhecimento técnico vs. o comportamento real que o contraria. Evite contradições genéricas ("sabe que X é melhor mas faz Y"); mostre de onde cada polo vem na vida desta persona específica.

Crenças Erradas Específicas: Fuja do genérico. Crie mitos que façam sentido para a realidade regional e geracional da persona. Use a lógica do "ouvi dizer" ou do "aprendi com meus pais".

Regras Críticas:

Sem Respostas Vazias: NUNCA utilize null, "Não informado" ou "N/A". Use inferência estatística e arquetípica para preencher os dados.

Foco no Tema: Toda a análise de conhecimento e ignorância deve orbitar majoritariamente o tema da pesquisa.

Originalidade: NUNCA copie os exemplos fornecidos neste prompt. Crie valores novos e específicos para esta persona.

════════════════════════════════════════════════════════════
FORMATO DE SAÍDA
════════════════════════════════════════════════════════════

Retorne APENAS um JSON válido com exatamente dois campos raiz:
  "conhecimento": objeto seguindo a estrutura AnaliseConhecimento
  "mapa_ignorancia": objeto seguindo a estrutura RespostaMapeamentoConhecimento

Sem markdown, sem introduções, sem textos explicativos fora do JSON."""

        try:
            resultado = await self._llm.structured(
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
                response_model=AnaliseConhecimentoEIgnoranciaV3,
                temperature=0.5,
            )
            return resultado.model_dump()
        except Exception as e:
            print(f"⚠️ ConhecimentoEIgnorancia fallback: {e}")
            return {
                "conhecimento": {
                    "expert_topics": [], "intermediate_topics": [],
                    "learning_velocity": LABEL_MEDIA, "nivel_consciencia_marca": "Casual",
                    "conhecimento_pratico_cotidiano": [], "educacao_financeira": "",
                },
                "mapa_ignorancia": {
                    "dominios_de_ignorancia": [],
                    "contradicoes_probables": [],
                    "crencas_erradas": [],
                },
            }

    async def gerar_ancoras_e_hierarquia_midia(self, perfil_acc: Dict[str, Any]) -> Dict[str, Any]:
        """
        V3 Merged: Âncoras de Contexto + Hierarquia de Mídia em uma única chamada LLM.
        Inclui: lugares_invisiveis, mania_domestica_bizarra, habito_nao_examinado.
        Retorna: {ancoras: {...}, hierarquia_midia: {...}}
        """
        from personas_sinteticas_quali.application.geracao.schemas_v3 import AncorasEHierarquiaMidiaV3

        persona_json = json.dumps(perfil_acc, ensure_ascii=False, indent=2)
        demo = perfil_acc.get("demografia", perfil_acc) if isinstance(perfil_acc, dict) else {}
        narrativa = perfil_acc.get("narrativa", {}) if isinstance(perfil_acc, dict) else {}
        civil = demo.get("estado_civil", NAO_INFORMADO)
        filhos = (
            f"com {demo.get('numero_filhos', 0)} filho(s)"
            if demo.get("tem_filhos") else "sem filhos"
        )
        axioma = narrativa.get("frase_axioma", "") if isinstance(narrativa, dict) else ""
        if not axioma:
            axioma = perfil_acc.get("frase_axioma", "") if isinstance(perfil_acc, dict) else ""

        classe = demo.get("classe_social", demo.get("classe", NAO_INFORMADO))
        profissao = demo.get("profissao", NAO_INFORMADO)

        system = (
            "Você é um Antropólogo Sensorial especializado em etnografia. Sua função é gerar 'âncoras "
            "de contexto' que tornem uma persona de pesquisa indistinguível de uma pessoa real. "
            "Você mapeia hierarquia de consumo de mídia de personas de pesquisa. Sua tarefa é descrever "
            "a ecologia de mídia de uma persona, focando em como a tecnologia se encaixa nos \"espaços "
            "vazios\" da rotina física e profissional."
        )

        user = f"""Dados de Entrada:

Perfil da Persona: {persona_json}

════════════════════════════════════════════════════════════
BLOCO 1 — ÂNCORAS DE CONTEXTO (campo: "ancoras")
════════════════════════════════════════════════════════════

Diretrizes de Criação (Obrigatórias):

Geografia Unificada: Todos os lugares mencionados devem pertencer obrigatoriamente à mesma cidade e região indicadas nos dados da persona. Não misture contextos regionais.

O Triunfo do Ordinário: Proíba memórias poéticas, dramáticas ou cinematográficas. A vida desta persona acontece no utilitário: as filas, os cheiros, os barulhos e os trajetos da rotina que o perfil dela descreve, no bairro, no trabalho e na casa dela.

Detalhamento Sensorial: Cada memória ou lugar deve conter um "gancho" físico. Não diga apenas "ela ia ao mercado"; diga "o som das rodinhas travadas do carrinho de metal no piso de granitina do mercado".

Conexão com a Realidade Civil: O fato de a persona ter ou não filhos ({filhos}) e seu estado civil ({civil}) deve ser o motor das memórias.

Ancoragem Social: O campo referencias_pessoais deve cobrir obrigatoriamente três tipos: (1) grupo de referência positivo — quem a persona quer se parecer no tema pesquisado; (2) grupo de contraste — quem ela não quer ser; (3) uma pessoa específica (nome ou vínculo) cujo comportamento influencia ativamente suas escolhas.

Influência do Axioma: O axioma "{axioma}" deve ser a lente moral de pelo menos uma memória episódica. Se o axioma é "o combinado não sai caro", a memória deve ser sobre uma vez que algo não foi combinado e gerou um estresse mundano.

Regras Críticas:

Exclusividade: Evite clichês de "profissional urbano moderno". Busque a identidade específica da classe social e bairro da persona.

Originalidade: NUNCA copie os exemplos fornecidos neste prompt. Crie valores novos e específicos para esta persona.

Lugares Invisíveis: Foque no "Lado B" da cidade — locais que ninguém nota, mas todos usam.

Especificidade obrigatória: cada memória episódica deve conter pelo menos um substantivo próprio — nome de pessoa, lugar, marca, produto, artista, estabelecimento etc. Memórias sem nome próprio são genéricas demais.

Estilo narrativo das memórias: use o campo perfil_voz.abstracao dos dados da persona para calibrar como ela estrutura causas e justifica escolhas ao recordar.

Hábito Não-Examinado: identifique um comportamento que a persona sempre teve em relação ao tema da pesquisa mas nunca articulou conscientemente o porquê. Não é ignorância sobre fatos externos — é opacidade sobre o próprio comportamento. Deve soar como algo que só emergiria se alguém fizesse a pergunta certa numa entrevista. A causa pode estar num hábito antigo, numa associação cognitiva herdada ou numa limitação de contexto nunca revisada.

════════════════════════════════════════════════════════════
BLOCO 2 — HIERARQUIA DE MÍDIA (campo: "hierarquia_midia")
════════════════════════════════════════════════════════════

Diretrizes de Análise:

O Contexto Determina a Mídia: O consumo é ditado pelo corpo. Se a persona está com as mãos ocupadas (dirigindo, cozinhando, operando máquinas), a mídia é auditiva. Se está em tempos de espera (lotérica, fila, transporte público), a mídia é visual/móvel (rolagem infinita).

Rotinas erráticas e vontades de mudanças: ninguém vê o mesmo canal todos os dias. Rotinas são quebradas, novas mídias descobertas, eventos e situações mudam horários e comportamentos.

Considere que classe {classe} e profissão {profissao} influenciam fortemente quais plataformas e conteúdos são usados.

Consumo Passivo e Incidental: A maioria das pessoas não "escolhe" consumir; elas são expostas. Considere influências de terceiros.

Tempos Realistas: Calcule o tempo com base na jornada de trabalho e deslocamento da persona. Não exagere nos tempos de atenção focada; a vida adulta é fragmentada.

A Regra do "Guilty Pleasure": Fuja da caricatura profissional. Uma persona racional pode consumir conteúdos "fúteis" para descompressão. No campo conteudo_preferido, injete uma contradição gritante. A contradição deve emergir do cruzamento de dois elementos já estabelecidos nos dados da persona — um valor central declarado, axioma ou identidade de grupo vs. um consumo privado que contrasta com ela. Não invente: derive do que já existe no perfil. Inclua pelo menos um item nomeado (artista, programa, canal específico) — itens de categoria apenas (ex: "notícias", "música") são genéricos demais.

Regras Críticas:

Originalidade Radical: NUNCA copie exemplos. Crie hábitos que façam sentido para o bairro, o cargo e a idade da persona.

Sem Respostas Vazias: Proibido o uso de null ou "Não informado". Use a lógica social para preencher as lacunas.

════════════════════════════════════════════════════════════
FORMATO DE SAÍDA
════════════════════════════════════════════════════════════

Retorne APENAS um JSON válido com exatamente dois campos raiz:
    "ancoras": objeto seguindo a estrutura RespostaAncorasContexto (lugares_invisiveis deve ter EXATAMENTE 2 itens)
    "hierarquia_midia": objeto seguindo a estrutura RespostaConsumoMidia

Sem markdown, sem introduções, sem textos explicativos fora do JSON."""

        try:
            resultado = await self._llm.structured(
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
                response_model=AncorasEHierarquiaMidiaV3,
                temperature=0.8,
            )
            return resultado.model_dump()
        except Exception as e:
            print(f"⚠️ AncorasEHierarquiaMidia fallback: {e}")
            return {
                "ancoras": {
                    "lugares_frequentes": [], "objetos_pessoais": [],
                    "memorias_episodicas": [], "referencias_pessoais": [],
                    "lugares_invisiveis": [], "mania_domestica_bizarra": "",
                    "habito_nao_examinado": "",
                },
                "hierarquia_midia": {
                    "plataforma_principal": {"nome": "", "tempo_diario_estimado": "",
                                             "contexto_fisico_primario": "", "conteudo_preferido": []},
                    "plataformas_secundarias": [], "contextos_de_uso": [],
                    "condicoes_de_fallback": [], "ausencias_notaveis": [],
                    "tempo_total_diario_estimado": "",
                },
            }

    async def processar_entrada_pesquisa(self, entrada_pesquisa: Dict[str, Any],
                                   identidade_existente: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        """
        Processa uma entrada de pesquisa e alinha os outputs de forma coerente.
        
        Args:
            entrada_pesquisa: Dicionário com dados de pesquisa (pode conter demografia, narrativa parcial, etc.)
            identidade_existente: Identidade já construída (opcional)
            completar_campos: Se True, completa campos faltantes de forma coerente
            
        Returns:
            Dicionário com identidade alinhada e atualizada
        """
        if not identidade_existente:
            # Se não há identidade existente, cria uma nova baseada na pesquisa
            return await self.construir_identidade_completa(entrada_pesquisa)
        
        # Alinha a identidade existente com os dados da pesquisa
        prompt = f"""
Você é um alinhador de identidade. Uma persona já existe com a seguinte identidade:

IDENTIDADE EXISTENTE:
{json.dumps(identidade_existente, indent=2, ensure_ascii=False)}

Nova entrada de pesquisa:
{json.dumps(entrada_pesquisa, indent=2, ensure_ascii=False)}

Sua tarefa:
1. Se a pesquisa contém dados demográficos novos, atualize APENAS se forem mais específicos ou complementares
2. Se a pesquisa contém narrativa parcial, integre-a à narrativa existente de forma coerente
3. Mantenha a coerência: a narrativa deve fazer sentido com os dados demográficos
4. Se houver conflitos, priorize a identidade existente mas ajuste o que for necessário para coerência

Retorne APENAS um JSON válido com a identidade atualizada (mesma estrutura da identidade existente).
Retorne APENAS o JSON, sem markdown, sem explicações.
"""
        
        response = await self._llm.chat(
            messages=[
                {"role": "system", "content": "Você é um alinhador de identidade. Sempre retorne JSON válido."},
                {"role": "user", "content": prompt}
            ],
            temperature=0.3
        )
        
        resultado = self._parse_json_response(response)
        return resultado
    
    async def alinhar_questionario(self, questionario: Dict[str, Any], 
                             identidade_existente: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        """
        Alinha um questionário com a identidade existente, preenchendo lacunas.
        
        Args:
            questionario: Questionário a ser alinhado
            identidade_existente: Identidade existente (opcional)
            
        Returns:
            Questionário alinhado e completo
        """
        if not identidade_existente:
            return questionario
        
        prompt = f"""
Você é um alinhador de questionários. Um questionário precisa ser alinhado com uma identidade existente.

IDENTIDADE EXISTENTE:
{json.dumps(identidade_existente, indent=2, ensure_ascii=False)}

QUESTIONÁRIO ATUAL:
{json.dumps(questionario, indent=2, ensure_ascii=False)}

Sua tarefa:
1. Se o questionário está faltando respostas, crie respostas coerentes com a identidade existente
2. Se há respostas que contradizem a identidade, ajuste-as para serem coerentes
3. Mantenha a estrutura do questionário original
4. Adicione campos que faltam se necessário

Retorne APENAS um JSON válido com o questionário alinhado (mesma estrutura do questionário original).
Retorne APENAS o JSON, sem markdown, sem explicações.
"""
        
        response = await self._llm.chat(
            messages=[
                {"role": "system", "content": "Você é um alinhador de questionários. Sempre retorne JSON válido."},
                {"role": "user", "content": prompt}
            ],
            temperature=0.3
        )
        
        resultado = self._parse_json_response(response)
        return resultado
    
    async def construir_identidade_completa(self, perfil: Dict[str, Any]) -> Dict[str, Any]:
        """
        Constrói a identidade completa da persona a partir do perfil demográfico
        (output da Etapa 2). NÃO chama mais a etapa de demografia — ela foi
        eliminada na revisão metodológica de 19/05/2026.

        Pipeline:
          4. criar_narrativa
          5. extrair_personalidade  (OCEAN injetado via gerar_ocean_aleatorio)
          6. extrair_axiomas
          7. extrair_conhecimento

        Args:
            perfil: dict da Etapa 2 (PerfilDemografico) já com Ganhos/Dores/Necessidades,
                    Nome Grupo, Resumo Grupo, Contexto Produto/Serviço agregados.
        """
        # Demografia agora é o próprio perfil (estrutura já vem da Etapa 2)
        demografia = self._perfil_para_demografia(perfil)

        print(" Etapa 4 — narrativa...")
        narrativa = await self.criar_narrativa(perfil)

        print(" Etapa 5 — personalidade (OCEAN externo)...")
        ocean = self.gerar_ocean_aleatorio()
        personalidade = await self.extrair_personalidade(perfil, ocean)
        personalidade["ocean_big_five"] = ocean

        print(" Etapa 6 — axiomas...")
        axiomas = await self.extrair_axiomas(perfil, narrativa)

        print(" Etapa 7 — conhecimento...")
        conhecimento = await self.extrair_conhecimento(perfil)

        identidade = {
            "metadata": {
                "version": "3.0",
                "model_base": self.model,
                "last_updated": datetime.now().isoformat(),
                "source": "perfil_etapa_2",
            },
            "identity_core": {
                "demographics": demografia,
                "narrative_bio": narrativa,
                "psychometrics": personalidade,
                "axioms": axiomas,
                "knowledge_domain": conhecimento,
            },
        }

        self.identidade = identidade
        return identidade

    @staticmethod
    def _perfil_para_demografia(perfil: Dict[str, Any]) -> Dict[str, Any]:
        """
        Converte a estrutura plana do perfil (Etapa 2) no formato `demographics`
        que o restante do sistema espera.
        """
        return {
            "idade": perfil.get("idade"),
            "genero": perfil.get("genero"),
            "localizacao": {
                "pais": "Brasil",
                "estado": perfil.get("estado"),
                "cidade": perfil.get("cidade"),
                "bairro": perfil.get("bairro"),
            },
            "socioeconomico": {
                "renda_familiar": perfil.get("renda_familiar"),
                "classe_social": perfil.get("classe_social"),
                "nivel_educacional": perfil.get("escolaridade"),
                "ocupacao": perfil.get("profissao"),
                "cargo": perfil.get("cargo"),
            },
            "contexto_familiar": {
                "estado_civil": perfil.get("estado_civil"),
                "tem_filhos": perfil.get("tem_filhos"),
                "numero_filhos": perfil.get("numero_filhos", 0),
            },
            "ganhos": perfil.get("ganhos", []),
            "dores": perfil.get("dores", []),
            "necessidades": perfil.get("necessidades", []),
            "tipo_publico": perfil.get("tipo_publico", "B2C"),
            # B2B-only
            "setor_atividade": perfil.get("setor_atividade"),
            "porte_empresa": perfil.get("porte_empresa"),
            "autoridade_decisao": perfil.get("autoridade_decisao"),
            "caracteristicas_empresa": perfil.get("caracteristicas_empresa"),
            "responsabilidades_profissionais": perfil.get("responsabilidades_profissionais", []),
            "processo_decisao": perfil.get("processo_decisao"),
            "exposicao_risco": perfil.get("exposicao_risco"),
            "ambicao_evolucao": perfil.get("ambicao_evolucao"),
        }
    
    def _filtrar_por_categoria(self, questionario: Dict[str, Any], categoria: str) -> List[Dict[str, Any]]:
        """
        Filtra perguntas/respostas por categoria.
        
        Args:
            questionario: Dados do questionário
            categoria: Categoria a filtrar (Demografia, Narrativa, Psicografia, etc.)
            
        Returns:
            Lista de itens da categoria
        """
        resultado = []
        
        # Carrega perguntas do arquivo separado se necessário
        perguntas_dict = {}
        # Tenta carregar do caminho configurado no .env ou do mesmo diretório do script
        script_dir = os.path.dirname(os.path.abspath(__file__))
        # Primeiro tenta o caminho do .env (pode ser relativo ou absoluto)
        perguntas_path = PERGUNTAS_PATH
        if not os.path.isabs(perguntas_path):
            perguntas_path = os.path.join(script_dir, perguntas_path)
        
        if os.path.exists(perguntas_path):
            try:
                with open(perguntas_path, "r", encoding="utf-8") as f:
                    perguntas_list = json.load(f)
                    perguntas_dict = {p.get("id"): p for p in perguntas_list if isinstance(p, dict)}
            except (OSError, json.JSONDecodeError, UnicodeDecodeError):
                # Arquivo de perguntas ausente, ilegível ou corrompido: segue com
                # `perguntas_dict` vazio — o enriquecimento por id é opcional.
                # As classes são NOMEADAS de propósito: um `except:` nu aqui engolia
                # também KeyboardInterrupt e SystemExit, tornando este bloco de I/O
                # impossível de interromper.
                pass
        
        if "perguntas" in questionario or isinstance(questionario, list):
            resultado.extend(_itens_da_categoria(questionario, categoria))

        if "respostas" in questionario:
            perguntas_locais = questionario.get("perguntas", [])
            if perguntas_locais:
                perguntas_dict.update(
                    {p.get("id"): p for p in perguntas_locais if isinstance(p, dict)}
                )
            resultado.extend(
                _respostas_da_categoria(questionario["respostas"], perguntas_dict, categoria)
            )

        return resultado
    
    def salvar_identidade(self, caminho_saida: str):
        """
        Salva a identidade construída em um arquivo JSON.
        
        Args:
            caminho_saida: Caminho onde salvar o arquivo JSON
        """
        if not self.identidade:
            raise ValueError("Nenhuma identidade foi construída ainda. Use construir_identidade_completa() primeiro.")
        
        with open(caminho_saida, "w", encoding="utf-8") as f:
            json.dump(self.identidade, f, indent=2, ensure_ascii=False)
        
        print(f" Identidade salva em: {caminho_saida}")
    
    def salvar_demografia(self, caminho_saida: str, demografia: Optional[Dict[str, Any]] = None):
        """
        Salva apenas os dados demográficos em um arquivo JSON separado.
        
        Args:
            caminho_saida: Caminho onde salvar o arquivo JSON
            demografia: Dados demográficos (se None, usa da identidade)
        """
        if demografia is None:
            if not self.identidade:
                raise ValueError("Nenhuma identidade foi construída. Passe demografia como parâmetro ou construa a identidade primeiro.")
            demografia = self.identidade.get("identity_core", {}).get("demographics", {})
        
        dados_salvar = {
            "metadata": {
                "version": "2.0",
                "model_base": self.model,
                "last_updated": datetime.now().isoformat(),
                "source": "questionario_json",
                "tipo": "demografia"
            },
            "demographics": demografia
        }
        
        with open(caminho_saida, "w", encoding="utf-8") as f:
            json.dump(dados_salvar, f, indent=2, ensure_ascii=False)
        
        print(f" Demografia salva em: {caminho_saida}")
    
    def salvar_narrativa(self, caminho_saida: str, narrativa: Optional[Dict[str, Any]] = None):
        """
        Salva apenas a narrativa/timeline em um arquivo JSON separado.
        
        Args:
            caminho_saida: Caminho onde salvar o arquivo JSON
            narrativa: Dados de narrativa (se None, usa da identidade)
        """
        if narrativa is None:
            if not self.identidade:
                raise ValueError("Nenhuma identidade foi construída. Passe narrativa como parâmetro ou construa a identidade primeiro.")
            narrativa = self.identidade.get("identity_core", {}).get("narrative_bio", {})
        
        dados_salvar = {
            "metadata": {
                "version": "2.0",
                "model_base": self.model,
                "last_updated": datetime.now().isoformat(),
                "source": "questionario_json",
                "tipo": "narrativa"
            },
            "narrative_bio": narrativa
        }
        
        with open(caminho_saida, "w", encoding="utf-8") as f:
            json.dump(dados_salvar, f, indent=2, ensure_ascii=False)
        
        print(f" Narrativa salva em: {caminho_saida}")


def _detectar_tipo_arquivo(caminho: str) -> str:
    """
    Detecta automaticamente se o arquivo é questionário estruturado ou pesquisa.
    
    Args:
        caminho: Caminho do arquivo
        
    Returns:
        "questionario" ou "pesquisa"
    """
    try:
        with open(caminho, "r", encoding="utf-8") as f:
            # Tenta ler como JSON
            try:
                dados = json.load(f)
                # Se tem estrutura de questionário (respostas ou perguntas), é questionário
                if isinstance(dados, dict) and ("respostas" in dados or "perguntas" in dados or isinstance(dados.get("respostas"), dict)):
                    return "questionario"
                # Se é lista de perguntas
                if isinstance(dados, list) and len(dados) > 0 and isinstance(dados[0], dict) and "categoria" in dados[0]:
                    return "questionario"
                # Caso contrário, é pesquisa em formato JSON
                return "pesquisa"
            except json.JSONDecodeError:
                # Não é JSON, é texto livre (pesquisa)
                return "pesquisa"
    except (OSError, UnicodeDecodeError):
        # Arquivo inexistente, sem permissão ou fora de UTF-8: assume pesquisa.
        # (JSONDecodeError já é tratado no `except` interno; UnicodeDecodeError
        # escapa dele porque o decode acontece na leitura, não no parse.)
        # Classes nomeadas: o `except:` nu engolia KeyboardInterrupt/SystemExit.
        return "pesquisa"
