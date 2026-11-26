import { useEffect, useRef } from "react";
import { Download, Folder } from "lucide-react";
import { parse as parseYaml } from "yaml";
import { CodeBlock, CodeBlockCopyButton } from "@aira/ui/components/code-block";
import { IconButton } from "@aira/ui/components/icon-button";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { SectionCard } from "@aira/ui/components/section-card";
import { baixarTexto } from "../../lib/download";
import { ARQUIVOS_DO_MODULO, type ArquivoDoModulo, type ModulosCorpus } from "../lib/modulos";
import { useStudioStoreOptional } from "../lib/studio-store";
import { ModuloPreview } from "../modulos/ModuloPreview";

/**
 * Um COMPONENTE da biblioteca (10/09, noite): o que ele é, a prévia e os
 * prompts. É a ficha que o painel à direita da grade mostra, do card sob o
 * mouse.
 *
 * Quem lê ESCOLHE componentes, não os escreve (usuário, 17/09, com o print da
 * ficha: "se o user nunca vai criar os componentes pra que ele precisa ver
 * isso?"). Por isso saíram os chips `Componente` e de origem, o slug solto, e a
 * tabela `Gerado por · Entra nos templates · Precisa de · Comporta`. Em 18/09
 * saiu também o bloco de situação no squad com o "Adicionar ao entregável"
 * (usuário, com o bloco riscado: "apague o bloco"): adicionar um componente é
 * pelo "Adicionar componente" no pé de cada aba da Estrutura do template em uso
 * (`DeliverableStructure`).
 *
 * A prévia é o bloco real da sala sobre o exemplo do contrato (`ModuloPreview`).
 *
 * Abaixo da prévia, os PROMPTS (usuário, 18/09): os dois arquivos da pasta do
 * módulo no corpus, `modulo.yaml` e `contrato.json`, na mesma pilha de blocos
 * recolhíveis dos `.md` de um modo em Métodos (`MethodModeStack`). O
 * `contrato.json` é o que o modelo lê para preencher o bloco
 * (`deliverable._exemplo_montado` o mescla no exemplo do template).
 */
export function ComponenteDetail({
  slug,
  corpus,
  onEditandoChange,
}: {
  slug: string;
  corpus: ModulosCorpus;
  /** Avisa quando algum prompt está em edição: a ficha segue o card sob o mouse,
      e quem a monta a segura parada enquanto houver texto por salvar. */
  onEditandoChange?: (editando: boolean) => void;
}) {
  /* A loja é opcional: fora da autoria (e nos testes sem provider) a ficha só lê. */
  const loja = useStudioStoreOptional();
  const editados = loja?.state.modulosEditados[slug];
  const moduloDoCorpus = corpus.modulos[slug];
  if (!moduloDoCorpus) return null;

  /* O contrato salvo na ficha redesenha a prévia: é ele que o motor leria. Quem
     salva já conferiu que é JSON. */
  const contratoEditado = editados?.["contrato.json"];
  const modulo = contratoEditado
    ? { ...moduloDoCorpus, contrato: JSON.parse(contratoEditado) as Record<string, unknown> }
    : moduloDoCorpus;
  const corpusDaPrevia = contratoEditado
    ? { ...corpus, modulos: { ...corpus.modulos, [slug]: modulo } }
    : corpus;

  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="mx-auto flex max-w-4xl flex-col gap-6 p-6">
        <header className="flex flex-col gap-1">
          <h2 className="text-body font-medium text-foreground">{modulo.nome}</h2>
          {modulo.descricao && <p className="text-caption text-muted-foreground">{modulo.descricao}</p>}
        </header>

        <section aria-label="Prévia" className="flex flex-col gap-2">
          <div className="overflow-x-auto rounded-lg border border-border bg-background p-4">
            <ModuloPreview slug={slug} corpus={corpusDaPrevia} />
          </div>
        </section>

        <PromptsDoComponente
          /* Um rascunho é de UM módulo: trocar de componente remonta a pilha. */
          key={slug}
          arquivos={{ ...moduloDoCorpus.arquivos, ...editados }}
          onSalvar={
            loja
              ? (arquivo, texto) => loja.dispatch({ type: "modulo/arquivo", slug, arquivo, texto })
              : undefined
          }
          onEditandoChange={onEditandoChange}
        />
      </div>
    </ScrollArea>
  );
}

/** Confere a sintaxe antes de salvar: um contrato quebrado derrubaria a prévia, e
    o motor recusaria o arquivo. A frase segue a do Code do Workflows
    (`corpus-files.ts`). `null` = pode salvar. */
function erroDeSintaxe(arquivo: ArquivoDoModulo, texto: string): string | null {
  try {
    if (arquivo === "contrato.json") JSON.parse(texto);
    else parseYaml(texto);
    return null;
  } catch {
    return arquivo === "contrato.json"
      ? "JSON inválido. Confira as vírgulas e as aspas."
      : "YAML inválido. Confira a indentação e as aspas.";
  }
}

const LINGUAGEM: Record<ArquivoDoModulo, { language: "yaml" | "json"; mime: string }> = {
  "modulo.yaml": { language: "yaml", mime: "text/yaml" },
  "contrato.json": { language: "json", mime: "application/json" },
};

/** Os arquivos do módulo, fechados como os métodos de um modo: quem abre a ficha
    procura a prévia primeiro, e o texto cru fica a um clique. */
function PromptsDoComponente({
  arquivos,
  onSalvar,
  onEditandoChange,
}: {
  arquivos?: Partial<Record<ArquivoDoModulo, string>>;
  /** Ausente ⇒ sem Editar (a ficha fora da loja do estúdio só lê). */
  onSalvar?: (arquivo: ArquivoDoModulo, texto: string) => void;
  onEditandoChange?: (editando: boolean) => void;
}) {
  /* Os dois arquivos podem estar em edição ao mesmo tempo; a ficha fica parada
     enquanto qualquer um estiver. */
  const emEdicao = useRef(new Set<ArquivoDoModulo>());
  const avisar = useRef(onEditandoChange);
  useEffect(() => {
    avisar.current = onEditandoChange;
  });
  const marcarEdicao = (arquivo: ArquivoDoModulo, editando: boolean) => {
    if (editando) emEdicao.current.add(arquivo);
    else emEdicao.current.delete(arquivo);
    avisar.current?.(emEdicao.current.size > 0);
  };
  /* Saiu da tela com texto por salvar (outro componente, outra aba): o rascunho
     vai junto, e a ficha não pode ficar presa. */
  useEffect(() => {
    const aberta = emEdicao.current;
    return () => {
      if (aberta.size > 0) avisar.current?.(false);
    };
  }, []);

  const presentes = ARQUIVOS_DO_MODULO.filter((nome) => arquivos?.[nome] !== undefined);
  if (presentes.length === 0) return null;
  return (
    <SectionCard
      variant="stack"
      icon={Folder}
      title="Prompts"
      meta={`${presentes.length} ${presentes.length === 1 ? "arquivo" : "arquivos"}`}
    >
      {presentes.map((nome) => {
        const texto = (arquivos?.[nome] ?? "").trimEnd();
        const linhas = texto.split("\n").length;
        return (
          <article key={nome} aria-label={nome} className="border-b border-border last:border-b-0">
            <CodeBlock
              frame="plain"
              collapsible
              defaultOpen={false}
              title={nome}
              meta={`${linhas} ${linhas === 1 ? "linha" : "linhas"}`}
              language={LINGUAGEM[nome].language}
              value={texto}
              maxHeight={420}
              copyable={false}
              actions={
                <>
                  <IconButton size="xs" label="Baixar" onClick={() => baixarTexto(nome, `${texto}\n`, LINGUAGEM[nome].mime)}>
                    <Download />
                  </IconButton>
                  <CodeBlockCopyButton value={texto} />
                </>
              }
              onSave={
                onSalvar
                  ? (novo) => {
                      const erro = erroDeSintaxe(nome, novo);
                      if (erro) return erro;
                      onSalvar(nome, novo.trimEnd());
                      return null;
                    }
                  : undefined
              }
              onEditingChange={(editando) => marcarEdicao(nome, editando)}
            />
          </article>
        );
      })}
    </SectionCard>
  );
}
