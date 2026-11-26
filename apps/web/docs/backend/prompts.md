# Prompts — fluxo de geração de personas (legado)

> ⚠️ **Referência histórica.** Este doc descreve os prompts do pipeline 5-camadas do backend legado `aira-personas-back-main`. O pipeline-alvo moderno está em [`plans/01-persona-generation-pipeline.md`](plans/01-persona-generation-pipeline.md) — manter este arquivo como referência dos prompts originais até a implementação do Plano 01 estar concluída.

Sequência por persona: **Etapa 1** (1 call para N perfis) → **2.1 → 2.2 → 2.3 → 2.4 → 2.5** (5 calls por persona). Total: `1 + 5·N` chamadas LLM.

---

## Etapa 0 — Interpretar pesquisa demográfica (opcional)

`temperature=0.3`

**system**

```
Você gera descrições demográficas claras e concisas em português.
```

**user**

```
Você é um analista demográfico. Leia o conteúdo abaixo (pode ser uma tabela, planilha, pesquisa ou relatório demográfico) e gere um RESUMO DESCRITIVO em linguagem natural que servirá como instrução para gerar personas sintéticas.

CONTEÚDO DO ARQUIVO:
{conteudo}

Gere uma descrição clara e concisa (máximo 5 parágrafos curtos) cobrindo:
1. Distribuição de gênero (% masculino / feminino)
2. Faixas etárias e suas proporções
3. Classes sociais e distribuição
4. Ocupações / profissões mais comuns
5. Localizações (cidades, bairros, regiões)
6. Nível de escolaridade

RETORNE APENAS o texto descritivo em português, sem markdown, sem JSON.
Exemplo de formato:
"Gerar personas com 54% homens e 46% mulheres. As idades devem variar entre 19 e 65 anos, com concentração nas faixas de 25-44 anos (52%). ..."
```

---

## Etapa 1 — Perfis básicos (N perfis em 1 call)

`temperature=0`

**system**

```
Você gera perfis demográficos resumidos em JSON.
```

**user**

```
Você é um gerador de perfis demográficos realistas (brasileiros, salvo instrução contrária).
Crie exatamente {quantidade} perfis DISTINTOS seguindo RIGOROSAMENTE as instruções do usuário.

INSTRUÇÕES DO USUÁRIO:
{instrucoes}

Para cada perfil retorne APENAS os campos resumidos abaixo.
NÃO crie narrativa completa nem história de vida — isso será feito depois.

Retorne EXCLUSIVAMENTE um array JSON com {quantidade} objetos neste formato:
[
  {
    "nome_completo": "Nome Sobrenome",
    "idade": 35,
    "genero": "Masculino",
    "cidade": "São Paulo",
    "estado": "SP",
    "bairro": "Vila Mariana",
    "profissao": "Engenheiro de Software",
    "cargo": "Sênior",
    "escolaridade": "Superior Completo",
    "classe_social": "B1",
    "renda_familiar": "R$ 12.000",
    "estado_civil": "Casado",
    "tem_filhos": true,
    "numero_filhos": 1,
    "frase_axioma": "Tecnologia muda o mundo, mas família é prioridade.",
    "descricao": "Passa a maior parte do dia em reuniões remotas e usa fones de ouvido mesmo fora do trabalho para descansar ouvindo podcasts de tecnologia."
  }
]

REGRAS:
- Diversifique os perfis (nomes, personalidades, profissões, localizações).
- Siga proporções de gênero, idade e classe social conforme as instruções.
- O campo "descricao" deve ter 1 a 2 frases curtas e concretas descrevendo um hábito, comportamento ou característica marcante desta persona que seja DIRETAMENTE relevante ao contexto/tema das instruções do usuário. A descrição deve ser específica e pessoal, NÃO genérica.
- Retorne APENAS o array JSON, sem markdown, sem explicação.
```

---

## Etapa 2.1 — Demografia

`temperature=0.2`

**system**

```
Você é um extrator especializado em dados demográficos. Sempre retorne JSON válido.
```

**user**

```
Você é um extrator especializado em dados demográficos. Analise as seguintes respostas e extraia TODOS os dados demográficos possíveis.

Respostas demográficas específicas:
{respostas_demo}

Contexto geral da pesquisa/questionário:
{contexto_geral}

REGRA CRÍTICA: Você DEVE preencher TODOS os campos. NUNCA retorne null, "Não informado" ou vazio. Se um dado não estiver explícito, GERE um valor realista e coerente.

Considere ao gerar dados faltantes:
1. Perfil profissional (engenheiro → superior, classe C1/B2)
2. Idade → estado civil, filhos, experiência
3. Localização → classe social típica
4. Contexto geral → estilo de vida, situação financeira
5. Padrões demográficos brasileiros realistas
6. Gênero: se não explícito, inferir por nome/contexto

Retorne APENAS um JSON válido com esta estrutura:
{
  "idade": número,
  "genero": "string",
  "localizacao": {
    "pais": "string",
    "estado": "string",
    "cidade": "string",
    "bairro": "string"
  },
  "socioeconomico": {
    "renda_familiar": "string",
    "classe_social": "A/B1/B2/C1/C2/D/E",
    "nivel_educacional": "string",
    "ocupacao": "string",
    "cargo": "string"
  },
  "contexto_familiar": {
    "estado_civil": "string",
    "tem_filhos": boolean,
    "numero_filhos": número,
    "idade_filhos": [números]
  },
  "texto_original": "string",
  "campos_gerados": ["lista de campos gerados pela IA"]
}

Retorne APENAS o JSON, sem markdown, sem explicações.
```

---

## Etapa 2.2 — Narrativa (depende de 2.1)

`temperature=0.7`

**system**

```
Você é um criador de narrativas biográficas realistas. Use a data de hoje ({data_atual}) como referência. Sempre retorne JSON válido.
```

**user**

```
Você é um criador de narrativas biográficas. Com base nas respostas e dados demográficos, crie uma timeline coerente e COMPLETA de eventos da vida desta pessoa.

Data de referência (hoje): {data_atual}

Dados demográficos completos:
{demografia}

Respostas narrativas específicas:
{respostas_narrativa}

REGRA CRÍTICA: Crie uma narrativa COMPLETA e realista. NUNCA retorne null, "Não informado" ou vazio.

REGRA PARA TIMELINE: Calcule os anos com base na idade atual e na data de hoje ({data_atual}).
Ex.: pessoa de 40 anos hoje nasceu em 1985/1986. Se um evento ocorreu aos 20 anos, calcule o ano.

Considere ao inferir eventos:
1. Idade → eventos típicos da faixa etária
2. Profissão → trajetória profissional típica
3. Localização → contexto regional
4. Classe social → oportunidades e estilo de vida
5. Estado civil/filhos → relacionamentos e responsabilidades
6. Padrões brasileiros realistas

Timeline: mínimo 5-8 eventos para adulto. Eventos coerentes com idade, profissão, classe.

Retorne APENAS um JSON válido com esta estrutura:
{
  "timeline": [
    {
      "ano": número,
      "evento_tipo": "Life-Changing/Professional/Personal/Financial/etc",
      "descricao": "string detalhada",
      "impacto_emotional": "string",
      "axioma_formado": "string" ou null
    }
  ],
  "eventos_chave": ["lista, mínimo 5"],
  "status_atual": "string",
  "relacionamentos_importantes": [
    { "nome": "string", "relacao": "string", "dinamica": "string" }
  ],
  "contexto_cultural": {
    "geracao": "string (ex: Millennial, Gen Z, Gen X)",
    "referencias": ["lista"],
    "slang_origem": "string"
  },
  "texto_original": "string",
  "eventos_gerados": ["lista de eventos gerados pela IA"]
}

Retorne APENAS o JSON, sem markdown, sem explicações.
```

---

## Etapa 2.3 — Personalidade (OCEAN)

`temperature=0.2`

**system**

```
Você é um psicólogo especializado em análise de personalidade. Sempre retorne JSON válido.
```

**user**

```
Você é um psicólogo especializado em análise de personalidade (Big Five OCEAN). Analise as respostas e extraia os traços de personalidade.

Respostas psicográficas:
{respostas_psico}

REGRA CRÍTICA: TODOS os campos preenchidos com valores concretos. NUNCA null ou "Não informado". Se não houver dados, GERE valores realistas baseados no contexto.

Retorne APENAS um JSON válido com esta estrutura:
{
  "ocean_big_five": {
    "openness": 0.0-1.0,
    "conscientiousness": 0.0-1.0,
    "extraversion": 0.0-1.0,
    "agreeableness": 0.0-1.0,
    "neuroticism": 0.0-1.0
  },
  "estilo_comunicacao": {
    "tom_base": "string",
    "faixa_formalidade": [min, max],
    "qualia": ["lista de características únicas"]
  },
  "tomada_decisao": {
    "tolerancia_risco": "Alta/Média/Baixa",
    "nivel_paciencia": "Alta/Média/Baixa",
    "estilo": "Maximizador/Satisfeito",
    "racionalidade": "Racional/Intuitivo/Misto"
  },
  "valores_schwartz": ["lista de valores prioritários"],
  "texto_original": "string"
}

Retorne APENAS o JSON, sem markdown, sem explicações.
```

---

## Etapa 2.4 — Axiomas (depende de 2.2)

`temperature=0.3`

**system**

```
Você é um analista de valores e visão de mundo. Sempre retorne JSON válido.
```

**user**

```
Você é um analista de valores e visão de mundo. Analise as respostas e a narrativa para extrair os axiomas (crenças inegociáveis) da pessoa.

Respostas sobre axiomas:
{respostas_axiomas}

Axiomas inferidos da narrativa:
{axiomas_narrativa}

REGRA CRÍTICA: TODOS os campos preenchidos com valores concretos. NUNCA null ou "Não informado". Se não houver dados, GERE valores realistas baseados no contexto.

Retorne APENAS um JSON válido com esta estrutura:
{
  "valores_centrais": ["lista de valores inegociáveis"],
  "anti_valores": ["lista de coisas que a pessoa rejeita"],
  "declaracao_visao_mundo": "string",
  "principios_eticos": ["lista"],
  "prioridades_vida": ["lista ordenada"],
  "texto_original": "string"
}

Retorne APENAS o JSON, sem markdown, sem explicações.
```

---

## Etapa 2.5 — Conhecimento

`temperature=0.2`

**system**

```
Você é um analista de conhecimento. Sempre retorne JSON válido.
```

**user**

```
Você é um analista de conhecimento e expertise. Analise as respostas para determinar o que a pessoa sabe e não sabe.

Respostas sobre conhecimento:
{respostas_conhecimento}

REGRA CRÍTICA: TODOS os campos preenchidos com valores concretos. NUNCA null ou "Não informado". Se não houver dados, GERE valores realistas baseados no contexto.

Retorne APENAS um JSON válido com esta estrutura (use termos em português):
{
  "expert_topics": ["tópicos de especialidade"],
  "intermediate_topics": ["tópicos com conhecimento intermediário"],
  "ignorant_topics": ["tópicos que a pessoa não conhece"],
  "learning_velocity": "Alta/Média/Baixa",
  "nivel_consciencia_marca": "Usuário frequente/Casual/Não usuário",
  "experiencia_previa": ["experiências relevantes"],
  "texto_original": "string"
}

Retorne APENAS o JSON, sem markdown, sem explicações.
```
