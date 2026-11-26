---
tipo: inventario
tags: [arquitetura, inventario, divida, v4]
aliases: [Alvo × hoje, O que ainda não é verdade, Inconsistências]
data: 2026-11-03
versao: v4
valido_ate: "a próxima feature da v4 que mude uma linha; quem a executar reescreve as linhas afetadas"
fontes: [docs/handoff-backend (39 a 46; a 42 junta), apps/api-ai-squad/app, apps/api-ai-squad/docs/decisions.md, apps/api-ai-squad/migrations/versions, apps/web/src/features/aira-squad, .specs/features/api-ai-squad-v4-*, .tasks/specs/*, .tasks/STATUS.md, PRD-CREW-PLATFORM.md (01/09/2026)]
---
# Alvo × hoje: o que ainda não é verdade na v4

> [!abstract] Em uma frase
> Para cada promessa do cenário-alvo, esta nota diz o quanto a v4 já entrega, para que ninguém leia o mapa e ache que o sistema faz o que o mapa descreve.

> [!info] Legendas
> **Estado:** ✅ funciona · 🟡 parcial · 💤 existe e ninguém usa · 🎯 alvo, ainda não existe · 🪦 saiu (só no motor antigo).
> **Classe:** ① nome (só a palavra difere) · ② dormente (o dado existe e ninguém lê) · ③ parcial (entrega menos do que promete) · ④ divergente (o alvo diz uma coisa e o sistema faz outra, por decisão ou por lacuna).
> **Branch:** nesta branch (`flint-squad-docs-bkend`) o backend é o da `develop` (`de2b3f1cc`, 29/10/2026, até a AD-35 e a migration `v4_0017`) e o front é o da Flint. O backend da Flint é 🎯: a linha diz a nota de `docs/handoff-backend/` que o especifica. AD-36 a AD-50 e `v4_0018` a `v4_0023` são a criar (nota 42).

## Para que serve

O cenário-alvo vem do PRD de setembro de 2026 e foi traduzido em [[arquitetura]]. A v4 reimplementou o sistema em outubro, portou boa parte do que o motor antigo fazia, deixou coisas de fora de propósito e acrescentou coisas que o alvo não previa. Esta nota é o inventário peça a peça, conferido contra o código em 02/11/2026 e revisto em 03/11/2026 para esta branch. Quem mudar uma peça reescreve a linha dela.

## Composição

| Peça do alvo | Hoje na v4 | Estado | Classe | Nota |
|---|---|---|---|---|
| O squad contém o processo e só referencia agentes | versão do squad com assentos e fases; o assento aponta o agente | ✅ | | [[squad]] |
| Squad versionado: rascunho, ativa imutável, um rascunho por vez, "nada mudou" não cria versão | `squad` + `squad_version` (A-4) | ✅ | | |
| Publicar, despublicar, arquivar, restaurar, excluir | rotas da camada de compatibilidade e do admin | ✅ | | excluir recusa squad que já tem sessão |
| Squad ativo editado com rascunho ao lado | na tela, todo Salvar sobre squad ativo publica a versão seguinte | 🟡 | ④ | a rota de rascunho existe (AD-15) e a tela não a usa; [[squad-studio]] |
| Voltar a uma versão anterior, histórico de versões do squad | só pela rota do admin | 🎯 | ③ | |
| O assento absorve o papel; a fase convoca o assento | `squad_seat` e `squad_phase_seat`, com `squad_role`/`squad_expert` gravados em paralelo | ✅ | | o front ainda envia papéis e membros |
| Assento vago no rascunho | o banco aceita, a tela não deixa | 🟡 | ③ | |
| Motor e nível de raciocínio por assento e orquestrador | sem coluna; o modelo é por papel, na configuração | 🎯 | ④ | a tela mostra o menu de nível, que não é gravado; MAP-3 |
| Sustentação do assento no debate | `squad_seat.sustain` sem escrita nem leitura | 💤 | ② | |
| Mínimo e máximo de agentes por assento | aceitos e descartados | 🪦 | | a revisão do front ainda confere |
| Dossiê do assento | o motor lê; a tela não tem controle | 🟡 | ③ | |
| Tarefa, tarefa por assento, participantes, forma, corte de métodos por fase | lidos pelo motor `graph` | ✅ | | [[fase]] |
| Validação humana por fase | `squad_phase.hitl` | ✅ | | `sempre` pausa igual a `manual`; o checkbox de obrigatória está escondido |
| Teto de palavras da fase | `budget` gravado; o `graph` ignora, o `loop` lê como teto de delegações | 🟡 | ④ | |
| Quem escreve a consolidação; critério de conclusão da fase | `writer` nunca lido; `completion_criteria` só no admin e no `loop` | 🟡 | ② | |
| Leitura da fase anterior e contrato ("o que esta fase produz") | colunas só de migração; o corpo não grava | 🎯 | ③ | só `inject_methods` voltou das chaves de leitura (AD-30) |
| Busca na web por fase, sites de pesquisa, citar URL | sem campo na v4 | 🎯 | ③ | existia no motor antigo |
| Modelo de fase salvo; linhagem da cópia | só `copied_from` | 🎯 | ③ | |
| Revisão da composição (erro × recomendação) | regras no front (`studio-validate.ts`); o servidor confere ao publicar | ✅ | | |
| Estrutura do entregável com nome, validada ao gravar | `deliverable_layout` gravado (`v4_0013`), sem nome e sem conferir os componentes | 🎯 | ③ | nota 40 (AD-37 a criar) |
| Roteiro de chat no squad | não existe; a tela existe | 🎯 | | nota 41 (AD-39, `v4_0020` a criar); [[roteiro-de-chat]] |
| Assistente de composição ("Sugerir squad") | a tela existe; o motor é 🎯 (sem `POST /squad/studio/propose`) | 🎯 | | nota 44 (AD-42, AD-49 a criar): recebe o squad da tela e tem três modos (compor, completar, completo); hoje, no modo compor, o botão cai na proposta de exemplo da tela; [[compositor]] |
| Sugestão de elenco | o modo completar do Sugerir squad | 🎯 | ② | nota 44; a rota `suggest-experts` (AD-22) existe e segue sem tela |
| As abas que o compositor propõe | o compositor é 🎯, e a tela não lê `entregavel.abas` da proposta | 🎯 | ③ | nota 44 |
| Estado de validação da peça (rascunho → ensaiado → em uso → curado), âmbito, diário de composição | não existem | 🎯 | ③ | |

## Repertório

| Peça do alvo | Hoje na v4 | Estado | Classe | Nota |
|---|---|---|---|---|
| A lente do agente é o system prompt | `expert_version.persona` | ✅ | | AD-4; [[agente]] |
| Modelo por agente | `expert_version.model` não é lido | 💤 | ② | MAP-3 |
| Repertório agente → método, com "para quê" | `expert_method` | ✅ | | |
| Repertório agente → documentos | `expert_dossier_line*` | ✅ | | `v4_0012` |
| Tensões entre agentes | gravadas; só a sugestão de elenco lê | 🟡 | ② | o motor não lê, de propósito |
| A lente escolhe o método | `abrir_metodo`; a convocação não designa | ✅ | | AD-30; [[metodo]] |
| Corte de métodos por fase (todos, nenhum, até N) | `orch_phase_settings.inject_methods` | ✅ | | |
| Filtro forma de interação → modo → método | não portado; os modos vão só como informação | 🪦 | ④ | |
| As outras torneiras da leitura (dossiê, anterior, registro) | colunas `inject_*` sem leitor | 💤 | ② | |
| O método gera componentes | `gera` gravado e lido na ficha do método; o motor não lê | 🟡 | ③ | `generates` na lista de métodos (nota 40 §3.3) e o compositor (nota 44) são 🎯 |
| O método que pede validação humana sugere o HITL na fase | o campo é gravado; a tela não o lê da API | 💤 | ② | a sugestão nunca aparece; [[validacao-humana]] |
| A rubrica é um método | `squad_method` com `quality_gate_rubric` | ✅ | | |
| Dossiê como pasta de documentos com versão | `ai_crew.dossier*` | ✅ | | o Studio grava só no acervo compartilhado; [[dossie]] |
| Dossiê próprio do cliente | `dossier.tenant_id` pela API do admin | 🟡 | ③ | o Studio não cria |
| Fonte estruturada (localizador, data, evidência) | gravada só com `ref` | 🟡 | ③ | o resto se perde |
| Acervo com versão por peça, dono e arquivamento | `ai_crew` (A-4, D-4) | ✅ | | [[acervo]] |
| Templates e componentes editáveis na tela | só por script | 🎯 | ③ | |
| O vault mostra o acervo de hoje | `40-acervo/` é um retrato de 21/09/2026 do corpus de arquivos | 🟡 | ③ | falta um gerador que leia o `ai_crew` |

## Execução

| Peça do alvo | Hoje na v4 | Estado | Classe | Nota |
|---|---|---|---|---|
| Sessão durável, retomável por construção | run em `orch_run`, retomado pelos passos gravados | ✅ | | [[sessao]], [[passo]] |
| Fila, posse e recuperação sem processo vivo | lease com heartbeat, fencing, recuperação periódica | ✅ | | [[executor]] |
| Capacidade por cliente | uma sessão em andamento por cliente; a pausa segura a vaga | ✅ | | AD-33; sem prazo para a pausa (ver "A pessoa") |
| Ciclo do orquestrador que decide o próximo movimento | existe no motor `loop`, sem tela; no `graph` o orquestrador só decide quem convoca | 🟡 | ④ | **a divergência mais profunda com o PRD**; [[motor]] |
| Convocar | o orquestrador escolhe os assentos da fase | ✅ | | AD-26 revista pela AD-30 |
| Contexto estratégico guiando o orquestrador | só entra no prompt da convocação | 🟡 | ③ | síntese, consolidação e pergunta do gate não o recebem |
| Formas em paralelo, convergir, em turnos | executadas | ✅ | | [[forma-de-interacao]] |
| Formas em cadeia e consultar um só | não existem | 🎯 | ③ | |
| Consolidação `transpose` | roda como `synthesize` | 🟡 | ④ | |
| Freios (objetivo, prazo, gasto, voltas, avanço) | tetos de passos, tokens e dólares; repetição de delegação só no `loop` | 🟡 | ③ | sem prazo nem objetivo; o entregável não tem limite próprio |
| Teto em dinheiro | US$ por sessão via `MODEL_PRICING` | 🟡 | ③ | modelo sem preço custa 0 e o teto não dispara; [[consumo-de-llm]] |
| Sessão fixa as versões do que usou | `squad_version` + `orch_run_pin` (agente, método, dossiê) | ✅ | | substitui a revisão do corpus do motor antigo |
| Contribuição crua guardada | passo `LENS` com artefato | ✅ | | no motor antigo se perdia na retomada |
| Recibo por contribuição (quem, quando, método, custo) | os dados estão nos passos e no log de chamadas, sem tela | 🎯 | ③ | |
| Lacuna declarada com origem | não existe | 🪦 | ④ | |
| Trava de uma pessoa por vez | não existe | 🎯 | | nota 41 (AD-38, `v4_0019` a criar) |
| Motor padrão documentado | `settings.py` e o teste dizem `graph`; AD-24, `.env.example` e README dizem `loop` | 🟡 | ① | quem copia o `.env.example` roda `loop` |

## Verificação

| Peça do alvo | Hoje na v4 | Estado | Classe | Nota |
|---|---|---|---|---|
| Camada 1: contrato de fase mecanicamente conferível | só a saúde da fase (contribuições ok sobre o total) | 🎯 | ③ | [[contrato-de-fase]] |
| Camada 2: juiz, rubrica, ancoragem, reparo, veredito por regra | quando o squad liga | ✅ | | sem a cadeia de objetivo como critério; [[verificacao]] |
| Juiz isolado de quem escreveu | por padrão o mesmo modelo da síntese; o admin não grava o modelo do juiz | 🟡 | ③ | |
| Nível do juiz, julgamentos, conferir fontes, na tela | aparecem e não são gravados | 💤 | ④ | só `enabled` e o critério vão ao banco |
| Os "dentes" (regras embutidas) | só rodam com a verificação ligada | 🟡 | ③ | |
| Camada 3: rubrica por forma de trabalho | não existe | 🎯 | ③ | |
| Regras declaradas no contrato do componente | descartadas; valem só as embutidas | 🪦 | ④ | |
| Conferência de citação de anexo ou trecho de busca | a régua só confere `[fonte: arquivo.md]` | 🎯 | ③ | [[05-procedencia]] |

## Entregável

| Peça do alvo | Hoje na v4 | Estado | Classe | Nota |
|---|---|---|---|---|
| A forma do entregável é do squad | `deliverable_layout` gravado e desenhado na sala; o motor ainda monta pelo template | 🟡 | ③ | a síntese pelas abas é 🎯 (nota 39); [[entregavel]] |
| Contrato por componente | os contratos estão em `corpus/library`; o banco não aceita a categoria `modulo` | 🎯 | | nota 39 (AD-36, `v4_0018` a criar) |
| Entregável sem template | não existe | 🎯 | | nota 39 (`readout_format=modulos`) |
| Régua de origem dos componentes (método, orquestrador, sistema) | só na fixture e na revisão do Studio | 🟡 | ③ | sem origem no banco; [[modulo]] |
| A fase alimenta o componente | `deliverable_blocks` sem leitor | 💤 | ② | |
| Formatos de saída (tela, documento, apresentação, site) | só Baixar .md e Baixar PDF | 🪦 | ④ | a apresentação e o Compartilhar saíram |
| Formato de abertura do squad | `deliverable_format` sem leitor | 💤 | ② | |

## A pessoa na sessão

| Peça do alvo | Hoje na v4 | Estado | Classe | Nota |
|---|---|---|---|---|
| Pausa da fase marcada pelo autor, inclusive a última | motor `graph` | ✅ | | no `loop` é só uma dica no prompt; [[validacao-humana]] |
| Modo Manual / Auto da sessão | saiu; a pausa vem só da fase | 🪦 | ④ | decisão de 15/10/2026 |
| Pergunta do gate com opções | AD-32 | ✅ | | erro terminal do provedor falha a sessão |
| O ajuste da pessoa entra nas fases seguintes | sim, rotulado "Ajuste do facilitador" | ✅ | ① | o nome no prompt diz facilitador, não a pessoa |
| Confirmar a vencedora (`winner`) | a rota aceita, a sala nunca manda | 💤 | ② | |
| Prazo para a pausa parada | não existe; a sessão segura a vaga do cliente | 🎯 | ③ | |
| Os graus `contribute` e `collaborate` | saíram | 🪦 | | |
| Chat de perguntas sobre o entregável | AD-34, pelo próprio entregável | ✅ | | [[chat-da-sessao]] |
| Classificador por momento (pergunta, contexto, ajuste, ação) | não existe | 🎯 | | nota 43 (AD-43 a criar) |
| Responder a validação pelo chat | não existe | 🎯 | | nota 43 (AD-43 a criar) |
| Contexto novo durante a execução | o campo do chat fica aberto na tela; o motor não recebe | 🎯 | | nota 43 (AD-44 a criar) |
| Resposta do chat em stream | o chat responde em JSON | 🎯 | ③ | nota 43 (SSE) |
| Refazer depois da entrega, como versão | não existe | 🎯 | | nota 43 (AD-45, AD-48, `v4_0021`, `v4_0022` a criar); [[linhagem]] |
| Comparar versões lado a lado | | 🎯 | ③ | |
| Ensaio do roteiro com juiz | não existe | 🎯 | | nota 41 (AD-40, AD-47 a criar) |
| Ensaio exigido para publicar | não | 🎯 | ③ | |
| Teto de custo por mensagem do chat | | 🎯 | ③ | |
| Assento da pessoa no processo | | 🎯 | ③ | |

## Cliente e conhecimento

| Peça do alvo | Hoje na v4 | Estado | Classe | Nota |
|---|---|---|---|---|
| Audiência por squad (interno, todos, lista) | `squad.all_clients` + `squad_tenant` | ✅ | | [[audiencia]] |
| A triagem só sugere squads do cliente | associação explícita em `squad_tenant` | ✅ | | squad "Todos os clientes" sem associação não entra |
| Anexos influenciam a sugestão | o resumo dos anexos prontos vai ao prompt | ✅ | | [[triagem]] |
| Narração real do raciocínio da triagem | frases fixas | 🟡 | ③ | |
| Menu "/" da home com squads reais | lista de exemplo na home | 🟡 | ③ | |
| Camada do cliente (diretrizes e documentos no prompt) | injetada **só** em squad com `personalizar` ligado | 🟡 | ④ | **nenhuma tela liga `personalizar`**, e a tela diz que as diretrizes "valem para todos os squads"; [[camada-do-cliente]] |
| Prévia "Como o agente vê" | a tela existe; a rota de preview é 🎯 | 🎯 | | nota 44 §3.3 |
| Camada do squad para o cliente | API e motor | 🟡 | ③ | sem tela |
| Camada por agente, pastas do cliente, complemento de documento do acervo, sites de pesquisa, comportamento por célula | não existem na v4 | 🎯 | ③ | a tela os esconde (`recursos-da-camada.ts`) |
| Versão da camada do cliente fixada na sessão | lida ao vivo | 🎯 | ③ | |
| RAG por cliente, isolado | `KnowledgeScope`, `orch_document.kind` | ✅ | | sem RLS; [[corpus-do-cliente]] |
| Espaços separados (anexo, dossiê, entregável) | AD-35 | ✅ | | |
| Anexo da home com resumo no desafio | AD-35, com PDF, DOCX, MD e TXT | ✅ | | PPTX e XLSX são 🎯 (nota 44 R29); [[anexo]] |
| OCR de PDF escaneado | | 🎯 | ③ | |
| Índice de busca só com a versão vigente do documento | toda versão indexada fica | 🎯 | ③ | a busca pode trazer texto velho |
| Trechos da busca registrados na procedência | só no log de chamadas | 🎯 | ③ | |
| Marca de origem estruturada por afirmação (consultado, próprio, absorvido) | prosa `[fonte: ...]` | 🎯 | ③ | |

## Plataforma

| Peça do alvo | Hoje na v4 | Estado | Classe | Nota |
|---|---|---|---|---|
| Ledger de custo por cliente e operação | evento por chamada ao api-app | ✅ | | [[consumo-de-llm]] |
| Log de toda chamada, inclusive ferramentas e embeddings | `orch_llm_call`, sempre ligado | ✅ | | |
| Relatório da sessão sem expor o modelo | `mjv-admin`, sem nome de modelo | ✅ | | |
| Custo em dólar no log e no relatório | sem coluna de custo | 🎯 | ③ | |
| Retenção do log | nenhuma | 🎯 | ③ | |
| Galeria única de agentes e personas | `GET /squad/v1/participants` | ✅ | | sem o schema de personas, responde 503; [[participantes]] |
| Régua de qualidade do motor | não existe | 🎯 | | nota 45 §5.2; [[avaliacao-de-qualidade]] |
| Base com modelo real e juiz do entregável | não existe | 🎯 | ③ | nota 45 |

## Nome (①): o que ainda diverge em string

| Onde | Diz | Deveria | Estado |
|---|---|---|---|
| prompt do ajuste do gate | "Ajuste do facilitador (substitui o acima)" | ajuste **da pessoa** | muda o prompt; medir antes de trocar |
| título padrão do orquestrador | tela "Orquestrador", motor e corpo do Studio "Facilitador" | um só | decisão de produto |
| textos de tela com travessão | `GateChatCard.tsx`, `CanvasView.tsx`, `textoDaFila` | sem travessão | correção de front |
| mensagem de conclusão da sala | diz "readout" | entregável | correção de front |
| card da proposta de refazer | "Nada do que foi feito fica" (`ProposalChatCard.tsx`), enquanto a spec do servidor (nota 43) diz que a versão anterior fica no histórico | a frase da spec | correção de front e do teste |
| vista Code do Studio | caminhos `crew_data/...` do motor antigo | os do banco ou nenhum | correção de front |
| comentários do front sobre modo Auto | `phase-run-mode.ts`, `OBRIGATORIA_HINT` | sem o modo | limpeza |

## Documentos que dizem uma coisa e o código faz outra

Vale o código. Estes documentos precisam de correção:

| Documento | Diz | O código faz |
|---|---|---|
| AD-24, README, `.env.example` | motor padrão `loop` | `graph` (nesta árvore o teste do settings ainda afirma `loop` e falha; a correção `9e7b0d10a` ficou na `flint-squad-studio`) |
| D-5 e a spec da triagem por cliente | filtro por `squad.tenant_id` | a coluna saiu na `v4_0004`; o filtro é `squad_tenant` |
| AD-18 e texto após a AD-23 | excluir e mover documento sem rota | as rotas existem desde 23/10/2026 |
| AD-27 | só `azure_openai` exige a URL do ledger | todo provedor que não é `fake` |
| AD-28 | ledger desligado no caminho LiteLLM | todo provedor passa pelo ledger |
| AD-31 | upload multipart; "sem texto" é 422; o front não envia anexos | superados pela AD-35 |
| AD-32 | a falha da pergunta nunca derruba a sessão | um erro terminal do provedor derruba |
| design do HITL (DD-2) | a última fase não pausa | pausa desde 22/10/2026 |
| `schema-mapping.md` | `avatar_url`, `group_label`, `traits` nunca lidos; `expert_dossier*` ignorados | lidos e gravados quando existem; o writer ainda grava `expert_dossier*` |
| `metodos-e-dossies.md` | `expert_dossier`, `squad_expert.dossier_id` | `expert_dossier_line*`, `squad_seat.dossier_id` |
| docstring da `v4_0010` | revisa a `v4_0008` | revisa a `v4_0009`; a `v4_0011` não existe |
| "a v4 não altera o acervo" | só tabelas `orch_*` | várias migrations mudam tabelas do `ai_crew` (a `v4_0004` derruba `squad.tenant_id`) e há tabelas próprias sem prefixo `orch_` |
| skill de UX writing | campo do chat fecha com a fase rodando; "módulo"; o Salvar do método vale só no navegador | aberto na tela (o efeito no motor é 🎯, nota 43); "componente"; grava no banco |

## Achados de produto para decidir

Encontrados ao reescrever o vault. Nenhum foi corrigido; quem decidir reescreve a linha correspondente acima.

| Achado | Por que importa | Opções |
|---|---|---|
| **A camada do cliente não chega às sessões** | a tela promete que as diretrizes valem para todos os squads do cliente, mas o motor só as injeta em squad com `personalizar` ligado, e nenhuma tela liga | (a) a tela ganha o interruptor por squad; (b) o motor injeta sempre que houver cliente, como o motor antigo fazia desde 24/09 |
| **Salvar sobre squad ativo publica direto** | uma edição em curso vira a versão que as sessões novas rodam | (a) a tela passa a gravar rascunho (a rota existe); (b) manter e avisar na tela |
| **Verificação: controles que não gravam** | nível do juiz, julgamentos e conferir fontes parecem configuráveis e não são | gravar ou tirar da tela |
| **"Adicionar documento → Texto" na aba do cliente** | envia corpo vazio, que o servidor recusa (lido no código, não testado na tela) | conferir na tela |

> [!example]- Para devs e agentes de IA
> - As linhas acima vêm dos relatórios das seis frentes que reescreveram o vault em 02/11/2026, conferidas contra o código da branch `flint-squad-studio` (`263561914`). Em 03/11/2026 esta branch voltou o backend ao da `develop` (`de2b3f1cc`), e as linhas do backend da Flint passaram a 🎯, apontando a nota de `docs/handoff-backend/`.
> - Ao executar uma frente: reescreva as linhas que ela muda, tire o 🎯 e acrescente a decisão em `apps/api-ai-squad/docs/decisions.md`, com o número da nota 42 §6.
> - Ao ler uma decisão antiga: confira esta tabela de "documentos que dizem outra coisa" antes de confiar nela.
