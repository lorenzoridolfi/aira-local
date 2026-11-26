# Design — Script de exportação de personas por grupo (Markdown)

## Visão geral

Script Python standalone que: (1) abre sessão no banco, (2) carrega o grupo por `grupo_id`,
(3) carrega todas as personas com aquele `grupo_id`, (4) para cada persona projeta os dados nas
seções do modal **reutilizando o mapper canônico do endpoint** e complementa com seções extras +
rede de segurança a partir do `dados` cru, (5) emite Markdown.

```
argparse(--grupo-id, --output)
   │
   ▼
get_session()  ──►  GrupoPersona (by id)  +  [Persona]  (where grupo_id == id)
   │
   ▼
para cada Persona:
   dados = json.loads(persona.dados)
   perfil = mapper_canonico(dados)          # MESMA projeção do modal  → seções 1-14
   extras = blocos crus de dados não-modal  # → seções 15-23
   restante = chaves de dados ainda não tocadas → "Outros dados"
   │
   ▼
render_markdown(grupo, [personas])  ──►  stdout | arquivo
```

## Fonte de dados — CONFIRMADO na T0 (spike)

Investigação concluída lendo `db.py` (`_perfil_from_dados` L176-368, `obter_persona` L523,
`listar_personas_por_grupo` L508). Resultado:

- **Mapper existe e é função pura reutilizável**: `db._perfil_from_dados(dados, *, id_, nome, criado_em, grupo)`
  → retorna o dict do contrato `PersonaDetalheResponse` (exatamente o que o modal consome). **Reutilizar
  diretamente** (import `db`). Não replicar nem inventar paths.
- **Shape do `dados` por linha = Forma A (perfil por-persona, flat)** — NÃO é o blob de grupo com
  `personas[]` que o schema v3 sugeria. Chaves reais que o mapper lê na raiz de `dados`:
  `perfil_basico`, `demografia` (com `socioeconomico`/`localizacao`/`contexto_familiar`), `resumo_persona`,
  `narrativa`, `personalidade` (com `ocean_big_five`/`estilo_comunicacao`/`tomada_decisao`/`valores_schwartz`),
  `axiomas`, `conhecimento`, `tipo_publico` — **ou** o ramo alternativo `identidade_completa.identity_core.*`.
- **OCEAN**: `db._normalize_ocean` (L163) já converte 1-10 (v3) **e** 0.0-1.0 (legado) → float 0.0-1.0.
  Logo o contrato vem em 0.0-1.0; o render multiplica por 100 (igual ao frontend).
- **Grupo**: reutilizar `db._safe_json_load` (L20) para `attributes`/`briefing`.

### Impacto no design das "seções extras (tudo)"

Como o conjunto real de chaves de `dados` varia (v3, legado, `identidade_completa`…) e **não** corresponde
à lista fixa de blocos v3 (`ancoras`, `hierarquia_midia`, `mapa_ignorancia`, `perfil_voz`, `motivacao_jtbd`…)
que podem ou não existir, a estratégia de cobertura total passa a ser:

> **Render recursivo do `dados` CRU** numa seção "Dados completos do banco (todos os campos)": percorre
> todo o dict, gerando subseções legíveis por chave de topo (dict → subseção, lista → bullets, escalar →
> `label: valor`). Isso É "seções do modal + seções extras (tudo)" sem fabricar chaves — qualquer bloco que
> exista (incl. os v3 acima, se presentes) aparece automaticamente, garantindo **zero omissão** mesmo com
> drift de schema. Dispensa a seção separada "Outros dados" (o render cru já cobre 100%).

> Fonte de verdade da projeção do modal = o mapper `db._perfil_from_dados`. Os labels da tabela abaixo
> vêm do frontend (verdadeiros).

---

## Estrutura de SAÍDA (certa — derivada do frontend)

Labels e ordem espelham `PersonaProfileSections.tsx` + `ProfileContent` (PersonaExplorerModal.tsx).
Campo vazio/nulo/lista vazia ⇒ **omitir o item** (helpers `Field`/`TagGroup` retornam null no modal).

### Cabeçalho do documento — GRUPO (SPGM-11/12/13)

```markdown
# Grupo: {label}

- Tipo: {tipo}            (b2b | b2c)
- Tags: {tags join ", "}
- Participantes: {participantes}
- Criado em: {criado_em} · Atualizado em: {atualizado_em}
- Descrição: {description}

## Briefing do grupo            (de grupos_persona.briefing, se houver)
### Metadata        → nome_grupo, quantidade_personas, resumo_grupo, contexto_product_servico, tipo_publico
### Demografia agregada → genero, faixas_etarias, geracoes, classes_sociais, renda_familiar,
                          ocupacoes, localizacoes{regioes,cidades,bairros}, escolaridade,
                          estado_civil, presenca_de_filhos
### Atributos comportamentais → lista de {chave: [valores]}
### B2B                → setor_atividade, porte_empresa, cargos, autoridade_decisao  (se b2c → omitir)

## Atributos do grupo           (de grupos_persona.attributes, se houver e distinto do briefing)
```

### Por PERSONA — seções 1 a 14 (espelho do modal, na ordem)

| # | Seção (título Markdown) | Labels / campos (PT-BR, exatamente como no modal) | Req |
| - | ----------------------- | -------------------------------------------------- | --- |
| 0 | Cabeçalho | `### {nome}` · linha `{profissão} · {idade} anos · {cidade}` · citação `> {fraseAxioma}` | SPGM-03 |
| 1 | Badges | badges eleitas; fallback: Sexo, Classe, Escolaridade, Estado civil, "{n} filho(s)" | SPGM-03 |
| 2 | Resumo | parágrafo `resumo` | SPGM-03 |
| 3 | **Dados demográficos** | Idade ("{n} anos"), Educação, Gênero, Cargo, Cidade, Classe social, Bairro, Renda familiar, Ocupação, Filhos ("Não"/"Sim ({n})"), Idade dos filhos, Estado civil | SPGM-03 |
| 4 | **Comportamento** | **Ganhos** [], **Dores** [], **Necessidades** [] | SPGM-03 |
| 5 | **Psicologia** | **Tensão central**, **Objetivos e motivações** | SPGM-03 |
| 6 | **Narrativa** | Status atual; Timeline (Ano · Tipo · Descrição · Impacto); Relacionamentos (Nome · Relação · Dinâmica); Geração; Referências culturais [] | SPGM-03 |
| 7 | **Personalidade (OCEAN)** | Abertura, Conscienciosidade, Extroversão, Amabilidade, Neuroticismo (0-100%); Resumo | SPGM-03 |
| 8 | **Valores** | Visão de mundo; Valores centrais []; Anti-valores (rejeita) []; Princípios éticos []; Prioridades de vida [] | SPGM-03 |
| 9 | **Conhecimento** | Domina []; Conhecimento intermediário []; Não conhece []; Velocidade de aprendizado; Consciência de marca | SPGM-03 |
| 10 | **Consumo** | resumo (consumo); **Comportamento** (comportamento.resumo) | SPGM-03 |
| 11 | **Contexto profissional (B2B)** | Características da empresa; Responsabilidades profissionais; Processo de decisão; Exposição a risco; Ambição e evolução (só se ≥1 preenchido) | SPGM-03 |

> OCEAN: o modal normaliza 0-1 → %. No banco v3 `ocean_big_five` é **1-10**. O mapper do endpoint já
> resolve essa conversão — ao reutilizá-lo, herdamos a escala correta. Se replicar, normalizar 1-10 → 0-100%.

### Por PERSONA — seções EXTRAS (não exibidas no modal) — SPGM-07

Renderizar a partir de `dados` (forma A/B). Omitir o bloco inteiro se ausente.

| # | Seção | Conteúdo (chaves de `dados[...persona...]`) |
| - | ----- | -------------------------------------------- |
| 12 | **Âncoras de contexto** | `ancoras`: lugares_frequentes, objetos_pessoais, memorias_episodicas, referencias_pessoais, lugares_invisiveis, mania_domestica_bizarra, habito_nao_examinado |
| 13 | **Hierarquia de mídia** | `hierarquia_midia`: plataforma_principal, plataformas_secundarias, contextos_de_uso, condicoes_de_fallback, ausencias_notaveis, tempo_total_diario_estimado |
| 14 | **Mapa de ignorância** | `mapa_ignorancia`: dominios_de_ignorancia, contradicoes_probables, crencas_erradas |
| 15 | **Personalidade (detalhada)** | `personalidade`: estilo_comunicacao, tomada_decisao, valores_schwartz, analise_sintese |
| 16 | **Visão de mundo (detalhada)** | `axiomas`: dimensao_intima_e_cultural, dimensao_politica, estilo_de_vida (os já no modal não repetir) |
| 17 | **Conhecimento (detalhado)** | `conhecimento`: conhecimento_pratico_cotidiano, educacao_financeira |
| 18 | **Resumo da persona (completo)** | `resumo_persona`: identity, resumo_demografico, resumo_narrativo, resumo_personalidade, resumo_conhecimento, resumo_consumo, resumo_comportamento, tensao_central, vulnerabilidades_medos, objetivos_motivacoes, expressao_comunicacao, detalhes_humanizadores |
| 19 | **Perfil de voz** | `perfil_voz`: fillers, hedgers, abstracao{estilo,perfis,descricao,exemplo}, faixa_etaria, escolaridade_norm, genero_norm, classe_social |
| 20 | **Motivação (JTBD)** | `motivacao_jtbd` (estrutura completa) |
| 21 | **Atributos comportamentais (individuais)** | `perfil.atributos_comportamentais` se não cobertos acima |
| 22 | **Metadados** (SPGM-09) | colunas do registro: `id`, `criado_em`, `grupo` (legado), `grupo_id`, `user_id`, `prompt_simulacao`; + raiz de `dados`: `tipo_publico`, `gerado_em` |

### Rede de segurança — "Outros dados" — SPGM-08

Após renderizar tudo acima, o renderer mantém um **conjunto de chaves já consumidas** de `dados`
(e subchaves dos blocos conhecidos). Qualquer chave restante de `dados` é despejada numa seção final
**"Outros dados"** como bloco de código/lista legível. Garante 0% de perda mesmo se o schema evoluir.
Idem para `calibracao` (interno) — incluir aqui, marcado como interno.

---

## Componentes do script

| Função | Responsabilidade |
| ------ | ---------------- |
| `main()` | argparse, logging, orquestra, exit codes |
| `carregar_grupo(session, grupo_id)` | `select(GrupoPersona).where(id==grupo_id)`; None ⇒ erro SPGM-05 |
| `carregar_personas(session, grupo_id)` | `select(Persona).where(grupo_id==grupo_id).order_by(criado_em)` |
| `extrair_perfil_modal(dados)` | **reusa/replica** o mapper do endpoint → dict das seções 1-14 |
| `render_grupo_md(grupo)` | cabeçalho + briefing + attributes (SPGM-11/12/13) |
| `render_persona_md(persona, dados)` | seções 0-22 + "Outros dados"; controla `chaves_consumidas` |
| helpers MD | `campo(label, val)`, `lista(label, items)`, `secao(titulo)`, `barra_ocean(label, val)`, `tabela_timeline(...)` — todos omitem vazio |

## Reuso (não reinventar)

- **Conexão**: `from database import get_session` (engine com keepalives/pool_recycle do projeto).
- **Modelos**: `from models import GrupoPersona, Persona`.
- **Padrão de script**: `scripts/seed_user.py` (shebang, `sys.path.insert`, argparse, `if __name__`).
- **Projeção do modal**: o mapper existente do endpoint `GET /personas/{id}` — localizar e reutilizar.

## Tratamento de erro / edge (SPGM-14)

- `dados` inválido/None ⇒ `logger.warning`, renderiza só colunas + "Outros dados". Não aborta o lote.
- Falha de conexão ⇒ mensagem clara + `sys.exit(1)` (sem stacktrace cru).
- Grupo sem personas ⇒ cabeçalho + "_Nenhuma persona neste grupo._" (SPGM-06).
- Persona v3 com `dados.personas[]` ⇒ casar a linha pelo `id`; se não casar, renderizar todos os itens.
</content>
