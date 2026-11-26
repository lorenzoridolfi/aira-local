#!/usr/bin/env python3
"""
Regenera todos os mock files de personas usando Ricardo Mello (id 307) como
template estrutural. Reduz contagens: 20→10 (Ouvintes) e 19→8 (Não Ouvintes).
Demais grupos mantêm contagens. Todos os campos preenchidos com conteúdo mock
genérico mas plausível (low fidelity, structure-first per directive).

Roda do diretório do repo:
    python scripts/rewrite-persona-mocks.py
"""
import os, json, random
from pathlib import Path

random.seed(42)  # determinístico

ROOT = Path(__file__).resolve().parent.parent
MOCKS = ROOT / "apps/web/src/mocks"

# ─────────────────────────────────────────────────────────────
# Pools de conteúdo
# ─────────────────────────────────────────────────────────────

NOMES_MASC = [
    "Bruno César", "Carlos Eduardo", "Diego Vinícius", "Eduardo Takashi",
    "Felipe Augusto", "Gustavo Pereira", "Henrique Alves", "João Pedro",
    "Lucas Ferreira", "Marcelo Souza", "Nicolas Oliveira", "Otávio Mendes",
    "Pedro Henrique", "Rafael Lima", "Sérgio Antunes", "Thiago Macedo",
    "Vinícius Barros", "Wagner Costa", "André Luiz", "Ricardo Bento",
]
NOMES_FEM = [
    "Aline Moreira", "Andressa Mayumi", "Bruna Letícia", "Camila Nunes",
    "Daniela Pires", "Fernanda Mello", "Gabriela Sousa", "Helena Barbosa",
    "Isabela Cardoso", "Juliana Pacheco", "Karen Andrade", "Larissa Vasques",
    "Mariana Tavares", "Natália Reis", "Olívia Castro", "Patrícia Almeida",
    "Renata Moura", "Sabrina Rocha", "Tatiana Lourenço", "Vivian Ramos",
]
SOBRENOMES = [
    "Silva", "Santos", "Oliveira", "Souza", "Lima", "Pereira", "Costa",
    "Ribeiro", "Almeida", "Carvalho", "Gomes", "Martins", "Araújo", "Rocha",
    "Dias", "Cardoso", "Teixeira", "Barbosa", "Moura", "Fernandes",
]

BADGES_POOL = [
    "Maximizador", "Satisfeito", "Baixa tolerância", "Alta tolerância",
    "Racional", "Intuitivo", "Misto", "Vigilante", "Distante", "Curador",
    "Conservador", "Explorador", "Delegador", "Executor", "Controlador",
    "Discreto", "Direto", "Argumentativo", "Pragmático", "Concierge",
    "Streaming", "Curadoria", "Apego à rádio", "Aberto a indie",
    "Avesso ao risco", "Alta impulsividade", "Hipercontrolado",
]

FRASE_AXIOMAS = [
    "O que importa é fazer com método.",
    "Quem cuida cedo evita dor de cabeça depois.",
    "Tempo bem gasto é tempo que volta em paz.",
    "A confiança se constrói com histórico.",
    "Quem tem rotina firme dorme melhor.",
    "Prefiro o caro confiável ao barato instável.",
    "O detalhe é o que separa o profissional do amador.",
    "Cada um na sua função, sem confusão.",
    "Quem corre demais, tropeça em coisa simples.",
    "Não há almoço grátis — algo sempre se paga.",
]

PROFISSOES_POR_GRUPO = {
    "ouvintes-mundo-livre": [
        ("Arquiteta", "Arquiteta sênior"), ("Psicóloga", "Psicóloga clínica"),
        ("Social Media", "Coordenadora"), ("Gerente Comercial", "Gerente"),
        ("Programador", "Desenvolvedor sênior"), ("Técnico em Eletrônica", "Técnico"),
        ("Motorista de aplicativo", "Motorista"), ("Professor de Música", "Professor"),
        ("Designer Gráfico", "Designer"), ("Jornalista", "Repórter"),
    ],
    "nao-ouvintes-mundo-livre": [
        ("Vendedor", "Atendente"), ("Auxiliar Administrativo", "Auxiliar"),
        ("Operador de Caixa", "Operador"), ("Motoboy", "Motoboy"),
        ("Garçom", "Garçom"), ("Manicure", "Manicure"),
        ("Faxineira", "Auxiliar de limpeza"), ("Atendente de Lanchonete", "Atendente"),
    ],
    "nao-ouvem-radio": [
        ("Estudante de Pós", "Mestrando"), ("Cientista de Dados", "Analista"),
        ("Desenvolvedora Mobile", "Dev"), ("Product Manager", "PM"),
        ("Designer UX", "Designer"), ("Engenheira de Software", "Eng. Sênior"),
    ],
    "mecanicos-vibra": [
        ("Mecânico", "Proprietário"), ("Mecânico Diesel", "Especialista"),
        ("Auxiliar Mecânico", "Auxiliar"), ("Mecânico de Carros", "Sócio"),
        ("Mecânico de Motos", "Mecânico"), ("Chefe de Oficina", "Chefe"),
    ],
    "donos-veiculos-vibra": [
        ("Técnico em Eletrônica", "Técnico"), ("Produtor Rural", "Pecuarista"),
        ("Professora Universitária", "Adjunta"), ("Aposentado", "Aposentado"),
    ],
}

CIDADES_POR_GRUPO = {
    "ouvintes-mundo-livre": [("Curitiba", "PR", ["Batel", "Portão", "Juvevê", "Centro", "Água Verde", "Mercês", "Cabral", "Bigorrilho"])],
    "nao-ouvintes-mundo-livre": [("São Paulo", "SP", ["Itaquera", "Tatuapé", "Penha", "Vila Mariana", "Mooca", "Sé"])],
    "nao-ouvem-radio": [("São Paulo", "SP", ["Pinheiros", "Vila Madalena", "Jardins", "Itaim Bibi"])],
    "mecanicos-vibra": [("Rio de Janeiro", "RJ", ["Madureira", "Penha", "Tijuca", "Méier"])],
    "donos-veiculos-vibra": [("Curitiba", "PR", ["Batel", "Centro Cívico", "Boa Vista"])],
}

CLASSES = ["A", "B1", "B2", "C1", "C2"]
ESCOLARIDADES = ["Ensino Médio Completo", "Superior Incompleto", "Superior Completo", "Pós-graduação"]
ESTADOS_CIVIS = ["Solteiro", "Casado", "União estável", "Divorciado"]

# ─────────────────────────────────────────────────────────────
# Templates por grupo (tema do mock)
# ─────────────────────────────────────────────────────────────

TEMA_POR_GRUPO = {
    "ouvintes-mundo-livre": {
        "label": "Ouvintes Mundo Livre",
        "tema_curto": "ouvintes da Mundo Livre FM",
        "ref_culturais": [
            "Mundo Livre FM como trilha do cotidiano",
            "Curadoria musical alternativa",
            "Locução próxima e identificável",
            "Curitiba urbana e profissionalizada",
            "Rádio no carro como ritual de transição",
            "Preferência por curadoria em vez de algoritmo",
        ],
        "expert_topics": ["Hábitos de escuta", "Curadoria musical", "Rotina de deslocamento urbano"],
        "intermediate_topics": ["Tendências de podcast", "Cultura local", "Comunicação corporativa"],
        "ignorant_topics": ["Tecnologia de streaming", "Algoritmos de recomendação", "Programação avançada"],
    },
    "nao-ouvintes-mundo-livre": {
        "label": "Não Ouvintes Mundo Livre",
        "tema_curto": "não ouvintes da Mundo Livre FM",
        "ref_culturais": [
            "Rádio popular como pano de fundo",
            "Streaming gratuito como descoberta musical",
            "Cultura do sertanejo, funk e pagode",
            "Cidade de São Paulo periférica",
            "Música como companhia em trabalho repetitivo",
            "Preferência por playlist algorítmica",
        ],
        "expert_topics": ["Atendimento direto ao cliente", "Operação de rotina", "Logística urbana"],
        "intermediate_topics": ["Aplicativos de streaming", "Redes sociais populares", "Uso de smartphone"],
        "ignorant_topics": ["Curadoria editorial", "Rádios alternativas", "Cultura indie"],
    },
    "nao-ouvem-radio": {
        "label": "Não Ouvem Rádio",
        "tema_curto": "pessoas que não consomem rádio",
        "ref_culturais": [
            "Spotify e Apple Music como base do consumo musical",
            "Podcasts como substituto do rádio",
            "Cultura digital de São Paulo",
            "Vila Madalena, Pinheiros, espaços de coworking",
            "Música como ambiente de trabalho focado",
            "Preferência por on-demand absoluto",
        ],
        "expert_topics": ["Tecnologia digital", "Produto e UX", "Cultura de startup"],
        "intermediate_topics": ["Tendências de mercado", "Cultura pop internacional", "Sustentabilidade"],
        "ignorant_topics": ["Rádio FM", "Programação linear", "Cultura broadcast tradicional"],
    },
    "mecanicos-vibra": {
        "label": "Mecânicos Vibra",
        "tema_curto": "mecânicos que recomendam lubrificantes Vibra",
        "ref_culturais": [
            "Oficina como extensão da casa",
            "Confiança construída no boca a boca",
            "Cultura do trabalho braçal especializado",
            "Bairros operários do Rio de Janeiro",
            "Rádio AM como companhia da oficina",
            "Marcas brasileiras como sinal de confiança",
        ],
        "expert_topics": ["Mecânica automotiva", "Lubrificantes e fluídos", "Diagnóstico de problemas"],
        "intermediate_topics": ["Eletrônica embarcada básica", "Gestão de oficina pequena", "Atendimento ao cliente"],
        "ignorant_topics": ["Marketing digital", "ERP e gestão financeira", "Inglês técnico"],
    },
    "donos-veiculos-vibra": {
        "label": "Donos de Veículos Vibra",
        "tema_curto": "donos de veículos com hábito de manutenção preventiva",
        "ref_culturais": [
            "Carro como patrimônio familiar",
            "Manutenção preventiva como cuidado",
            "Curitiba e cidades médias do sul",
            "Cultura do 'cuidar do meu' como valor",
            "Posto de confiança como hábito de longa data",
            "Vinheta de rádio AM como nostalgia",
        ],
        "expert_topics": ["Manutenção preventiva", "Custos operacionais de veículo", "Roteiros familiares"],
        "intermediate_topics": ["Mercado de combustível", "Comparação de marcas", "Aplicativos de oficina"],
        "ignorant_topics": ["Veículos elétricos", "Conectividade veicular", "Cultura urbana de aplicativo"],
    },
}

# ─────────────────────────────────────────────────────────────
# Funções de geração
# ─────────────────────────────────────────────────────────────

def gerar_nome(sexo, used):
    """Nome único PT-BR (Primeiro + Sobrenome)."""
    pool = NOMES_MASC if sexo == "Masculino" else NOMES_FEM
    while True:
        primeiro = random.choice(pool)
        sob = random.choice(SOBRENOMES)
        nome = f"{primeiro} {sob}"
        if nome not in used:
            used.add(nome)
            return nome

def geracao_de_idade(idade):
    if idade < 28: return "Geração Z"
    if idade < 44: return "Millennial"
    if idade < 60: return "Geração X"
    return "Boomer"

def renda_para_classe(c):
    return {
        "A": "R$ 24.000", "B1": "R$ 14.000", "B2": "R$ 8.000",
        "C1": "R$ 4.500", "C2": "R$ 3.200",
    }.get(c, "R$ 5.000")

def gerar_persona(idx, cluster_id, group_offset):
    """Gera 1 persona com todos os campos."""
    tema = TEMA_POR_GRUPO[cluster_id]
    sexo = random.choice(["Masculino", "Feminino"])
    profissao, cargo = random.choice(PROFISSOES_POR_GRUPO[cluster_id])
    cidade_t = CIDADES_POR_GRUPO[cluster_id][0]
    cidade = f"{cidade_t[0]}, {cidade_t[1]}"
    bairro = random.choice(cidade_t[2])
    idade = random.randint(22, 60)
    classe = random.choice(CLASSES)
    escol = random.choice(ESCOLARIDADES)
    civil = random.choice(ESTADOS_CIVIS)
    filhos = random.choice([0, 0, 1, 2, 2, 3])
    used_nomes = set()
    nome = gerar_nome(sexo, used_nomes)

    # Geração-relativa para narrativas
    geracao = geracao_de_idade(idade)
    ano_atual = 2026
    ano_nasc = ano_atual - idade

    # OCEAN — valores plausíveis 0.2–0.85
    ocean = {
        "openness": round(random.uniform(0.35, 0.85), 2),
        "conscientiousness": round(random.uniform(0.45, 0.88), 2),
        "extraversion": round(random.uniform(0.25, 0.78), 2),
        "agreeableness": round(random.uniform(0.40, 0.85), 2),
        "neuroticism": round(random.uniform(0.20, 0.65), 2),
    }

    # Badges — sempre comportamentais, rotacionando o pool
    badges = random.sample(BADGES_POOL, 5)

    return {
        "id": group_offset + idx,
        "clusterId": cluster_id,
        "nome": nome,
        "idade": idade,
        "sexo": sexo,
        "classe": classe,
        "escolaridade": escol,
        "estadoCivil": civil,
        "filhos": filhos,
        "profissao": profissao,
        "cidade": cidade,
        "resumo": f"{nome.split()[0]} é {profissao.lower()} com {idade} anos, perfil pragmático no contexto de {tema['tema_curto']}. Busca equilíbrio entre rotina exigente e momentos de descompressão.",
        "bairro": bairro,
        "cargo": cargo,
        "rendaFamiliar": renda_para_classe(classe),
        "idadeFilhos": "5 anos, 8 anos" if filhos >= 2 else ("4 anos" if filhos == 1 else ""),
        "identity": f"{nome.split()[0]} {idade} anos: {profissao.lower()} que valoriza método e busca decisões com cuidado, sem se prender a opiniões alheias.",
        "fraseAxioma": random.choice(FRASE_AXIOMAS),
        "badges": badges,
        "resumoDemografico": f"{nome.split()[0]} tem {idade} anos, é {civil.lower()}{', com filhos' if filhos > 0 else ''}, mora em {bairro}, {cidade}. Atua como {profissao.lower()} no cargo de {cargo.lower()}, escolaridade {escol.lower()} e renda familiar de {renda_para_classe(classe)}. Classe {classe}.",
        "narrativa": {
            "resumo": f"A trajetória de {nome.split()[0]} é marcada por consolidação gradual entre carreira e vida pessoal. Cresceu cercado pelo contexto de {tema['tema_curto']}, e ao longo dos anos foi ajustando hábitos para conciliar exigência profissional com momentos de pausa. Hoje busca rotina previsível e relações que se sustentem com pouco atrito.",
            "expressaoComunicacao": f"Comunica-se em tom direto e objetivo. Usa frases curtas, evita rodeios e prefere encerrar pontos antes de abrir outros. Quando contrariado, escuta atentamente antes de responder. Bordões discretos como \"vamos ver o que dá pra fazer\" e \"o que vem primeiro\" indicam preferência pelo prático.",
            "detalhesHumanizadores": f"Tem rotinas pequenas que marca como inegociáveis — café da manhã com fruta, caminhada curta antes do expediente, sempre o mesmo banco em restaurante de confiança. Coleção pequena de objetos cotidianos cuidadosamente escolhidos. Detesta ser interrompido em conversa importante.",
            "statusAtual": f"{nome} vive uma fase de consolidação profissional e pessoal. Aos {idade} anos, {civil.lower()}{(', com ' + str(filhos) + ' filho(s)') if filhos > 0 else ''}, mora em {bairro} e atua como {profissao.lower()} ({cargo.lower()}). Rotina estável, padrão de vida classe {classe}, com prioridades distribuídas entre trabalho, família e momentos de descompressão.",
            "timeline": [
                {"ano": ano_nasc, "eventoTipo": "Personal", "descricao": f"Nascimento em {cidade_t[0]}, em família que valorizava estudo e estabilidade. Cresceu em ambiente urbano com referências locais.", "impacto": "Base de disciplina e responsabilidade desde cedo."},
                {"ano": ano_nasc + 7, "eventoTipo": "Personal", "descricao": "Entrada na vida escolar, fase em que desenvolveu hábito de organização e gosto pela leitura.", "impacto": "Senso de método consolidado na infância."},
                {"ano": ano_nasc + 17, "eventoTipo": "Educational", "descricao": "Conclusão do ensino médio e escolha profissional, motivada pela combinação entre prestígio e estabilidade da carreira.", "impacto": "Direção clara e compromisso com longo prazo."},
                {"ano": ano_nasc + 22, "eventoTipo": "Professional", "descricao": f"Início da carreira como {profissao.lower()}, em ambiente exigente que ensinou a importância de prazos e relacionamento profissional.", "impacto": "Formação do reflexo de exigir qualidade."},
                {"ano": ano_nasc + 28, "eventoTipo": "Personal", "descricao": "Construção de relacionamento de longo prazo, parceria baseada em alinhamento de rotinas e valores compartilhados.", "impacto": "Estabilidade afetiva e ampliação do senso de família."},
                {"ano": ano_nasc + 36, "eventoTipo": "Professional", "descricao": f"Promoção a {cargo.lower()}, ampliando responsabilidade técnica e estratégica.", "impacto": "Validação do estilo discreto e técnico."},
                {"ano": ano_atual, "eventoTipo": "Status", "descricao": f"Aos {idade} anos, {profissao.lower()} consolidado, vivendo em {bairro} com rotina estável e foco em sustentar o que construiu.", "impacto": "Fase de maturidade com previsibilidade controlada."},
            ],
            "relacionamentos": [
                {"nome": f"Parceiro(a) de {nome.split()[0]}", "relacao": "Cônjuge" if civil in ["Casado", "União estável"] else "Companheiro(a) próximo(a)", "dinamica": "Parceria baseada em alinhamento de rotinas exigentes e divisão clara de responsabilidades. Filtro de confiança nas decisões cotidianas."},
                {"nome": "Familiar próximo", "relacao": "Família de origem", "dinamica": "Vínculo de longa data, ancorado em valores partilhados sobre cuidado e responsabilidade."},
                {"nome": "Colega-mentor profissional", "relacao": "Mentor", "dinamica": "Referência técnica e emocional na carreira. Relação baseada em confiança e divisão de áreas de atuação."},
            ],
            "geracao": geracao,
            "referenciasCulturais": tema["ref_culturais"][:6],
        },
        "personalidade": {
            "ocean": ocean,
            "resumo": f"{nome.split()[0]} opera com perfil equilibrado, combinando conscienciosidade {('alta' if ocean['conscientiousness'] > 0.7 else 'mediana')} com {('forte' if ocean['neuroticism'] > 0.5 else 'baixo')} grau de neuroticismo. Tolerância a risco {('alta' if ocean['openness'] > 0.7 else 'moderada')} e racionalidade equilibrada. Em decisões, é {('maximizador' if ocean['conscientiousness'] > 0.7 else 'satisfeito')} e {('racional' if ocean['conscientiousness'] > 0.6 else 'misto')}, priorizando consistência e cuidado.",
        },
        "axiomas": {
            "resumo": f"Para {nome.split()[0]}, a vida funcional depende de método e consistência. Seus axiomas centrais sustentam que resultados sólidos nascem de rotina firme e relações cuidadas ao longo do tempo. Rejeita a pressa sem critério, a improvisação como padrão e qualquer ruptura do compromisso firmado.",
            "visaoMundo": f"A pessoa enxerga a vida como uma construção gradual em que estabilidade, planejamento e presença valem mais do que aparência ou velocidade. Para ela, agir com método, ouvir antes de falar e sustentar compromissos vale mais do que correr ou prometer demais.",
            "valoresCentrais": ["método", "estabilidade", "planejamento", "credibilidade", "compromisso", "presença", "cuidado", "consistência", "longo prazo", "respeito ao tempo"],
            "antiValores": ["impulsividade", "pressa sem critério", "promessas vazias", "inconstância", "superficialidade", "exibicionismo", "desorganização", "cobrança cega por velocidade", "ausência no que importa"],
            "principiosEticos": ["cumprir o que promete", "agir com responsabilidade", "valorizar a verdade prática", "respeitar o tempo do outro", "liderar com presença", "ouvir antes de se posicionar", "preservar relações"],
            "prioridadesVida": ["manter relações duradouras", "carreira sólida e consistente", "preservar credibilidade", "viver com organização", "agir com método"],
        },
        "conhecimento": {
            "pontos": [
                "Especialização",
                "Leitura de contexto",
                "Delegação consciente",
                "Pontos cegos",
                "Aprendizado seletivo",
            ],
            "expertTopics": tema["expert_topics"],
            "intermediateTopics": tema["intermediate_topics"],
            "ignorantTopics": tema["ignorant_topics"],
            "velocidadeAprendizado": "Média (investe em domínio quando necessário)",
            "conscienciaMarca": "Alta — prefere marcas com histórico confiável",
        },
        "consumo": {
            "resumo": f"O consumo de {nome.split()[0]} reflete busca por previsibilidade e qualidade comprovada. Mantém rotinas de compra com fornecedores conhecidos, prioriza serviços com garantia explícita e tem aversão ao varejo de massa. No digital, consome conteúdo curado por canais de confiança em vez de algoritmos.",
        },
        "comportamento": {
            "resumo": f"A rotina de {nome.split()[0]} é organizada para mitigar atritos e maximizar previsibilidade. Suas necessidades básicas exigem qualidade comprovada e uso de insumos originais. Reage com frustração quando precisa mediar falhas do amadorismo ou da informalidade. Comporta-se como gestor da própria rotina.",
            "ganhos": [
                "Ter um único interlocutor responsável por resolver problemas",
                "Receber relatórios curtos e diretos sobre serviços contratados",
                "Sair de casa sabendo que nada vai exigir atenção urgente até a noite",
            ],
            "dores": [
                "Esperar retorno de prestador que prometeu sem cumprir prazo",
                "Descobrir que o 'jeitinho' barato gerou conta maior depois",
                "Ter que explicar duas vezes a mesma especificação técnica",
            ],
            "necessidades": [
                "Garantia escrita que cubra falha do executor, não só do material",
                "Visibilidade de status do serviço em tempo real",
                "Filtro confiável de prestadores antes de qualquer primeira contratação",
            ],
        },
        "psicologia": {
            "tensaoCentral": f"Deseja a previsibilidade absoluta da rotina e a manutenção do que construiu, mas lida com o medo de que o amadorismo e a ineficiência das pessoas destruam o equilíbrio frágil da agenda.",
            "vulnerabilidadesMedos": f"Seus medos mais palpáveis são imprevistos, quebras e atrasos, que interpreta não apenas como incômodos passageiros, mas como ameaças à capacidade de produzir e prover. Sente-se inseguro quando não consegue rastrear a origem de um serviço ou produto.",
            "objetivosMotivacoes": f"Objetivos práticos consistem na blindagem da agenda e na manutenção do patrimônio físico. Motivação psicológica: segurança absoluta da família e preservação do status produtivo. Quer que problemas operacionais desapareçam antes de chegar a ele, permitindo dedicação às questões complexas.",
        },
    }

# ─────────────────────────────────────────────────────────────
# Serialização TS
# ─────────────────────────────────────────────────────────────

def ts_str(s):
    """Escapa string para TS literal."""
    return '"' + s.replace("\\", "\\\\").replace('"', '\\"') + '"'

def to_ts(value, indent=2):
    """Serializa valor Python pra TS literal."""
    pad = "  " * indent
    inner = "  " * (indent + 1)
    if isinstance(value, str):
        return ts_str(value)
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return str(value)
    if value is None:
        return "null"
    if isinstance(value, list):
        if not value:
            return "[]"
        items = [to_ts(v, indent + 1) for v in value]
        # Lista de strings cabe inline
        if all(isinstance(v, (str, int, float, bool)) for v in value):
            joined = ", ".join(items)
            if len(joined) < 100:
                return "[" + joined + "]"
        return "[\n" + ",\n".join(inner + i for i in items) + ",\n" + pad + "]"
    if isinstance(value, dict):
        if not value:
            return "{}"
        lines = []
        for k, v in value.items():
            lines.append(f"{inner}{k}: {to_ts(v, indent + 1)}")
        return "{\n" + ",\n".join(lines) + ",\n" + pad + "}"
    raise TypeError(f"can't serialize {type(value)}")

def persona_to_ts(p):
    return to_ts(p, indent=1)

# ─────────────────────────────────────────────────────────────
# Ricardo Mello — hardcoded verbatim (preserva o reference mock)
# ─────────────────────────────────────────────────────────────

RICARDO_BLOCK = '''  {
    id: 307,
    clusterId: "ouvintes-mundo-livre",
    nome: "Ricardo Mello",
    idade: 42,
    sexo: "Masculino",
    classe: "A",
    escolaridade: "Superior Completo",
    estadoCivil: "Casado",
    filhos: 2,
    profissao: "Advogado",
    cidade: "São Paulo, SP",
    resumo: "Ricardo é um sócio de escritório que delega sua vida pessoal a especialistas de confiança; ele deseja o controle absoluto de seu tempo, mas vive a preocupação constante com falhas operacionais que possam desorganizar sua rotina.",
    bairro: "Itaim Bibi",
    cargo: "Sócio",
    rendaFamiliar: "R$ 24.000",
    idadeFilhos: "",
    identity: "Sócio sênior que terceiriza tudo para preservar a previsibilidade da agenda — e desconfia de qualquer serviço sem garantia escrita.",
    fraseAxioma: "Paz de espírito se compra com a marca certa.",
    badges: ["Maximizador", "Baixa tolerância", "Racional", "Delegador", "Concierge"],
    resumoDemografico: "Ricardo tem 42 anos, é casado e pai de dois filhos pequenos. Vive no Itaim Bibi, em São Paulo, formado em Direito pela USP, e atua como sócio sênior em escritório da Faria Lima especializado em fusões e aquisições. A renda familiar de R$ 24 mil sustenta um padrão classe A com colégio bilíngue, plano de saúde premium e sedã alemão.",
    narrativa: {
      resumo: "Sua trajetória é pautada pela transição do desgaste operacional para a delegação quase total. Desde os tempos de graduação na USP nos anos 90, quando lidava com oficinas informais, Ricardo aprendeu na prática que o amadorismo custa seu tempo. Um princípio de burnout em 2012 e a chegada à sociedade sênior o forçaram a terceirizar a resolução de problemas domésticos. Após um incidente recente em que peças paralelas causaram uma pane no carro da esposa, sua visão de mundo endureceu, guiando-se pelo axioma de que a paz de espírito só é obtida contratando as marcas e os especialistas certos.",
      expressaoComunicacao: "Fala em tom sóbrio, com sentenças curtas e enunciado direto. Usa termos técnicos com parcimônia — só quando o interlocutor já os domina. Tem bordões discretos como \\"vamos ver se compensa o desgaste\\" e \\"em quem você confiou pra fazer isso?\\". Quando contrariado, baixa o volume em vez de subir — sinal de que está calculando a saída.",
      detalhesHumanizadores: "Acorda 5h40 sem despertador. Toma café espresso na Lattissima em um copo Bodum específico — qualquer outro \\"não rende igual\\". Tem uma coleção pequena de canetas Pilot Custom 823 que usa só pra assinar contratos físicos. Detesta meia que escorrega. Conhece o nome do filho do manobrista do Iguatemi e tira foto do velocímetro do carro toda vez que enche o tanque, \\"pra acompanhar consumo\\".",
      statusAtual: "Ricardo Mello vive uma fase de plena consolidação profissional. Aos 42 anos, casado e pai de dois filhos pequenos, mora no Itaim Bibi e atua como sócio sênior em escritório da Faria Lima especializado em fusões e aquisições. A renda familiar de R$ 24 mil sustenta um padrão classe A com colégio bilíngue, plano de saúde premium, sedã alemão e uma rotina blindada por concierge e serviços on-demand. O cotidiano gira em torno de proteger a agenda contra qualquer atrito operacional.",
      timeline: [
        { ano: 1984, eventoTipo: "Personal", descricao: "Nascimento em São Paulo, em família de classe média alta com perfil tradicional e foco em educação formal. Cresceu em ambiente urbano com referências culturais paulistanas e contato cedo com a rotina disciplinada da capital.", impacto: "Base de previsibilidade, ordem e expectativa de retorno por esforço." },
        { ano: 2002, eventoTipo: "Educational", descricao: "Concluiu o ensino médio em colégio tradicional e iniciou cursinho focado em Direito. Decisão movida pela combinação entre argumentação técnica, prestígio profissional e a percepção de que ali havia rota de longo prazo com pouco risco.", impacto: "Senso de direção clara e compromisso com um projeto de carreira estável." },
        { ano: 2003, eventoTipo: "Educational", descricao: "Ingressou na Faculdade de Direito da USP. Durante a graduação descobriu afinidade com raciocínio estratégico e contratos — preferia a sala de negociação ao tribunal performático.", impacto: "Consolidação da vocação por mediar valor entre partes em vez de litigar." },
        { ano: 2005, eventoTipo: "Professional", descricao: "Primeiro estágio em escritório de advocacia empresarial em São Paulo. Convivendo com prazos apertados e clientes corporativos, aprendeu cedo que o amadorismo de prestadores cobra caro em tempo e reputação.", impacto: "Formação do reflexo de exigir histórico e garantia antes de delegar." },
        { ano: 2008, eventoTipo: "Professional", descricao: "Concluiu a graduação e foi aprovado na OAB. Entrou como associado em escritório da Faria Lima atuando em M&A e compliance corporativo.", impacto: "Entrada formal no circuito de alta exigência técnica e responsabilidade direta sobre valores grandes." },
        { ano: 2010, eventoTipo: "Personal", descricao: "Iniciou relacionamento com Marina, então gerente de produto. A relação se firmou pela compatibilidade de rotinas exigentes e por uma visão compartilhada de planejamento de longo prazo.", impacto: "Encontro de uma parceira capaz de alinhar agenda, valores e ambição." },
        { ano: 2012, eventoTipo: "Life-Changing", descricao: "Quadro de pré-burnout no fechamento de uma operação complexa. Após orientação médica, contratou pela primeira vez um serviço de concierge doméstico — marco fundador da estratégia de terceirização da vida pessoal.", impacto: "Cristalização do axioma \\'paz de espírito se compra com a marca certa\\'." },
        { ano: 2014, eventoTipo: "Personal", descricao: "Casou-se com Marina em cerimônia pequena. Mudou-se com ela para um apartamento no Itaim Bibi, próximo ao escritório e a serviços de apoio rotineiro.", impacto: "Estruturação definitiva da vida adulta em torno da previsibilidade logística." },
        { ano: 2017, eventoTipo: "Personal", descricao: "Nascimento do primeiro filho, Henrique. A paternidade reorganizou prioridades e estendeu a lógica de delegação também à educação e saúde — sempre via prestadores indicados por pares de confiança.", impacto: "Aprofundamento da seletividade com fornecedores e do controle sobre a rotina familiar." },
        { ano: 2020, eventoTipo: "Life-Changing", descricao: "Durante o pico da pandemia, geriu remotamente uma operação de M&A travada por compliance internacional. A experiência reforçou o apreço por sistemas redundantes e contratos rigorosos.", impacto: "Endurecimento da postura de exigir garantias explícitas em qualquer contratação." },
        { ano: 2021, eventoTipo: "Personal", descricao: "Nascimento do segundo filho, Tomás. A dinâmica familiar passou a depender ainda mais de babá fixa, motorista e plataforma de gestão doméstica.", impacto: "Ampliação da operação logística pessoal — agora um pequeno \\'escritório dentro de casa\\'." },
        { ano: 2023, eventoTipo: "Professional", descricao: "Tornou-se sócio sênior do escritório após série de operações bem-sucedidas. A sociedade ampliou a responsabilidade estratégica e o vínculo com clientes de patrimônio elevado.", impacto: "Validação institucional do estilo discreto, técnico e de baixíssimo erro operacional." },
        { ano: 2025, eventoTipo: "Personal", descricao: "Incidente com peças paralelas instaladas por oficina não-autorizada causou pane no carro de Marina em viagem familiar. O episódio fechou o ciclo: nunca mais tolerar prestador sem histórico verificável.", impacto: "Atualização final da visão de mundo — desconfiança preventiva como padrão operacional." },
        { ano: 2026, eventoTipo: "Status", descricao: "Aos 42 anos, sócio sênior em escritório da Faria Lima, casado, pai de Henrique (8) e Tomás (4). Mora no Itaim Bibi, mantém rotina blindada por concierge, fones com cancelamento de ruído, valet e prestadores referendados. Ouve a Mundo Livre no carro no trajeto Itaim ↔ Faria Lima — único nicho onde ainda aceita curadoria externa sem checar histórico.", impacto: "Fase de máxima previsibilidade controlada — qualquer fricção é tratada como ameaça à produtividade." },
      ],
      relacionamentos: [
        { nome: "Marina Mello", relacao: "Esposa", dinamica: "Gerente de produto sênior. Parceria construída sobre alinhamento de agendas exigentes, divisão clara de responsabilidades e visão compartilhada de delegação. Marina é o filtro de confiança nas decisões de prestadores domésticos." },
        { nome: "Henrique Mello", relacao: "Filho mais velho (8 anos)", dinamica: "Estuda em colégio bilíngue do Itaim. Ricardo é pai presente nos rituais (jantar, fim de semana) mas terceiriza logística (transporte, atividades extras) via babá fixa." },
        { nome: "Tomás Mello", relacao: "Filho mais novo (4 anos)", dinamica: "Convivência diária mediada pela rotina de creche premium e babá. Ricardo trata cada decisão sobre Tomás com o mesmo rigor que aplica em contratos profissionais." },
        { nome: "Fernando Azevedo", relacao: "Sócio fundador do escritório", dinamica: "Mentor e referência técnica. Relação baseada em confiança absoluta e divisão de áreas — Fernando cuida da face institucional, Ricardo das operações complexas." },
      ],
      geracao: "Millennial",
      referenciasCulturais: [
        "Faculdade de Direito da USP como rito de passagem",
        "Rotina escritório-família-academia na Faria Lima e Itaim Bibi",
        "Concierge doméstico e serviços on-demand como infraestrutura básica",
        "Sedã alemão com tag RFID e fones com cancelamento de ruído",
        "Mundo Livre FM no trajeto diário — curadoria musical aceita sem checagem",
        "Cultura corporativa de M&A com baixíssima tolerância a erro operacional",
      ],
    },
    personalidade: {
      ocean: { openness: 0.74, conscientiousness: 0.86, extraversion: 0.38, agreeableness: 0.67, neuroticism: 0.34 },
      resumo: "Ricardo opera sob um estado de vigilância contínua, combinando altíssima conscienciosidade com um forte grau de neuroticismo. Ele possui baixíssima tolerância ao risco e quase nenhuma paciência para interações informais. Em sua tomada de decisão, ele é extremamente maximizador e racional, priorizando tradição, segurança e conformidade técnica. Ele não busca relacionamentos afetuosos com prestadores de serviço, preferindo interações estritamente baseadas em contratos, garantias e eficiência.",
    },
    axiomas: {
      resumo: "Para Ricardo, a vida funcional depende de blindar a rotina contra o amadorismo. Seus axiomas centrais sustentam que paz de espírito só existe quando há contrato, garantia e marca certa por trás de cada serviço. Ele rejeita o \\'jeitinho\\', a improvisação e a informalidade — tudo o que ameace a previsibilidade da agenda ou a integridade do patrimônio. A confiança não é dada por simpatia, e sim por histórico documentado e referências verificáveis.",
      visaoMundo: "Ricardo opera sob um estado de vigilância contínua, combinando altíssima conscienciosidade com um forte grau de neuroticismo. Ele possui baixíssima tolerância ao risco e quase nenhuma paciência para interações informais. Em sua tomada de decisão, ele é extremamente maximizador e racional, priorizando tradição, segurança e conformidade técnica. Ele não busca relacionamentos afetuosos com prestadores de serviço, preferindo interações estritamente baseadas em contratos, garantias e eficiência.",
      valoresCentrais: ["controle", "previsibilidade", "delegação", "garantia", "histórico documentado", "discrição", "eficiência", "tradição", "conformidade técnica", "marca certa", "rastreabilidade", "segurança da família"],
      antiValores: ["amadorismo", "\\'jeitinho\\'", "improvisação", "informalidade", "atraso", "promessa sem registro", "varejo de massa", "caos logístico", "afetuosidade com prestador", "ambiguidade contratual", "barganha sem cláusula", "exposição desnecessária"],
      principiosEticos: ["contratar quem tem histórico verificável", "delegar com instruções claras e prazo", "exigir garantia por escrito", "manter agenda blindada de imprevistos", "preferir o caro confiável ao barato instável", "documentar interação relevante", "evitar dependência de um único fornecedor", "respeitar o tempo do especialista", "investir em camadas redundantes de segurança", "preservar status produtivo"],
      prioridadesVida: ["segurança absoluta da família", "preservação do status produtivo", "controle da agenda diária", "manutenção perfeita do patrimônio", "tempo de qualidade com filhos e esposa", "previsibilidade logística", "blindagem contra amadorismo", "delegação confiável"],
    },
    conhecimento: {
      pontos: ["Especialização", "Olhar clínico e cobrança", "Mestre da delegação", "Aversão ao trabalho manual", "Blindagem contratual"],
      expertTopics: ["Fusões e aquisições", "Compliance corporativo", "Negociação de contrato", "Leitura crítica de relatório técnico"],
      intermediateTopics: ["Indicadores macroeconômicos", "Curadoria de prestadores premium", "Logística de concierge"],
      ignorantTopics: ["Mecânica automotiva", "Reparos domésticos", "Química de lubrificantes", "Marcenaria amadora"],
      velocidadeAprendizado: "Média (só investe em domínio quando é necessário pra delegar bem)",
      conscienciaMarca: "Alta — só consome marca com histórico e canal de garantia próprio",
    },
    consumo: {
      resumo: "O consumo de Ricardo reflete a busca por previsibilidade logística. Ele frequenta a Barbearia Corleone aos sábados e compra pães artesanais e vinhos no St. Marche da Praça Panamericana. No ambiente digital, consome podcasts de economia no Spotify e notícias corporativas no LinkedIn durante o trânsito até a Faria Lima. Ele depende de seu fone com cancelamento de ruído para focar e tem um apego funcional à tag RFID de couro que libera a entrada da garagem, símbolo de segurança e isolamento. Rejeita o caos do transporte público ou do varejo de massa, optando pelo valet do Shopping Iguatemi e serviços on-demand.",
    },
    comportamento: {
      resumo: "Sua rotina é organizada para mitigar qualquer atrito burocrático. Suas necessidades básicas exigem garantias estendidas, atendimento via concierge e o uso exclusivo de insumos originais. Ele sofre e se irrita desproporcionalmente quando precisa mediar falhas geradas pelo amadorismo ou pelo chamado \\'jeitinho\\'. Em suma, Ricardo se comporta como um gestor de sua própria rotina, pagando o valor que for necessário para que serviços fluam em segundo plano, sem demandar sua supervisão microscópica.",
      ganhos: [
        "Ter um único interlocutor responsável por resolver problemas domésticos",
        "Receber relatórios curtos com \\'antes\\' e \\'depois\\' do serviço prestado",
        "Sair de casa sabendo que nada vai exigir atenção urgente até a noite",
      ],
      dores: [
        "Esperar retorno de prestador que prometeu sem cumprir prazo",
        "Descobrir que o \\'jeitinho\\' barato gerou conta maior depois",
        "Ter que explicar duas vezes uma especificação técnica simples",
      ],
      necessidades: [
        "Garantia escrita que cubra falha do executor, não só do material",
        "Visibilidade de status do serviço em tempo real, sem precisar perguntar",
        "Filtro confiável de prestadores antes de qualquer primeira contratação",
      ],
    },
    psicologia: {
      tensaoCentral: "Deseja a hiperconveniência e o funcionamento silencioso e impecável de todo o seu patrimônio, mas lida com o medo de que o amadorismo e a ineficiência das pessoas destruam a previsibilidade de sua agenda lotada.",
      vulnerabilidadesMedos: "O estresse crônico originado de seu burnout o deixou vulnerável à perda de controle logístico. Seus medos mais palpáveis são imprevistos, quebras e atrasos, que ele interpreta não apenas como incômodos passageiros, mas como ameaças à sua capacidade de produzir e prover segurança. Ele se sente particularmente inseguro quando não consegue rastrear a origem de um serviço ou produto, reagindo com defensividade e desconfiança diante do que julga não ser transparente.",
      objetivosMotivacoes: "Seus objetivos práticos consistem na blindagem de sua agenda diária e na manutenção perfeita de seu patrimônio físico. Sua motivação psicológica é a segurança absoluta da família e a preservação do status produtivo: ele quer que os problemas domésticos e de manutenção desapareçam antes que cheguem a ele, permitindo que dedique sua energia apenas às questões complexas do trabalho e ao convívio com seus filhos e esposa.",
    },
  }'''

# ─────────────────────────────────────────────────────────────
# Geração por grupo
# ─────────────────────────────────────────────────────────────

GRUPOS = [
    ("ouvintes-mundo-livre", "MOCK_PERSONAS_OUVINTES_MUNDO_LIVRE", 300, 10),
    ("nao-ouvintes-mundo-livre", "MOCK_PERSONAS_NAO_OUVINTES_MUNDO_LIVRE", 100, 8),
    ("nao-ouvem-radio", "MOCK_PERSONAS_NAO_OUVEM_RADIO", 200, 6),
    ("mecanicos-vibra", "MOCK_PERSONAS_MECANICOS_VIBRA", 400, 6),
    ("donos-veiculos-vibra", "MOCK_PERSONAS_DONOS_VEICULOS_VIBRA", 500, 4),
]

FILES = {
    "ouvintes-mundo-livre": "personas-ouvintes-mundo-livre-mock-data.ts",
    "nao-ouvintes-mundo-livre": "personas-nao-ouvintes-mock-data.ts",
    "nao-ouvem-radio": "personas-nao-ouvem-radio-mock-data.ts",
    "mecanicos-vibra": "personas-mecanicos-vibra-mock-data.ts",
    "donos-veiculos-vibra": "personas-donos-veiculos-vibra-mock-data.ts",
}

def gerar_grupo(cluster_id, var_name, offset, count):
    """Gera o conteúdo TS do array de personas pra um grupo."""
    personas_ts = []

    # Ouvintes: Ricardo verbatim como primeiro
    if cluster_id == "ouvintes-mundo-livre":
        personas_ts.append(RICARDO_BLOCK)
        # Gerar restantes com IDs diferentes de 307
        gerados = 0
        idx = 1
        while gerados < count - 1:
            persona_id = offset + idx
            if persona_id == 307:
                idx += 1
                continue
            p = gerar_persona(idx, cluster_id, offset)
            p["id"] = persona_id
            personas_ts.append(persona_to_ts(p))
            gerados += 1
            idx += 1
    else:
        for i in range(1, count + 1):
            p = gerar_persona(i, cluster_id, offset)
            personas_ts.append(persona_to_ts(p))

    body = ",\n".join(personas_ts) + ",\n"
    header = f'''// @mock - remove when real API is connected
// Personas do grupo "{TEMA_POR_GRUPO[cluster_id]["label"]}" ({count} personas)
// Geradas automaticamente via scripts/rewrite-persona-mocks.py — não editar à mão.
import type {{ PersonaProfile }} from "@/features/users/types";

export const {var_name}: PersonaProfile[] = [
{body}];
'''
    return header

# ─────────────────────────────────────────────────────────────
# Atualiza persona-groups com novos counts
# ─────────────────────────────────────────────────────────────

def gerar_persona_groups_patch():
    """Reescreve apenas as constantes _IDS pra refletir as novas contagens."""
    counts = {
        "OUVINTES_MUNDO_LIVRE_IDS": (10, 301),
        "NAO_OUVINTES_MUNDO_LIVRE_IDS": (8, 101),
        "NAO_OUVEM_RADIO_IDS": (6, 201),
        "MECANICOS_VIBRA_IDS": (6, 401),
        "DONOS_VEICULOS_VIBRA_IDS": (4, 501),
    }
    return counts

# ─────────────────────────────────────────────────────────────
# Main
# ─────────────────────────────────────────────────────────────

def main():
    for cluster_id, var_name, offset, count in GRUPOS:
        path = MOCKS / FILES[cluster_id]
        content = gerar_grupo(cluster_id, var_name, offset, count)
        path.write_text(content, encoding="utf-8")
        print(f"✓ {FILES[cluster_id]} — {count} personas")

    # Patch persona-groups-mock-data.ts (só ajusta o length dos IDS arrays)
    pg_path = MOCKS / "persona-groups-mock-data.ts"
    pg_text = pg_path.read_text(encoding="utf-8")
    new_lengths = gerar_persona_groups_patch()
    import re
    for var, (length, start) in new_lengths.items():
        pg_text = re.sub(
            rf"const {var} = Array\.from\(\{{ length: \d+ \}}, \(_, i\) => {start} \+ i\);",
            f"const {var} = Array.from({{ length: {length} }}, (_, i) => {start} + i);",
            pg_text,
        )
    pg_path.write_text(pg_text, encoding="utf-8")
    print(f"✓ persona-groups-mock-data.ts — counts atualizados")

if __name__ == "__main__":
    main()
