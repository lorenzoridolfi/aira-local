"""
Schemas Pydantic para structured output nas 11 etapas do pipeline de personas.

Cada schema corresponde a uma etapa da metodologia:
 1. Briefing                  -> BriefingB2C / BriefingB2B
 2. Perfis demográficos       -> PerfilDemograficoB2C / PerfilDemograficoB2B
 3. (Demografia)              -> ELIMINADO
 4. Narrativa                 -> NarrativaOutput
 5. Personalidade             -> PersonalidadeOutput (OCEAN injetado externamente)
 6. Axiomas                   -> AxiomasOutput
 7. Conhecimento              -> ConhecimentoOutput
 8. Âncoras de contexto       -> AncorasContextoOutput
 9. Mapa de ignorância        -> MapaIgnoranciaOutput
10. Hierarquia de mídia       -> HierarquiaMidiaOutput
11. Resumo da persona         -> ResumoPersonaOutput
"""

from typing import List, Optional, Literal
from pydantic import BaseModel, Field


# ──────────────────────────────────────────────────────────────────────
# Etapa 1 — Briefing
# ──────────────────────────────────────────────────────────────────────

class AtributoTag(BaseModel):
    id: str
    nome: str
    tags: List[str]


class Categoria(BaseModel):
    id: str
    nome: str
    atributos: List[AtributoTag]


class BriefingB2C(BaseModel):
    """Briefing para público B2C (consumidor final)."""
    tipo_publico: Literal["B2C"] = "B2C"
    nome_grupo: str = Field(..., description="Nome do grupo de personas")
    resumo_grupo: str = Field(..., description="Resumo descritivo do grupo (não-visível)")
    resumo_contexto_produto: str = Field(
        "",
        description="Resumo do contexto do produto/serviço (não-visível). Vazio se não fornecido."
    )
    categorias: List[Categoria] = Field(..., description="Categorias Comportamentais e Demográficos")


class BriefingB2B(BaseModel):
    """Briefing para público B2B (profissional em nome da empresa)."""
    tipo_publico: Literal["B2B"] = "B2B"
    nome_grupo: str
    resumo_grupo: str
    resumo_contexto_produto: str = ""
    setor_atividade: List[str] = Field(..., description="Setores de atividade (B2B-only, visível)")
    porte_empresa: List[str] = Field(..., description="Porte da empresa (B2B-only, visível)")
    cargos: List[str] = Field(..., description="Cargos típicos (B2B-only, visível)")
    autoridade_decisao: List[str] = Field(..., description="Níveis de autoridade (B2B-only, visível)")
    categorias: List[Categoria]


# ──────────────────────────────────────────────────────────────────────
# Etapa 2 — Perfil demográfico de cada persona
# ──────────────────────────────────────────────────────────────────────

class AtributoEscolhido(BaseModel):
    """
    Registra a tag escolhida para esta persona em cada atributo comportamental
    definido no Briefing (Etapa 1). Garante rastreabilidade dos comportamentais.
    """
    id: str = Field(..., description="ID do atributo comportamental (snake_case)")
    nome: str = Field(..., description="Nome do atributo")
    valor: str = Field(..., description="A tag específica escolhida para ESTA persona")


class PerfilDemograficoBase(BaseModel):
    """Campos comuns B2C/B2B."""
    nome_completo: str
    idade: int
    genero: str
    cidade: str
    estado: str
    bairro: str = ""
    escolaridade: str
    classe_social: str
    renda_familiar: str
    estado_civil: str
    tem_filhos: bool
    numero_filhos: int = 0
    frase_axioma: str
    descricao: str

    # Atributos comportamentais escolhidos (Etapa 1 -> rastreável por persona)
    atributos_comportamentais: List[AtributoEscolhido] = Field(
        default_factory=list,
        description="Para CADA atributo comportamental do briefing, a tag escolhida para esta persona."
    )

    # Novos outputs (visíveis)
    ganhos: List[str] = Field(default_factory=list, description="Ganhos esperados (visível)")
    dores: List[str] = Field(default_factory=list, description="Dores principais (visível)")
    necessidades: List[str] = Field(default_factory=list, description="Necessidades (visível)")


class PerfilDemograficoB2C(PerfilDemograficoBase):
    tipo_publico: Literal["B2C"] = "B2C"
    profissao: str
    cargo: str = ""


class PerfilDemograficoB2B(PerfilDemograficoBase):
    tipo_publico: Literal["B2B"] = "B2B"
    profissao: str
    cargo: str
    setor_atividade: str
    porte_empresa: str
    autoridade_decisao: str

    # B2B-only (visíveis)
    caracteristicas_empresa: str = Field(..., description="Características da empresa")
    responsabilidades_profissionais: List[str] = Field(..., description="Responsabilidades")
    processo_decisao: str = Field(..., description="Processo de decisão")
    exposicao_risco: str = Field(..., description="Exposição a risco")
    ambicao_evolucao: str = Field(..., description="Ambição de evolução")


# ──────────────────────────────────────────────────────────────────────
# Etapa 4 — Narrativa
# ──────────────────────────────────────────────────────────────────────

class EventoTimeline(BaseModel):
    ano: int
    evento_tipo: str
    descricao: str
    impacto_emocional: str
    axioma_formado: Optional[str] = None


class RelacionamentoImportante(BaseModel):
    nome: str
    relacao: str
    dinamica: str


class ContextoCultural(BaseModel):
    geracao: str = Field(..., description="Geração: Boomer, X, Millennial, Z, Alpha")
    referencias: List[str] = Field(..., description="Referências culturais (visível)")
    slang_origem: str


class NarrativaOutput(BaseModel):
    timeline: List[EventoTimeline]
    eventos_chave: List[str]
    status_atual: str
    relacionamentos_importantes: List[RelacionamentoImportante]
    contexto_cultural: ContextoCultural


# ──────────────────────────────────────────────────────────────────────
# Etapa 5 — Personalidade (OCEAN é injetado externamente)
# ──────────────────────────────────────────────────────────────────────

class OceanBigFive(BaseModel):
    openness: float = Field(..., ge=0.0, le=1.0)
    conscientiousness: float = Field(..., ge=0.0, le=1.0)
    extraversion: float = Field(..., ge=0.0, le=1.0)
    agreeableness: float = Field(..., ge=0.0, le=1.0)
    neuroticism: float = Field(..., ge=0.0, le=1.0)


class EstiloComunicacao(BaseModel):
    tom_base: str
    faixa_formalidade: List[float] = Field(..., min_length=2, max_length=2)
    qualia: List[str]


class TomadaDecisao(BaseModel):
    tolerancia_risco: Literal["Alta", "Média", "Baixa"]
    nivel_paciencia: Literal["Alta", "Média", "Baixa"]
    estilo: Literal["Maximizador", "Satisfeito"]
    racionalidade: Literal["Racional", "Intuitivo", "Misto"]


class PersonalidadeOutput(BaseModel):
    """OCEAN é setado externamente; LLM gera os demais campos coerentes com ele."""
    estilo_comunicacao: EstiloComunicacao
    tomada_decisao: TomadaDecisao
    valores_schwartz: List[str]


# ──────────────────────────────────────────────────────────────────────
# Etapa 6 — Axiomas
# ──────────────────────────────────────────────────────────────────────

class AxiomasOutput(BaseModel):
    valores_centrais: List[str] = Field(..., description="Valores inegociáveis (visível, tags)")
    anti_valores: List[str] = Field(..., description="Rejeitados (visível, tags)")
    declaracao_visao_mundo: str = Field(..., description="Visão de mundo (visível)")
    principios_eticos: List[str] = Field(..., description="Princípios éticos (visível, tags)")
    prioridades_vida: List[str] = Field(..., description="Prioridades (visível, tags)")

    # Novos outputs (não-visíveis ao usuário) — min_length força o LLM a preencher
    visao_politica: str = Field(..., min_length=20, description="Visão política (não-visível, ≥20 chars)")
    dimensao_intima_cultural: str = Field(..., min_length=20, description="Dimensão íntima e cultural (não-visível, ≥20 chars)")
    estilo_vida: str = Field(..., min_length=20, description="Estilo de vida (não-visível, ≥20 chars)")


# ──────────────────────────────────────────────────────────────────────
# Etapa 7 — Conhecimento
# ──────────────────────────────────────────────────────────────────────

class ConhecimentoOutput(BaseModel):
    expert_topics: List[str] = Field(..., description="Domínios de expertise (visível, tags)")
    intermediate_topics: List[str] = Field(..., description="Conhecimento intermediário (visível, tags)")
    ignorant_topics: List[str] = Field(..., description="Tópicos ignorados (visível, tags)")
    learning_velocity: Literal["Alta", "Média", "Baixa"]
    nivel_consciencia_marca: str
    experiencia_previa: List[str]

    # Novo output (não-visível)
    educacao_financeira: str = Field(..., description="Educação financeira (não-visível)")


# ──────────────────────────────────────────────────────────────────────
# Etapa 8 — Âncoras de contexto
# ──────────────────────────────────────────────────────────────────────

class LugarFrequente(BaseModel):
    nome: str
    contexto: str
    frequencia: Literal["diário", "semanal", "mensal"]


class ObjetoPessoal(BaseModel):
    objeto: str
    significado: str


class MemoriaEpisodica(BaseModel):
    descricao: str
    periodo: str
    emocao_dominante: str


class ReferenciaPessoal(BaseModel):
    tipo: str
    influencia: str


class AncorasContextoOutput(BaseModel):
    lugares_frequentes: List[LugarFrequente]
    objetos_pessoais: List[ObjetoPessoal]
    memorias_episodicas: List[MemoriaEpisodica]
    referencias_pessoais: List[ReferenciaPessoal]


# ──────────────────────────────────────────────────────────────────────
# Etapa 9 — Mapa de ignorância
# ──────────────────────────────────────────────────────────────────────

class DominioConhecimento(BaseModel):
    topico: str
    nivel: Literal["especialista", "usuario_avancado", "usuario_medio"]
    justificativa: str


class DominioIgnorancia(BaseModel):
    topico: str
    tipo_ignorancia: Literal["total", "parcial", "distorcida"]
    como_reage: str


class CrencaErrada(BaseModel):
    crenca: str
    realidade: str


class MapaIgnoranciaOutput(BaseModel):
    dominios_de_dominio: List[DominioConhecimento]
    dominios_de_ignorancia: List[DominioIgnorancia]
    contradicoes_probables: List[str]
    crencas_erradas: List[CrencaErrada]


# ──────────────────────────────────────────────────────────────────────
# Etapa 10 — Hierarquia de mídia
# ──────────────────────────────────────────────────────────────────────

class PlataformaPrincipal(BaseModel):
    nome: str
    tempo_diario_estimado: str
    contexto_fisico_primario: str
    conteudo_preferido: List[str]


class PlataformaSecundaria(BaseModel):
    nome: str
    tempo_diario_estimado: str
    contexto_fisico: str
    funcao: str


class ContextoUso(BaseModel):
    atividade: str
    midia_escolhida: str
    motivo: str


class CondicaoFallback(BaseModel):
    situacao: str
    alternativa: str
    frequencia: Literal["raro", "às vezes", "frequente"]


class HierarquiaMidiaOutput(BaseModel):
    plataforma_principal: PlataformaPrincipal
    plataformas_secundarias: List[PlataformaSecundaria]
    contextos_de_uso: List[ContextoUso]
    condicoes_de_fallback: List[CondicaoFallback]
    ausencias_notaveis: List[str]
    tempo_total_diario_estimado: str


# ──────────────────────────────────────────────────────────────────────
# Etapa 11 — Resumo da persona (era prompt_simulação)
# ──────────────────────────────────────────────────────────────────────

class ResumoPersonaOutput(BaseModel):
    # Visíveis ao usuário
    identidade: str = Field(..., description="Resumo descritivo da identidade (visível)")
    resumo_personalidade: str = Field(..., description="Resumo descritivo da personalidade (visível)")
    resumo_consumo: str = Field(..., description="Resumo descritivo de consumo (visível)")
    resumo_comportamento: str = Field(..., description="Resumo descritivo do comportamento (visível)")
    tensao_central: str = Field(..., description="Tensão central da persona (visível)")
    objetivos_motivacoes: str = Field(..., description="Objetivos e motivações (visível)")

    # Não-visíveis
    resumo_demografico: str = Field(..., description="Resumo demográfico (não-visível)")
    resumo_narrativo: str = Field(..., description="Resumo narrativo (não-visível, espelhado no card)")
    resumo_conhecimento: str = Field(..., description="Resumo de conhecimento (não-visível)")
    vulnerabilidades_medos: List[str] = Field(..., description="Vulnerabilidades/medos (não-visível)")
    expressao_comunicacao: str = Field(..., description="Estilo de expressão (não-visível)")
    detalhes_humanizadores: List[str] = Field(..., description="Detalhes humanizadores (não-visível)")


# ──────────────────────────────────────────────────────────────────────
# V3 Schemas — Merged pipeline (5 LLM calls per persona)
# ──────────────────────────────────────────────────────────────────────

# -- Fase 1: Briefing v3 --

class LocalizacoesV3(BaseModel):
    regioes: List[str] = Field(..., description="Lista regiões geográficas onde o público reside. Liste de 1 a 5 regiões.")
    cidades: List[str] = Field(..., description="Lista de cidades específicas onde o público reside, cobrindo todas as regiões listadas. Liste de 1 a 20 cidades.")
    bairros: List[str] = Field(..., description="Lista de bairros específicos com maior concentração de presença do público. Liste apenas de 1 a 10 bairros.")


class B2BBriefingV3(BaseModel):
    setor_atividade: List[str] = Field(..., description="Lista de segmentos de indústria ou mercado.")
    porte_empresa: List[str] = Field(..., description="Lista de tamanhos das organizações (pequena, média, grande).")
    cargos: List[str] = Field(..., description="Lista de nomes das funções profissionais.")
    autoridade_decisao: List[str] = Field(..., description="Lista de níveis de influência na compra (influenciador, decisor, etc.).")


class MetadataV3(BaseModel):
    nome_grupo: str = Field(..., description="Nome identificador do grupo de personas.")
    quantidade_personas: int = Field(..., description="Número total de indivíduos representados nesta amostra.")
    resumo_grupo: str = Field(..., description="Descrição objetiva do perfil demográfico, psicográfico, hábitos e comportamento de decisão do grupo.")
    contexto_product_servico: str = Field(..., description="Explicação sobre a marca ou produto. Preencher com 'Sem dados' caso não possa ser inferido.")
    tipo_publico: str = Field(..., description="B2B ou B2C")


class DemografiaV3(BaseModel):
    genero: List[str] = Field(..., description="Distribuição de gênero com percentuais.")
    faixas_etarias: List[str] = Field(..., description="Intervalos de idade predominantes.")
    geracoes: List[str] = Field(..., description="Classificação geracional (ex: Geração X, Millennial...).")
    classes_sociais: List[str] = Field(..., description="Estratos socioeconômicos (ex: A, B1, C2...).")
    renda_familiar: List[str] = Field(..., description="Faixa de renda mensal total da unidade familiar.")
    ocupacoes: List[str] = Field(..., description="Profissões comuns e frequência no grupo.")
    localizacoes: LocalizacoesV3 = Field(..., description="Dados geográficos detalhados.")
    escolaridade: List[str] = Field(..., description="Níveis de instrução formal com percentuais.")
    estado_civil: List[str] = Field(..., description="Estados civis e variações no grupo.")
    presenca_de_filhos: List[str] = Field(..., description="Indicação de filhos e proporção na amostra.")


class AtributoGrupoV3(BaseModel):
    chave: str = Field(..., description="Nome do atributo comportamental em snake_case (ASCII, sem acento).")
    rotulo: str = Field(..., description="Nome legível do atributo, com acentuação e capitalização corretas do português (ex.: 'Frequência de compra').")
    valores: List[str] = Field(..., description="Lista de 3 a 5 categorias ou níveis possíveis para este atributo, com acentuação correta do português.")


class PersonaSchemaV3(BaseModel):
    """Schema completo do briefing v3 (Fase 1)."""
    metadata: MetadataV3
    demografia: DemografiaV3
    atributos_comportamentais: List[AtributoGrupoV3] = Field(..., description="Características comportamentais e psicográficas do grupo.")
    b2b: B2BBriefingV3 = Field(..., description="Dados B2B. Preencher com ['N/A'] se B2C.")


# -- Fase 2: Perfis individuais v3 --

class DemografiaIndividualV3(BaseModel):
    nome_completo: str = Field(..., description="Nome completo fictício da persona.")
    idade: int = Field(..., description="Idade exata da persona.")
    genero: str = Field(..., description="Gênero da persona.")
    cidade: str = Field(..., description="Cidade de residência.")
    estado: str = Field(..., description="Estado (UF).")
    bairro: str = Field(..., description="Bairro onde a persona reside.")
    profissao: str = Field(..., description="Profissão ou área de atuação.")
    cargo: str = Field(..., description="Cargo específico.")
    escolaridade: str = Field(..., description="Nível de escolaridade.")
    classe_social: str = Field(..., description="Classe social (ex: B1, C2).")
    renda_familiar: str = Field(..., description="Valor exato da renda familiar.")
    estado_civil: str = Field(..., description="Estado civil.")
    tem_filhos: bool = Field(..., description="Se possui filhos.")
    numero_filhos: int = Field(..., description="Quantidade de filhos (0 se não tem).")


class NarrativaV3(BaseModel):
    frase_axioma: str = Field(..., description="Frase curta resumindo a filosofia de vida da persona.")
    descricao: str = Field(..., description="Texto narrando a relação da persona com o tema.")
    ganhos: List[str] = Field(..., description="3 ganhos esperados no contexto do tema.")
    dores: List[str] = Field(..., description="3 dores ou barreiras no contexto do tema.")
    necessidades: List[str] = Field(..., description="3 necessidades não atendidas no contexto do tema.")


class B2BPersonaV3(BaseModel):
    caracteristicas_empresa: str = Field(..., description="Características da empresa onde trabalha.")
    responsabilidades_profissionais: str = Field(..., description="Responsabilidades e deveres profissionais.")
    processo_decisao: str = Field(..., description="Processo de tomada de decisão na empresa.")
    exposicao_risco: str = Field(..., description="Predisposição para riscos controlados.")
    ambicao_evolucao: str = Field(..., description="Proatividade para desenvolvimento dos negócios.")


class AtributoPersonaV3(BaseModel):
    chave: str = Field(..., description="Nome do atributo em snake_case (ASCII, sem acento).")
    rotulo: Optional[str] = Field(None, description="Rótulo legível do atributo, com acentuação correta (repita o 'rotulo' do briefing do grupo).")
    valor: str = Field(..., description="Categoria específica atribuída a esta persona, com acentuação correta do português.")


class PersonaIndividualV3(BaseModel):
    demografia: DemografiaIndividualV3
    atributos_comportamentais: List[AtributoPersonaV3]
    narrativa: NarrativaV3
    b2b: B2BPersonaV3 = Field(..., description="Dados B2B. Preencher com 'N/A' se B2C.")


class ListaPersonasV3(BaseModel):
    personas: List[PersonaIndividualV3] = Field(
        ...,
        min_length=1,
        description=(
            "Lista de personas individuais. Gere EXATAMENTE a quantidade de personas "
            "solicitada no prompt — nem mais, nem menos."
        ),
    )


# -- Etapa 1 per-persona: Narrativa/Timeline v3 --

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


# -- Etapa 2 per-persona: Personalidade + Axiomas (merged) v3 --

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


# -- Etapa 3 per-persona: Conhecimento + Ignorância (merged) v3 --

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


# -- Etapa 4 per-persona: Âncoras + Mídia (merged) v3 --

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


# -- Etapa 5 per-persona: Resumo v3 --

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


# ──────────────────────────────────────────────────────────────────────
# Contrato de resposta — GET /personas/{id}
# Espelha PersonaProfile (TypeScript) no frontend.
# Campos incertos (sem origem confiável em `dados`) são Optional.
# ──────────────────────────────────────────────────────────────────────

class TimelineEventoDetalhe(BaseModel):
    ano: Optional[int] = None
    eventoTipo: Optional[str] = None
    descricao: Optional[str] = None
    impacto: Optional[str] = None


class RelacionamentoDetalhe(BaseModel):
    nome: str
    relacao: str
    dinamica: str


class NarrativaDetalhe(BaseModel):
    resumo: Optional[str] = None
    expressaoComunicacao: Optional[str] = None
    detalhesHumanizadores: Optional[str] = None
    statusAtual: Optional[str] = None
    timeline: Optional[List[TimelineEventoDetalhe]] = None
    relacionamentos: Optional[List[RelacionamentoDetalhe]] = None
    geracao: Optional[str] = None
    referenciasCulturais: Optional[List[str]] = None


class OceanDetalhe(BaseModel):
    openness: float = 0.5
    conscientiousness: float = 0.5
    extraversion: float = 0.5
    agreeableness: float = 0.5
    neuroticism: float = 0.5


class PersonalidadeDetalhe(BaseModel):
    ocean: OceanDetalhe
    resumo: Optional[str] = None
    tomBase: Optional[str] = None
    estiloDecisao: Optional[str] = None
    toleranciaRisco: Optional[str] = None
    racionalidade: Optional[str] = None
    comunicacao: Optional[List[str]] = None
    valoresSchwartz: Optional[List[str]] = None


class AxiomasDetalhe(BaseModel):
    resumo: Optional[str] = None
    visaoMundo: Optional[str] = None
    valoresCentrais: Optional[List[str]] = None
    antiValores: Optional[List[str]] = None
    principiosEticos: Optional[List[str]] = None
    prioridadesVida: Optional[List[str]] = None


class ConhecimentoDetalhe(BaseModel):
    pontos: List[str] = Field(default_factory=list)
    expertTopics: Optional[List[str]] = None
    intermediateTopics: Optional[List[str]] = None
    ignorantTopics: Optional[List[str]] = None
    velocidadeAprendizado: Optional[str] = None
    conscienciaMarca: Optional[str] = None


class ConsumoDetalhe(BaseModel):
    resumo: str


class ComportamentoDetalhe(BaseModel):
    resumo: str
    ganhos: Optional[List[str]] = None
    dores: Optional[List[str]] = None
    necessidades: Optional[List[str]] = None


class AtributoComportamentalDetalhe(BaseModel):
    """Atributo comportamental concreto usado p/ gerar a persona (rótulo + valor)."""

    nome: str
    valor: str


class PsicologiaDetalhe(BaseModel):
    tensaoCentral: Optional[str] = None
    objetivosMotivacoes: Optional[str] = None
    vulnerabilidadesMedos: Optional[str] = None


class B2BDetalhe(BaseModel):
    caracteristicasEmpresa: Optional[str] = None
    responsabilidadesProfissionais: Optional[str] = None
    processoDecisao: Optional[str] = None
    exposicaoRisco: Optional[str] = None
    ambicaoEvolucao: Optional[str] = None


class PersonaDetalheResponse(BaseModel):
    id: str
    clusterId: Optional[str] = None
    nome: str
    idade: Optional[int] = None
    sexo: Optional[str] = None
    profissao: Optional[str] = None
    cargo: Optional[str] = None
    cidade: Optional[str] = None
    bairro: Optional[str] = None
    classe: Optional[str] = None
    escolaridade: Optional[str] = None
    estadoCivil: Optional[str] = None
    filhos: Optional[int] = None
    idadeFilhos: Optional[str] = None
    rendaFamiliar: Optional[str] = None
    fraseAxioma: Optional[str] = None
    identity: Optional[str] = None
    resumo: Optional[str] = None
    resumoDemografico: Optional[str] = None
    badges: Optional[List[str]] = None
    atributosComportamentais: Optional[List[AtributoComportamentalDetalhe]] = None
    atributosDemograficos: Optional[List[AtributoComportamentalDetalhe]] = None
    atributosFirmograficos: Optional[List[AtributoComportamentalDetalhe]] = None
    narrativa: NarrativaDetalhe
    personalidade: PersonalidadeDetalhe
    axiomas: AxiomasDetalhe
    conhecimento: ConhecimentoDetalhe
    consumo: Optional[ConsumoDetalhe] = None
    comportamento: Optional[ComportamentoDetalhe] = None
    psicologia: Optional[PsicologiaDetalhe] = None
    b2b: Optional[B2BDetalhe] = None
