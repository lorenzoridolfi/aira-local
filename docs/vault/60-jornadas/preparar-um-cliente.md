---
tipo: jornada
tags: [jornada, cliente, studio, negocio, v4]
aliases: [Preparar um cliente, Deixar um cliente pronto, Onboarding de cliente, Configurar cliente no Studio]
data: 2026-11-02
versao: v4
fontes:
  - apps/web/src/features/aira-squad/studio/client/ClientTabView.tsx
  - apps/web/src/features/aira-squad/studio/client/ClientSquadsView.tsx
  - apps/web/src/features/aira-squad/studio/client/ClientContextView.tsx
  - apps/web/src/features/aira-squad/studio/client/ClientDossiesView.tsx
  - apps/web/src/features/aira-squad/studio/client/ClientAgentsView.tsx
  - apps/web/src/features/aira-squad/studio/client/alcance.ts
  - apps/web/src/features/aira-squad/studio/client/recursos-da-camada.ts
  - apps/web/src/features/aira-squad/components/ClientLayerEditor.tsx
  - apps/web/src/features/aira-squad/components/AudienceBadge.tsx
  - apps/web/src/features/aira-squad/lib/use-squad-audience.ts
  - apps/api-ai-squad/app/modules/admin/domain/client_layer.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/client_layer_router.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/audience_router.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/client_layer.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/triage_candidates.py
  - D:\Git\aira-v1\skills\aira-ux-writing\KNOWLEDGE.md
---
# Preparar um cliente

> [!abstract] Em uma frase
> Deixar um cliente pronto é associar a ele os squads certos, escrever as diretrizes de como agir com ele e cadastrar os documentos de contexto, para que toda sessão dele já comece falando a língua dele.

## Quem e para quê

- **Quem faz:** alguém da MJV com papel de administrador (mjv-admin), no Squad Studio.
- **Objetivo:** quando o cliente abrir a home e escrever um desafio, a plataforma sugerir os squads feitos para ele, e os agentes responderem com o tom, os termos e o contexto dele.
- **Quando:** na entrada de um cliente novo, e de novo sempre que mudar algo importante (um squad novo, uma diretriz nova, um institucional atualizado).

🧪 = só na branch flint-squad-studio, ainda não na develop.

## Os passos na tela

| # | Na tela | O que acontece por trás |
|---|---|---|
| 1 | No header do Squad Studio, escolher o cliente no seletor. A aba **Squads do {cliente}** aparece. | O Studio passa a pedir tudo no escopo desse cliente, sem trocar o cliente da sidebar. |
| 2 | Seção **Squads**: ver os squads já associados. Para associar um squad do acervo, abrir o card ou a ficha dele e marcar o cliente em **Associar a clientes**. Para um squad novo, **Criar squad** aqui mesmo. | A [[audiencia]] do squad ganha o cliente. Squad criado na aba já nasce associado. |
| 3 | Conferir que cada squad associado está **publicado** (chip **Ativa**). | Só squad publicado roda e entra na sugestão da home. |
| 4 | Seção **Diretrizes**: escrever em **Tom e regras** como agir com o cliente (tom, termos, o que evitar) e **Salvar**. Toast: "Diretrizes salvas". | Grava as diretrizes da [[camada-do-cliente]]. Até 20.000 caracteres. |
| 5 | Abrir **Como o agente vê** sob o editor e ler o bloco. 🧪 | Mostra exatamente o texto que os agentes recebem, já com o corte de tamanho. |
| 6 | Seção **Dossiês**: no card **Documentos de {cliente}**, **Adicionar documento** → **Texto**, **Link** (**Adicionar link**, **Capturar página**) ou **Arquivo** (**Enviar arquivo**). | Cada documento vai inteiro no contexto dos agentes. Link de página pública é capturado como texto e pode ser recapturado depois. Até 100.000 caracteres por documento. |
| 7 | (Opcional) Seção **Agentes**: ajustar um agente só para este cliente e **Salvar**. Toast: **Agente personalizado para {cliente}**. **Voltar ao original** desfaz. | Grava uma cópia do agente para o cliente; o do acervo não muda. Não verificado de ponta a ponta no motor da v4. |
| 8 | Pedir ao time técnico para **ligar personalizar** em cada squad associado. | Sem esse interruptor, a sessão ignora diretrizes e documentos. Hoje não há botão na tela. |
| 9 | Testar: entrar como o cliente (ou com ele escolhido), escrever um desafio na home e conferir a sugestão; rodar uma sessão curta. | A home sugere **só squads associados** (os Geral não entram na sugestão, embora rodem). Ver [[rodar-uma-sessao]]. |

## O que não fazer nesta tela

- **Fato que o agente deve citar como fonte** vai em [[dossie]] da Biblioteca, não nas Diretrizes. A régua da tela: "Diretriz diz como agir, em todo squad e em toda fase. Fatos vão em Dossiês; o que muda só numa fase vai no comportamento do agente, na ficha do squad."
- **Material de um desafio específico** vai como [[anexo]] na home, na hora do desafio. O documento do cliente vale em **toda** sessão dele.

## O que pode dar errado

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| Os agentes ignoram as diretrizes | o squad não tem **personalizar** ligado | pedir ao time técnico para ligar (`PUT /squad/catalog/squads/{slug}/personalizar`) |
| O squad não aparece na sugestão da home | o squad é **Geral** (não entra na sugestão) ou não está publicado | associar o cliente explicitamente e publicar |
| O cliente não consegue iniciar a sessão do squad | o cliente não está na audiência | **Associar a clientes** |
| "O texto passa de 20.000 caracteres" e o Salvar apagado | diretrizes acima do teto | resumir; detalhes vão em documentos |
| **Adicionar documento → Texto** falha | o documento nasce vazio e o servidor recusa documento vazio ("O documento está vazio."), pela leitura do código; não testado na tela | criar por **Arquivo** ou **Link**, ou avisar o time |
| **Capturar página** falha | página privada, interna, fora do ar ou lenta (mais de 10 s) | colar o texto num arquivo e enviar por **Arquivo** |
| O bloco aparece cortado em **Como o agente vê** | soma acima de 24.000 caracteres | encurtar documentos ou tirar os menos úteis |
| Pastas de dossiê, complemento de documento do acervo, sites de pesquisa e comportamento por célula não aparecem | a v4 ainda não guarda esses quatro recursos (🧪 desligados em `recursos-da-camada.ts`; na develop eles aparecem e falham) | aguardar o porte; não há alternativa na tela |
| Mudei a diretriz e a sessão em curso mudou de tom | a camada é lida ao vivo, sem fixação por sessão | editar fora de sessões em andamento |

## Relações

- [[camada-do-cliente]] e [[chaves-do-cliente]]: o que se grava e onde.
- [[audiencia]]: quem vê e roda cada squad.
- [[squad-studio]]: onde a aba mora.
- [[triagem]]: a sugestão da home.
- [[criar-um-squad]]: quando o cliente precisa de um squad novo.
- [[rodar-uma-sessao]]: o teste final.

> [!example]- Para devs e agentes de IA
> - Rotas: audiência em `/squad/catalog/*` (`PUT …/audience`, `PUT …/personalizar`); camada em `/squad/clients/{tenant}/layer*` (escrita na develop desde `8664fdb15`; `resumo`, `preview`, `acervo` e a recusa de `?agent=` só na flint-squad-studio, commit `16b4be21f`). `setPersonalizar` existe em `use-squad-audience.ts` e não tem chamador.
> - Novo texto: `ClientLayerEditor.novoTexto` envia `corpoMd: ""`; `clean_document_body` recusa vazio com 422.
> - Triagem: `squad_associated_to` (só linha em `squad_tenant`), D-5.
> - Injeção: `PersonalizedSessionCatalog` (teto `DEFAULT_MAX_CHARS` 24.000, sem env).
