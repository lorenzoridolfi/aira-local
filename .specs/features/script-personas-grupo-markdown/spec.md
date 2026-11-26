# Script de exportação de personas por grupo (Markdown) — Especificação

## Problem Statement

Hoje só é possível inspecionar uma persona sintética completa abrindo o modal de detalhes na
interface web, uma a uma. Não existe uma forma de, dado um grupo, obter de uma vez todas as suas
personas com **todas** as informações que existem no banco, num formato legível e arquivável. É
preciso um script standalone no `api-personas-sinteticas-quali` que receba o `grupo_id` e gere um
documento Markdown com cada persona organizada na mesma estrutura da tela de detalhes do modal,
sem omitir nenhum dado persistido.

## Goals

- [ ] Script CLI em `apps/api-personas-sinteticas-quali/scripts/` que recebe um `grupo_id` e produz Markdown
- [ ] Cada persona renderizada seguindo as 14 seções da tela de detalhes do modal (ordem e labels PT-BR)
- [ ] Cobertura de 100% dos dados persistidos: seções do modal + seções extras + rede de segurança para chaves não mapeadas
- [ ] Cabeçalho do grupo com briefing, atributos e metadados

## Out of Scope

| Feature | Reason |
| ------- | ------ |
| Endpoint HTTP / rota FastAPI | Pedido é um script standalone, não API |
| Filtro/isolamento por `user_id` | Decisão do usuário: busca por `grupo_id` em qualquer dono (uso admin) |
| Saída JSON ou CSV | Decisão do usuário: formato é Markdown legível |
| Entrevistas, respostas e sínteses | Fora do escopo "detalhes da persona"; pertencem ao fluxo de pesquisa |
| Alterar o mapper `_perfil_from_dados` do endpoint | Script lê `dados` direto; não toca no caminho HTTP |

---

## User Stories

### P1: Exportar personas de um grupo em Markdown ⭐ MVP

**User Story**: Como operador do api-personas, quero rodar um script informando um `grupo_id` para
obter um arquivo Markdown com todas as personas daquele grupo organizadas como na tela de detalhes,
para revisar/arquivar o conteúdo sem abrir a interface.

**Why P1**: É o núcleo do pedido — sem isto não há entrega.

**Acceptance Criteria**:

1. WHEN o script é executado com `--grupo-id <uuid>` THEN o sistema SHALL consultar o grupo em `grupos_persona` e todas as personas com `grupo_id == <uuid>`
2. WHEN o grupo existe e tem personas THEN o sistema SHALL gerar Markdown com um cabeçalho de grupo seguido de uma seção por persona
3. WHEN cada persona é renderizada THEN o sistema SHALL apresentar as 14 seções da tela de detalhes na mesma ordem e com os labels PT-BR do modal
4. WHEN não há `--output` THEN o sistema SHALL escrever o Markdown no stdout; WHEN `--output <arquivo>` é passado THEN SHALL gravar no arquivo informado
5. WHEN o `grupo_id` não existe THEN o sistema SHALL emitir mensagem de erro clara e sair com código ≠ 0
6. WHEN o grupo existe mas não tem personas THEN o sistema SHALL gerar o cabeçalho do grupo e indicar "Nenhuma persona neste grupo"

**Independent Test**: Rodar `python scripts/exportar_personas_grupo.py --grupo-id <uuid> --output saida.md` contra um banco com grupo conhecido e conferir o Markdown.

---

### P2: Cobertura total dos dados do banco (seções extras + rede de segurança)

**User Story**: Como operador, quero que o Markdown não omita **nenhum** dado persistido da persona,
mesmo os campos que o modal não exibe, para ter a informação completa.

**Why P2**: O usuário foi enfático ("não deixe de fora nenhuma informação"); o modal é um subconjunto curado.

**Acceptance Criteria**:

1. WHEN a persona possui blocos não exibidos no modal (âncoras de contexto, hierarquia de mídia, mapa de ignorância, perfil de voz, JTBD, valores Schwartz, estilos de comunicação/decisão, dimensões de visão de mundo, resumos detalhados) THEN o sistema SHALL renderizá-los em seções extras após as seções do modal
2. WHEN o JSON `dados` contém chaves não mapeadas por nenhuma seção THEN o sistema SHALL listá-las numa seção final "Outros dados" (dump legível) para garantir cobertura mesmo com drift de schema
3. WHEN um campo do registro `personas` fora de `dados` existe (`criado_em`, `grupo` legado, `prompt_simulacao`, `grupo_id`, `user_id`) THEN o sistema SHALL incluí-lo numa seção de metadados
4. WHEN um campo está ausente/nulo/vazio THEN o sistema SHALL omitir aquele item (sem poluir com "N/A"), exceto na seção "Outros dados"

**Independent Test**: Exportar uma persona v3 completa e conferir que âncoras, hierarquia de mídia, mapa de ignorância e perfil de voz aparecem; injetar uma chave desconhecida em `dados` e ver que cai em "Outros dados".

---

### P3: Cabeçalho do grupo com briefing e atributos

**User Story**: Como operador, quero ver no topo do documento os dados do próprio grupo (label, tipo,
tags, briefing agregado, atributos comportamentais) para contextualizar as personas.

**Why P3**: Enriquece o documento; as personas já são entregues sem isto.

**Acceptance Criteria**:

1. WHEN o grupo é renderizado THEN o sistema SHALL exibir `label`, `tipo`, `tags`, `description`, `participantes`, `criado_em`, `atualizado_em`
2. WHEN `grupos_persona.briefing` existe THEN o sistema SHALL renderizar metadata, demografia agregada, atributos comportamentais e bloco B2B
3. WHEN `grupos_persona.attributes` existe THEN o sistema SHALL renderizá-lo de forma legível

---

## Edge Cases

- WHEN `dados` é JSON inválido/`None` THEN o sistema SHALL registrar aviso e renderizar a persona só com colunas da tabela + "Outros dados" do que houver
- WHEN o pipeline da persona é legado (não-v3, sem `personas[].perfil`) THEN o sistema SHALL extrair o que existir e jogar o resto em "Outros dados" (sem quebrar)
- WHEN `dados.personas` tem mais de um item por registro THEN o sistema SHALL documentar/renderizar cada um (estrutura v3 aninha lista de personas dentro de `dados`)
- WHEN o banco exige VPN/secret e a conexão falha THEN o sistema SHALL falhar com mensagem clara (sem stacktrace cru ao usuário)

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| SPGM-01 | P1: CLI recebe grupo_id e consulta grupo+personas | Design | Pending |
| SPGM-02 | P1: Markdown cabeçalho grupo + 1 seção por persona | Design | Pending |
| SPGM-03 | P1: 14 seções do modal na ordem/labels corretos | Design | Pending |
| SPGM-04 | P1: stdout vs --output | Design | Pending |
| SPGM-05 | P1: erro grupo inexistente (exit ≠ 0) | Design | Pending |
| SPGM-06 | P1: grupo sem personas | Design | Pending |
| SPGM-07 | P2: seções extras (dados fora do modal) | Design | Pending |
| SPGM-08 | P2: rede de segurança "Outros dados" (chaves não mapeadas) | Design | Pending |
| SPGM-09 | P2: metadados do registro (criado_em, prompt_simulacao, etc.) | Design | Pending |
| SPGM-10 | P2: omitir campos vazios | Design | Pending |
| SPGM-11 | P3: cabeçalho do grupo (campos da tabela) | Design | Pending |
| SPGM-12 | P3: briefing do grupo renderizado | Design | Pending |
| SPGM-13 | P3: attributes do grupo renderizado | Design | Pending |
| SPGM-14 | Edge: dados inválido/legado sem quebrar | Design | Pending |

**Coverage:** 14 total, 0 mapped to tasks, 14 unmapped ⚠️ (mapeados na fase Tasks)

---

## Success Criteria

- [ ] `python scripts/exportar_personas_grupo.py --grupo-id <uuid>` gera Markdown válido com todas as personas do grupo
- [ ] Toda chave de `dados` aparece em alguma seção (modal, extra ou "Outros dados") — zero perda de informação
- [ ] Documento legível: títulos de seção e labels idênticos aos da tela de detalhes do modal
- [ ] Script segue o padrão standalone do projeto (sys.path, db/get_session, argparse, logging, exit codes)
</content>
</invoke>
