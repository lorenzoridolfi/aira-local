# Arquivos: a sessão em janela

**Data:** 2026-10-23 · **Origem:** spec de mesmo nome da `ai-squad-admin` do PC.
**Nesta branch (`flint-squad-completo`, 26/10):** só a parte da sessão. A spec do PC cobre
também o Espaço e o contexto do cliente, que não entram aqui; a tela de referência dela (o
contexto do cliente) não existe nesta branch, então a anatomia vai descrita por inteiro abaixo.

## 1. Por que

Cada área que mostra arquivo tinha o seu jeito de listar, abrir e ler: o mesmo `.md` aparecia
formatado num lugar e cru noutro, com listas de formatos, funções de baixar e mapas de ícone por
tipo que discordavam. As peças de `components/shared/arquivos/` são o padrão comum, e cada área
adota o que se aplica ao domínio dela, e só isso. Aqui, a área que adotou é a sessão.

## 2. Decisões (23/10)

1. O `.md`, e o texto extraído de Office, abre **formatado** por padrão, com a alternância para
   o código ao lado.
2. A **sessão** (`/canvas/:sessionId`) passa ao layout de janela: o que ficava à direita do chat
   (as abas, a árvore e o arquivo) abre numa **janela** (§4). O **Compartilhar** sai do header,
   e a aba **Entregável** usa o ícone do Squad Studio (`LayoutTemplate`) no lugar do `Shapes`.

## 3. As camadas

O padrão não é "o visualizador inteiro em todo lugar". Cada área recebe a combinação que o
domínio pede; a sessão usa B, C2 e D.

| Camada | O que é |
|---|---|
| **B. Barra do arquivo** (`BarraDoArquivo`) | 40px, nome em `text-xs` e ícone em `size-3.5`: ícone · nome · estado, à esquerda; o alternador Visualizar · Código no meio; à direita só as ações que a tela passar (na sessão, baixar). |
| **C2. Corpo de texto** (`CorpoDeTexto`) | `ChatMarkdown` no Visualizar e `CodeSurface` no Código, sem cabeçalho próprio: a barra B já é a barra de ferramentas do arquivo. Na sessão, só leitura. |
| **D. Janela** (`CanvasComJanela` + `JanelaComArvore`) | O cartão com 8px de margem, do topo ao pé ao lado do chat: `Resizable` do DS pela borda da esquerda, X no canto que a fecha e deixa o chat com a página. Dentro, a divisa árvore · arquivo se arrasta (200 a 480px), e a coluna da árvore recolhe (botão `PanelLeftClose` ou arrasto abaixo do mínimo), voltando por um botão à esquerda da barra do arquivo. O header de 48px fica só sobre a coluna do chat e vem em partes (`logo`, `titulo`, `fim`): recolhido o chat, ele some com a coluna e as partes vão à barra da janela. Recolher o chat é opcional (`chatRecolhivel`) e só a sessão passa. |

## 4. A sessão em janela

Antes, o `CanvasHeader` atravessava a tela com as abas no meio e Baixar · Compartilhar à
direita, e o corpo (`SquadFilesView`, com a árvore deslizando pelo `CanvasTreePane`) ocupava
tudo ao lado do chat. Passa a ser:

- **Header só sobre o chat** (`HeaderDaSessao`): logo, nome editável, histórico e o
  `CanvasChatToggle`. Com o chat recolhido, as partes vão à barra da janela. Com a janela
  fechada, ganha o `IconButton` **Mostrar arquivos** (`Folder`).
- **Janela** (`JanelaDaSessao`): a barra de cima leva as abas **Arquivos** (`Folder`) ·
  **Entregável** (`LayoutTemplate`), o **Baixar** (.md e PDF) e o X. Na aba Arquivos, a árvore
  e o arquivo lado a lado, com a divisa arrastável; no Entregável, o conteúdo ocupa a janela
  inteira, sem árvore. A aba Arquivos fica montada e escondida fora dela, para a seleção e as
  pastas abertas não se perderem.
- **Compartilhar sai:** o botão e o `SendByEmailModal` deste header. Somem as props que só
  serviam a ele.
- **O gate:** o véu (`VeuDeValidacao`) cobre só a janela, e o gate que foca uma fase
  (`focusPhaseId`) reabre a janela se ela estiver fechada. A resposta vai pelo `POST …/approve`
  do v4.
- O `CanvasTreePane` sai da sessão; continua no compor do Studio e no fluxo mock da biblioteca.

**Diferenças desta branch para a spec do PC:** não há a aba **Apresentação** (o `HubTab` daqui é
só `files` e `deliverable`), e o Baixar oferece sempre .md e PDF. A árvore não tem o "Guardar
nos documentos do cliente" dos anexos, que depende do contexto do cliente.

| Peça | O que a sessão usa | Fica como é |
|---|---|---|
| `SquadFilesView` | árvore `xs`, `fileIcon`, anexos numa pasta, barra B com Baixar `.md`, C2 só leitura, o zip pelo `baixarBlob` | gerado pelo motor, sem enviar, renomear ou excluir |
| `SquadSessionCanvas` | Arquivos montada sempre, Entregável por cima | o readout e o layout do Studio (`deliverable_layout`) |

## 5. Defeito que entra junto

- A árvore da sessão era `sm`, contra a regra das colunas: passa a `xs`.

## 6. Onde as peças moram

`components/shared/arquivos/`, não o `@aira/ui`: os tipos são do app e a peça ainda vai mudar. Só
se generaliza o que a segunda área precisar.

## 7. Fases (nesta branch)

1. **Base.** As peças de `components/shared/arquivos/` (`formatos`, `estado-do-arquivo`,
   `baixar`, `BarraDoArquivo`, `CorpoDoArquivo`, `CorpoDeTexto` com `AlternadorDeVista`,
   `CanvasComJanela` + `JanelaComArvore`) chegaram com o merge do PC (`a8dc11a50`).
2. **Sessão.** Entrou em 26/10 (`407a68811`; plano `2026-10-23-arquivos-fase-3-sessao.md`, com
   a ressalva desta branch no topo): o `CanvasView` monta o `CanvasComJanela` com
   `chatRecolhivel` e comanda o chat pelo `ref`; o header virou partes (`HeaderDaSessao`), a
   barra da janela leva as abas, o Baixar e o X (`JanelaDaSessao`), e o Compartilhar saiu.
   Ficaram: o fluxo mock da biblioteca (`DeliveryCanvas`, ainda no `CanvasTreePane`) entra na
   janela como estava, e o `CanvasShell` fica para o compor e o editor de agente.

As fases do PC para o Espaço e o contexto do cliente não entram aqui. As de dossiês e métodos
ainda não foram feitas no PC.
