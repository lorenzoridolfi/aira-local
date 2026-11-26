"""
Subconjunto fiel de `apps/api-personas-sinteticas-quali/schemas_personas.py`
(linhas ~460-676) — schemas Pydantic dos `response_model` usados pelos 5
métodos de LLM portados para `camada_psicografica.CamadaPsicografica` na
task T4b: `criar_narrativa`, `gerar_personalidade_e_axiomas`,
`gerar_conhecimento_e_ignorancia`, `gerar_ancoras_e_hierarquia_midia` e
`gerar_resumo_persona`.

NÃO é uma cópia do arquivo `schemas_personas.py` inteiro (798 linhas, cobre
as 11 etapas do pipeline legado + contrato de GET /personas/{id}) — só os
schemas "V3 merged" (Etapas per-persona 1-5 do fluxo `/gerar-direto`) e suas
dependências diretas, campo a campo, com as mesmas `description`s do
original para preservar fidelidade do prompt de structured output.

`ListaPersonasV3` (Etapa 2 — perfis básicos) já foi portada separadamente em
`gerador_personas.py` (task T4) — não duplicada aqui.
"""

from typing import List, Literal, Optional

from pydantic import BaseModel, Field


# ─────────────────────────────────────────────────────────────────────────
# Etapa 1 per-persona: Narrativa v3 (`criar_narrativa`, response_model de
# `RespostaTimelineV3`) — original: schemas_personas.py:460-499
# ─────────────────────────────────────────────────────────────────────────
class EventoTimelineV3(BaseModel):
    ano: int = Field(..., description="Ano exato do evento.")
    evento_tipo: str = Field(..., description="Categoria do evento (Life-Changing, Professional, etc).")
    descricao: str = Field(..., description="Descrição detalhada e realista.")
    impacto_emotional: str = Field(..., description="Como a persona se sentiu e como mudou sua perspectiva.")
    axioma_formado: Optional[str] = Field(None, description="Verdade absoluta formada após o evento.")


class RelacionamentoV3(BaseModel):
    nome: str = Field(..., description="Nome do indivíduo.")
    relacao: str = Field(..., description="Vínculo (Mentor, Mãe, etc).")
    dinamica: str = Field(..., description="Interação e influência mútua.")


class ContextoCulturalV3(BaseModel):
    geracao: str = Field(..., description="Classificação geracional.")
    referencias: List[str] = Field(..., description="Marcas, programas, músicas ou eventos que moldaram a pessoa.")
    slang_origem: str = Field(..., description="Gíria ou expressão regional típica.")


class FaseArcoCategoria(BaseModel):
    fase: Literal["passado", "presente", "tendencia"] = Field(..., description="Período do arco.")
    descricao: str = Field(..., description="Como a persona se relacionava/relaciona com o tema nessa fase.")
    gatilho: str = Field(..., description="O que causou a transição para esta fase.")


class EpisodioMarcante(BaseModel):
    descricao: str = Field(..., description="O que aconteceu — com detalhe concreto e substantivo próprio.")
    resultado: str = Field(..., description="O desfecho objetivo do episódio.")
    registro_emocional: Literal["positivo", "negativo", "ambiguo"] = Field(..., description="Valência emocional dominante.")
    impacto_no_comportamento: str = Field(..., description="Como alterou o comportamento posterior.")


class RespostaTimelineV3(BaseModel):
    timeline: List[EventoTimelineV3] = Field(..., description="5-8 eventos cronológicos.")
    status_atual: str = Field(..., description="Momento de vida presente.")
    relacionamentos_importantes: List[RelacionamentoV3]
    contexto_cultural: ContextoCulturalV3
    arco_na_categoria: List[FaseArcoCategoria] = Field(..., min_length=3, max_length=3, description="3 fases (passado, presente, tendencia) do arco com o tema.")
    episodio_marcante_categoria: EpisodioMarcante = Field(..., description="Interação passada com o tema que deixou rastro emocional.")


# ─────────────────────────────────────────────────────────────────────────
# Etapa 2 per-persona: Personalidade + Axiomas (merged) v3
# (`gerar_personalidade_e_axiomas`, response_model de `PersonalidadeEAxiomasV3`)
# — original: schemas_personas.py:502-546
# ─────────────────────────────────────────────────────────────────────────
class EstiloComunicacaoV3(BaseModel):
    tom_base: str = Field(..., description="Tom predominante da fala.")
    faixa_formalidade: List[int] = Field(..., description="Escala [min, max] de 1 a 10.")
    qualia: List[str] = Field(..., description="3-5 nuances da fala.")


class TomadaDecisaoV3(BaseModel):
    tolerancia_risco: Literal["Alta", "Média", "Baixa"]
    nivel_paciencia: Literal["Alta", "Média", "Baixa"]
    estilo: Literal["Maximizador", "Satisfeito"]
    racionalidade: Literal["Racional", "Intuitivo", "Misto"]


class OceanBigFiveV3(BaseModel):
    openness: int = Field(..., ge=1, le=10, description="Abertura a experiências. 1-10.")
    conscientiousness: int = Field(..., ge=1, le=10, description="Conscienciosidade. 1-10.")
    extraversion: int = Field(..., ge=1, le=10, description="Extroversão. 1-10.")
    agreeableness: int = Field(..., ge=1, le=10, description="Amabilidade. 1-10.")
    neuroticism: int = Field(..., ge=1, le=10, description="Neuroticismo. 1-10.")


class RespostaPsicologicaV3(BaseModel):
    ocean_big_five: OceanBigFiveV3 = Field(..., description="Scores Big Five atribuídos a partir da narrativa e dos atributos.")
    estilo_comunicacao: EstiloComunicacaoV3
    tomada_decisao: TomadaDecisaoV3
    valores_schwartz: List[str] = Field(..., description="3-5 valores prioritários.")
    analise_sintese: str = Field(..., description="Começa com uma linha por traço citando o trecho que justifica a nota; depois, como os scores Big Five se manifestam na vida desta persona.")


class VisaoMundoV3(BaseModel):
    valores_centrais: List[str] = Field(..., description="3-5 axiomas inegociáveis.")
    anti_valores: List[str] = Field(..., description="Coisas que não tolera.")
    declaracao_visao_mundo: str = Field(..., description="Filosofia de vida.")
    principios_eticos: List[str] = Field(..., description="Regras de conduta.")
    prioridades_vida: List[str] = Field(..., description="O que mais importa, ordenado.")
    dimensao_intima_e_cultural: str = Field(..., description="Estrutura social primária não-profissional.")
    dimensao_politica: str = Field(..., description="Visão sobre poder e sociedade.")
    estilo_de_vida: str = Field(..., description="Como gasta tempo e dinheiro.")


class PersonalidadeEAxiomasV3(BaseModel):
    personalidade: RespostaPsicologicaV3
    axiomas: VisaoMundoV3


# ─────────────────────────────────────────────────────────────────────────
# Etapa 3 per-persona: Conhecimento + Ignorância (merged) v3
# (`gerar_conhecimento_e_ignorancia`, response_model de
# `AnaliseConhecimentoEIgnoranciaV3`) — original: schemas_personas.py:549-584
# ─────────────────────────────────────────────────────────────────────────
class ItemConhecimentoV3(BaseModel):
    topico: str = Field(..., description="Assunto específico.")
    justificativa: str = Field(..., description="Por que detém esse conhecimento.")


class AnaliseConhecimentoV3(BaseModel):
    expert_topics: List[ItemConhecimentoV3]
    intermediate_topics: List[ItemConhecimentoV3]
    learning_velocity: Literal["Alta", "Média", "Baixa"]
    nivel_consciencia_marca: Literal["Usuário frequente", "Casual", "Não usuário"]
    conhecimento_pratico_cotidiano: List[str] = Field(..., min_length=3, max_length=3, description="3 sabedorias mundanas.")
    educacao_financeira: str = Field(..., description="Nível de proficiência financeira.")


class ItemIgnoranciaV3(BaseModel):
    topico: str = Field(..., description="Assunto desconhecido.")
    tipo_ignorancia: Literal["total", "parcial", "distorcida"]
    como_reage: str = Field(..., description="Comportamento ao ser exposta ao tema.")


class ItemCrencaV3(BaseModel):
    crenca: str = Field(..., description="A 'verdade' na cabeça da persona.")
    realidade: str = Field(..., description="Fato que contradiz a crença.")


class RespostaMapeamentoConhecimentoV3(BaseModel):
    dominios_de_ignorancia: List[ItemIgnoranciaV3]
    contradicoes_probables: List[str]
    crencas_erradas: List[ItemCrencaV3]


class AnaliseConhecimentoEIgnoranciaV3(BaseModel):
    conhecimento: AnaliseConhecimentoV3
    mapa_ignorancia: RespostaMapeamentoConhecimentoV3


# ─────────────────────────────────────────────────────────────────────────
# Etapa 4 per-persona: Âncoras + Mídia (merged) v3
# (`gerar_ancoras_e_hierarquia_midia`, response_model de
# `AncorasEHierarquiaMidiaV3`) — original: schemas_personas.py:587-658
# ─────────────────────────────────────────────────────────────────────────
class LugarFrequenteV3(BaseModel):
    nome: str = Field(..., description="Nome do local.")
    contexto: str = Field(..., description="O que faz lá.")
    frequencia: Literal["diário", "semanal", "mensal"]


class ObjetoPessoalV3(BaseModel):
    objeto: str = Field(..., description="Item concreto e físico.")
    significado: str = Field(..., description="Importância do objeto.")


class MemoriaEpisodicaV3(BaseModel):
    descricao: str = Field(..., description="Relato curto com detalhe sensorial.")
    periodo: str = Field(..., description="Época da vida.")
    emocao_dominante: str = Field(..., description="Sentimento associado.")


class ReferenciaPessoalV3(BaseModel):
    tipo: str = Field(..., description="Categoria da referência social.")
    influencia: str = Field(..., description="Como molda o comportamento.")


class RespostaAncorasContextoV3(BaseModel):
    lugares_frequentes: List[LugarFrequenteV3]
    objetos_pessoais: List[ObjetoPessoalV3]
    memorias_episodicas: List[MemoriaEpisodicaV3]
    referencias_pessoais: List[ReferenciaPessoalV3]
    lugares_invisiveis: List[str] = Field(..., min_length=2, max_length=2, description="2 lugares mundanos com detalhe sensorial.")
    mania_domestica_bizarra: str = Field(..., description="Mania ridícula em casa.")
    habito_nao_examinado: str = Field(..., description="Comportamento nunca questionado conscientemente.")


class PlataformaPrincipalV3(BaseModel):
    nome: str
    tempo_diario_estimado: str
    contexto_fisico_primario: str
    conteudo_preferido: List[str] = Field(..., min_length=2, description="Incluir 1 'Guilty Pleasure'.")


class PlataformaSecundariaV3(BaseModel):
    nome: str
    tempo_diario_estimado: str
    contexto_fisico: str
    funcao: str


class ContextoUsoV3(BaseModel):
    atividade: str
    midia_escolhida: str
    motivo: str


class CondicaoFallbackV3(BaseModel):
    situacao: str
    alternativa: str
    frequencia: Literal["raro", "às vezes", "frequente"]


class RespostaConsumoMidiaV3(BaseModel):
    plataforma_principal: PlataformaPrincipalV3
    plataformas_secundarias: List[PlataformaSecundariaV3]
    contextos_de_uso: List[ContextoUsoV3]
    condicoes_de_fallback: List[CondicaoFallbackV3]
    ausencias_notaveis: List[str]
    tempo_total_diario_estimado: str


class AncorasEHierarquiaMidiaV3(BaseModel):
    ancoras: RespostaAncorasContextoV3
    hierarquia_midia: RespostaConsumoMidiaV3


# ─────────────────────────────────────────────────────────────────────────
# Etapa 5 per-persona: Resumo v3 (`gerar_resumo_persona`, response_model de
# `GerarResumoV3`) — original: schemas_personas.py:661-676
# ─────────────────────────────────────────────────────────────────────────
class GerarResumoV3(BaseModel):
    identity: str = Field(..., description="Frase de impacto: quem é e seu conflito central.")
    resumo_demografico: str = Field(..., description="Parágrafo em 3ª pessoa sobre idade, origem, contexto.")
    resumo_narrativo: str = Field(..., description="Parágrafo sobre marcos de vida e axiomas.")
    resumo_personalidade: str = Field(..., description="Parágrafo sobre Big Five e comunicação.")
    resumo_conhecimento: str = Field(..., description="Parágrafo sobre especialidades e sabedoria prática.")
    resumo_consumo: str = Field(..., description="Parágrafo sobre lugares, objetos e mídias.")
    resumo_comportamento: str = Field(..., description="Parágrafo sobre comportamentos, dores e necessidades.")
    tensao_central: str = Field(..., description="Conflito interno: 'Deseja X, mas lida com Y'.")
    vulnerabilidades_medos: str = Field(..., description="Inseguranças e gatilhos emocionais.")
    objetivos_motivacoes: str = Field(..., description="Objetivos práticos e motivação intrínseca.")
    expressao_comunicacao: str = Field(..., description="Estilo de comunicação: tom, bordões, fillers.")
    detalhes_humanizadores: str = Field(..., description="Hobbies, manias, fato curioso, humor.")
