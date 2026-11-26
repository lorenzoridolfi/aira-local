import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Code Block",
  tags: ["data-display", "editor", "code", "collapsible"],
  description:
    "Bloco de código no estilo GitHub — numeração de linha, realce por linguagem, faixa acesa por âncora e cópia. Só leitura por padrão; vira editor inline quando recebe onChange ou onCommit. CodeSurface é o mesmo miolo sem moldura, para viver dentro de um Accordion, Dialog ou Drawer.",
  pattern: "function",
  exports: ["CodeBlock", "CodeSurface", "CodeBlockCopyButton"],
  props: [
    {
      name: "value",
      type: "string",
      description:
        "O texto. É a fonte da verdade nos três modos: só leitura (sem onChange/onCommit), controlado (com onChange) e rascunho local (só onCommit — o componente segura as teclas até a pausa).",
    },
    {
      name: "language",
      type: '"yaml" | "json" | "markdown" | "plain"',
      default: '"plain"',
      description:
        "Realce embutido. Tokenizadores de linha, não parsers: continuam pintando enquanto o texto está inválido no meio de uma edição. Ignorado quando tokenize é passado.",
    },
    {
      name: "tokenize",
      type: "(lines: readonly string[]) => readonly CodeToken[][]",
      description:
        "Realce próprio, para uma linguagem fora das três. Memoize a função — ela entra na lista de dependências do useMemo interno.",
    },
    {
      name: "onChange",
      type: "(value: string) => void",
      description:
        "Cada tecla. Presente, o bloco fica editável e controlado por quem chama — você guarda o texto e devolve por value.",
    },
    {
      name: "onCommit",
      type: "(value: string) => void",
      description:
        "Texto pronto: dispara depois de commitDelay, no blur e ao desmontar. Sem onChange, o componente mantém um rascunho local — é o modo certo quando quem recebe canoniza o texto e reescrever o campo a cada tecla moveria o cursor.",
    },
    {
      name: "commitDelay",
      type: "number",
      default: "400",
      description: "Pausa (ms) que a mão precisa dar antes do onCommit disparar.",
    },
    {
      name: "readOnly",
      type: "boolean",
      default: "false",
      description:
        "Força só leitura mesmo com onChange/onCommit. Sem textarea não há debounce nem rastreio de cursor — é o caminho barato.",
    },
    {
      name: "highlight",
      type: "[number, number] | null",
      default: "null",
      description:
        "Faixa acesa, primeira e última linha em base 1 sobre value. É o equivalente ao anchor de linha do GitHub. Não é deslocado por startLine.",
    },
    {
      name: "scrollToHighlight",
      type: "boolean",
      default: "false",
      description:
        "Rola até a faixa acesa quando ela muda. Use scrollKey para rolar de novo até a MESMA faixa (duas seções que caem no mesmo trecho).",
    },
    {
      name: "showLineNumbers",
      type: "boolean",
      default: "true",
      description:
        "Numeração grudada à esquerda, presente também durante a edição. A largura acompanha a contagem de dígitos.",
    },
    {
      name: "startLine",
      type: "number",
      default: "1",
      description: "Número da primeira linha, para exibir um recorte de arquivo.",
    },
    {
      name: "size",
      type: '"sm" | "md"',
      default: '"md"',
      description:
        "sm = 18px de linha (text-tiny), md = 20px (text-xs). A altura em px e a classe saem da mesma tabela — é o que mantém a faixa colada no texto.",
    },
    {
      name: "maxHeight",
      type: "number | string",
      description: "A partir desta altura o bloco passa a rolar na vertical.",
    },
    {
      name: "error",
      type: "string | null",
      description:
        "Erro de quem leu o texto de volta. Vira uma faixa com role='alert' abaixo do código.",
    },
    {
      name: "title",
      type: "React.ReactNode",
      description:
        "Nome do arquivo ou do trecho, no cabeçalho. Quando é string, também nomeia os botões de copiar e recolher (CodeBlock).",
    },
    {
      name: "badge",
      type: "React.ReactNode",
      description: "Selo curto ao lado do título, ex: 'front matter' (CodeBlock).",
    },
    {
      name: "meta",
      type: "React.ReactNode",
      description: "Linha discreta de contexto, ex: '92 linhas · usado por 4 squads' (CodeBlock).",
    },
    {
      name: "actions",
      type: "React.ReactNode",
      description: "Botões extras à direita do cabeçalho, antes do copiar (CodeBlock).",
    },
    {
      name: "collapsible",
      type: "boolean",
      default: "false",
      description:
        "Mostra o chevron e deixa o próprio bloco abrir e fechar. O cabeçalho inteiro é o alvo: o hover acende a linha toda, o clique em qualquer ponto que não seja outro botão abre e fecha, e o chevron não tem hover nem tooltip próprios. As actions só aparecem com o ponteiro na linha ou o foco dentro dela (em edição ficam à vista). Dentro de um Accordion, deixe de fora — quem abre é o trigger. Aceita open/defaultOpen/onOpenChange (CodeBlock).",
    },
    {
      name: "frame",
      type: '"card" | "plain"',
      default: '"card"',
      description:
        "card desenha borda e fundo; plain entrega só o cabeçalho e o código, para quem já está dentro de uma moldura (CodeBlock).",
    },
    {
      name: "copyable",
      type: "boolean",
      default: "true",
      description:
        "Botão de copiar no canto direito do cabeçalho. Para outra ordem — o alternador de vista ancorado à direita, por exemplo — passe false e monte o CodeBlockCopyButton dentro das actions (CodeBlock).",
    },
    {
      name: "copyLabel",
      type: "string",
      default: '"Copiar"',
      description:
        "Rótulo do copiar — vira o tooltip E o aria-label. Curto de propósito: quem diz QUAL conteúdo é o title, no mesmo cabeçalho (CodeBlock).",
    },
    {
      name: "onSave",
      type: "(value: string) => string | null | void",
      description:
        "Editar e salvar: o bloco nasce em leitura e ganha Editar à direita do copiar; Editar abre o bloco e o torna escrevível, e o botão vira Salvar. Devolva uma frase de erro para continuar em edição (ela vira a faixa de erro) ou nada para voltar à leitura. Em edição o miolo é o código, mesmo com children (CodeBlock).",
    },
    {
      name: "onEditingChange",
      type: "(editing: boolean) => void",
      description:
        "Avisado ao entrar e ao sair da edição de onSave — para quem precisa segurar a tela parada enquanto há texto por salvar (CodeBlock).",
    },
    {
      name: "children",
      type: "React.ReactNode",
      description:
        "Corpo alternativo. Sem isto o bloco mostra o código; com isto, o cabeçalho segue sendo a barra de ferramentas do documento e o miolo é seu — é como um par Preview ⇄ Código vive no MESMO bloco, com o alternador entre as actions (CodeBlock).",
    },
  ],
  examples: [
    {
      tab: "Leitura",
      code: `import { CodeBlock } from "@aira/ui/components/code-block";\n\n<CodeBlock\n  title="crisis-committee.md"\n  badge="front matter"\n  meta="92 linhas · usado por 4 squads"\n  language="yaml"\n  value={file.text}\n  maxHeight={480}\n/>`,
    },
    {
      tab: "Edição",
      code: `{/* Rascunho local: o componente segura as teclas e entrega o texto\n   400 ms depois da pausa, no blur e ao desmontar. */}\n<CodeBlock\n  title="crisis-committee.md"\n  language="yaml"\n  value={file.text}\n  onCommit={(text) => setError(applyDraft(file.id, text))}\n  error={error}\n  highlight={anchor}\n  scrollToHighlight\n/>\n\n{/* Controlado: você é dono do texto. */}\n<CodeBlock language="json" value={json} onChange={setJson} />`,
    },
    {
      tab: "Preview ⇄ Código",
      code: `{/* Um bloco só: o cabeçalho é a barra de ferramentas do documento e o\n   miolo troca. Sem children, o bloco mostra o código.\n\n   copyable={false} + CodeBlockCopyButton nas actions porque o alternador\n   fica ancorado na ponta direita — baixar e copiar vêm antes dele. */}\n<CodeBlock\n  title={doc.name}\n  meta={\`\${text.split("\\n").length} linhas\`}\n  language="markdown"\n  value={text}\n  onChange={setText}\n  copyable={false}\n  actions={\n    <>\n      <IconButton size="xs" label="Baixar" onClick={download}>\n        <Download />\n      </IconButton>\n      <CodeBlockCopyButton value={text} />\n      <ToggleGroup type="single" variant="outline" size="xs"\n        aria-label="Modo de visualização"\n        value={view} onValueChange={(v) => v && setView(v)}>\n        <ToggleGroupItem value="preview" aria-label="Preview"><Eye /></ToggleGroupItem>\n        <ToggleGroupItem value="code" aria-label="Código"><CodeXml /></ToggleGroupItem>\n      </ToggleGroup>\n    </>\n  }\n>\n  {view === "preview" ? <div className="p-4"><Markdown>{text}</Markdown></div> : undefined}\n</CodeBlock>`,
    },
    {
      tab: "Dentro de accordion",
      code: `import { CodeSurface } from "@aira/ui/components/code-block";\n\n<Accordion type="single" collapsible size="sm">\n  <AccordionItem value={file.id} variant="card">\n    <AccordionTrigger className="font-mono">{file.name}</AccordionTrigger>\n    <AccordionContent className="p-0">\n      <CodeSurface\n        language="yaml"\n        value={file.text}\n        size="sm"\n        label={\`Código de \${file.name}\`}\n      />\n    </AccordionContent>\n  </AccordionItem>\n</Accordion>`,
    },
    {
      tab: "Recolhível sozinho",
      code: `{/* Fora de um Accordion, o próprio bloco abre e fecha. */}\n<CodeBlock\n  title="manifest.yaml"\n  meta="18 linhas"\n  language="yaml"\n  value={manifest}\n  collapsible\n  defaultOpen={false}\n/>\n\n{/* Ou controlado por quem chama: */}\n<CodeBlock collapsible open={open} onOpenChange={setOpen} value={manifest} />`,
    },
    {
      tab: "Editar e salvar",
      code: `{/* Nasce em leitura; Editar vira Salvar. Devolver uma frase mantém o bloco
   em edição, com a faixa de erro. */}
<CodeBlock
  title="contrato.json"
  meta="4 linhas"
  language="json"
  value={contrato}
  collapsible
  defaultOpen={false}
  onSave={(texto) => {
    try {
      JSON.parse(texto);
    } catch {
      return "JSON inválido. Confira as vírgulas e as aspas.";
    }
    setContrato(texto);
  }}
/>`,
    },
    {
      tab: "Linguagem própria",
      code: `import { CodeSurface } from "@aira/ui/components/code-block";\nimport type { CodeToken } from "@aira/ui/components/code-block";\n\n// Memoize: a função entra na lista de dependências do realce.\nconst tokenizeSql = useCallback(\n  (lines: readonly string[]): CodeToken[][] =>\n    lines.map((line) => [{ t: line, k: "text" }]),\n  [],\n);\n\n<CodeSurface value={query} tokenize={tokenizeSql} />`,
    },
  ],
  accessibility: [
    "Só leitura: a região rolável recebe tabIndex=0, role='group' e o nome de label — sem isso quem navega por teclado não alcança o scroll horizontal. O <pre> pintado fica legível para leitor de tela.",
    "Editável: o textarea carrega o texto (aria-label vem de label ou do title) e a camada pintada vira aria-hidden, para o conteúdo não ser lido duas vezes.",
    "Escape tira o foco do editor — sem essa saída, o Tab (que insere dois espaços) prenderia quem navega por teclado dentro do campo.",
    "O botão de recolher tem aria-expanded e aria-controls apontando para o corpo. Os rótulos são curtos ('Copiar', 'Recolher', 'Editar', 'Salvar') porque o title está no mesmo cabeçalho; numa lista de blocos onde isso não baste, passe copyLabel.",
    "Recolhível, o clique no cabeçalho é atalho de ponteiro; o teclado abre e fecha pelo chevron, que segue sendo botão com aria-expanded. As actions escondidas voltam com o foco dentro da linha (focus-within), então Tab alcança Baixar, Copiar e Editar.",
    "A numeração de linha é aria-hidden: ela orienta o olho, não a leitura.",
    "error vira uma faixa com role='alert', anunciada assim que o texto deixa de ser válido.",
  ],
  dos: [
    "Use CodeBlock quando o trecho tem nome próprio (arquivo, snippet) e CodeSurface quando a casca ao redor já tem título — Accordion, Dialog, Drawer.",
    "Prefira onCommit a onChange quando quem recebe canoniza o texto (aspas, dobra de linha): reescrever o campo a cada tecla move o cursor debaixo da mão.",
    "Passe maxHeight em arquivos longos — sem ele o bloco cresce e empurra a página inteira.",
    "Aponte trechos com highlight + scrollToHighlight quando outra parte da tela (uma árvore, um índice) decide o que está em foco.",
    "Dentro de um Accordion, deixe collapsible de fora e use AccordionContent className='p-0' — dois chevrons na mesma linha confundem quem abre o quê.",
    "Trocando o fundo do bloco, troque className e surfaceClassName juntos: a numeração é sticky e o código passa por baixo dela, então ela herda a cor do CodeSurface — que precisa bater com a do card.",
    "Num par Preview ⇄ Código, use UM bloco com children e o alternador nas actions: o cabeçalho vira a barra de ferramentas do documento, ao lado do copiar, que age sobre o mesmo conteúdo.",
  ],
  donts: [
    "Não espere quebra automática de linha: uma linha lógica é sempre uma linha visual, senão o número ao lado apontaria para a linha errada. Linha longa rola na horizontal, como no GitHub.",
    "Não troque o tamanho da fonte por className — a altura da linha em px e a classe saem da mesma tabela, e mexer só numa descola a faixa acesa do texto.",
    "Não use como campo de formulário curto: para uma ou duas linhas de texto livre, Textarea ou Input custam menos.",
    "Não passe onChange e espere o rascunho local: com onChange você é dono do texto e precisa devolvê-lo por value a cada tecla.",
  ],
};

export default meta;
