/**
 * A seção **Dossiês** da aba do cliente (spec 2026-10-20 §5.3 e §10.1). De 21/10 a 23/10
 * foram duas seções, Dossiês do cliente e Dossiês do acervo; com o agente virando cópia do
 * cliente (23/10), a aba passou a ser Squads · Diretrizes · Agentes · Dossiês, e as duas
 * voltaram a uma lista só, sem bloco do acervo à parte (o "Igual para todo cliente" deixou
 * de valer quando o cliente passou a editar): os dossiês dele, com **Criar dossiê** no topo
 * da coluna (pastas de documentos que todo agente dos squads dele pode abrir; Renomear e
 * Excluir no ⋮), seguidos dos dossiês da MJV que os agentes dos squads dele leem, numa
 * grade de cards só, como Dossiês da biblioteca (`KnowledgeFolderCards`). O card abre o
 * segundo nível na `ColunaDoAberto`:
 * os documentos do dossiê do cliente com **Adicionar documento** e **Mover para…**, ou os
 * documentos daquele dossiê do acervo que os agentes do cliente leem, cada um com o
 * complemento que o cliente escreveu. O acervo só se lê aqui; quem o escreve é o
 * mjv-admin, na Biblioteca. A contagem à direita conta documentos no dossiê do cliente e
 * complementos no do acervo.
 *
 * Nada aqui lê a loja do estúdio: o acervo vem de `GET …/layer/acervo`, os dossiês e
 * documentos de `GET /layer`, e o alcance de `resumo`. A busca do cabeçalho (`busca`)
 * recorta a grade pelo nome do dossiê e dos documentos dele.
 */

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { ArtifactTree, type TreeNode } from "@aira/ui/patterns/artifact-tree";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { ShelfActionRow } from "@/components/shared/ShelfCommandRow";
import { folderIcon, leafIcon } from "@/components/shared/tree-icons";
import { menuDoNo } from "@/components/shared/tree-context-menu";
import { cn } from "@/lib/utils";
import { useTenants } from "@/features/tenants/hooks/use-tenants";
import {
  ClientLayerContent,
  ClientLayerTree,
  DIRETRIZES_ID,
  dossieDoDocumento,
  useClientLayerView,
} from "../../components/ClientLayerEditor";
import { ColunaDoAberto, Moldura, SOB_A_TRILHA, Trilha, type Passo } from "../../components/Moldura";
import { LibrarySectionHeader } from "../../library/LibrarySectionHeader";
import {
  useClientLayerAcervo,
  useClientLayerResumo,
  type ClientLayerCamada,
  type ClientLayerDoc,
  type ClientLayerDossie,
  type DocumentoDoAcervo,
} from "../../lib/use-client-layer";
import { plural } from "../../lib/readout";
import { fraseDeAlcance } from "./alcance";
import { KnowledgeFolderCards, type KnowledgeFolderCard } from "@/features/knowledge/KnowledgeFolderCards";
import { ComplementoDoAcervo, nomeDoDocumento } from "./ComplementoDoAcervo";
import { ExcluirDossieDialog, NomeDoDossieDialog } from "./DossieDoClienteDialogs";
import { RECURSOS_DA_CAMADA } from "./recursos-da-camada";

/** `dossie: null` é a linha Sem dossiê: o documento de antes dos dossiês. */
type Aceso = { tipo: "cliente"; dossie: string | null } | { tipo: "acervo"; dossie: string };

const SEM_DOSSIE = "cliente:sem-dossie";
const prefixoDoCliente = "cliente:";
const prefixoDoAcervo = "acervo:";
const CAMADA_DO_CLIENTE: ClientLayerCamada = {};

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function ClientDossiesView({
  tenantId,
  header,
  busca = "",
}: {
  tenantId: string;
  /** O cabeçalho da seção (as abas da aba do cliente), de quem monta a aba. */
  header?: ReactNode;
  /** O termo da lupa do cabeçalho: recorta a grade. Vazio, a grade inteira. */
  busca?: string;
}) {
  const { tenants } = useTenants();
  const nome = tenants.find((t) => t.id === tenantId)?.name ?? "Cliente";
  const resumo = useClientLayerResumo(tenantId);
  const acervo = useClientLayerAcervo(tenantId);
  const view = useClientLayerView(tenantId, nome, CAMADA_DO_CLIENTE, () => resumo.recarregar());
  const { layer } = view;

  const [escolhido, setEscolhido] = useState<Aceso | null>(null);
  const [refAcesa, setRefAcesa] = useState<string | null>(null);
  const [nomeando, setNomeando] = useState<{ dossie?: ClientLayerDossie } | null>(null);
  const [excluindo, setExcluindo] = useState<ClientLayerDossie | null>(null);
  /* Trocar de cliente volta à grade dele. */
  useEffect(() => {
    setEscolhido(null);
    setRefAcesa(null);
  }, [tenantId]);

  const docs = layer.data.documentos;
  const dossies = useMemo(
    () => [...layer.data.dossies].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    [layer.data.dossies],
  );
  /* Os documentos por dossiê, uma vez por render: o órfão (dossiê que não veio na lista)
     conta como Sem dossiê, nos cards, na coluna e no editor. */
  const porDossieDoCliente = useMemo(() => {
    const grupos = new Map<string | null, ClientLayerDoc[]>();
    for (const d of docs) {
      const chave = dossieDoDocumento(d, dossies);
      grupos.set(chave, [...(grupos.get(chave) ?? []), d]);
    }
    return grupos;
  }, [docs, dossies]);
  const docsDe = (dossie: string | null) => porDossieDoCliente.get(dossie) ?? [];
  const semDossie = docsDe(null);
  /* Sem pastas na v4 (`recursos-da-camada.ts`), os documentos do cliente moram num card só,
     que existe mesmo vazio: é por ele que se adiciona o primeiro documento. */
  const comPastas = RECURSOS_DA_CAMADA.dossiesDoCliente;
  const comSemDossie = semDossie.length > 0 || (!comPastas && !layer.error);
  const rotuloSemDossie = comPastas ? "Sem dossiê" : `Documentos de ${nome}`;

  const porDossie = useMemo(() => {
    const grupos = new Map<string, DocumentoDoAcervo[]>();
    for (const d of acervo.data ?? []) grupos.set(d.dossie, [...(grupos.get(d.dossie) ?? []), d]);
    return grupos;
  }, [acervo.data]);

  /* Sem escolha a seção é a grade. O aberto que sumiu da lista (o dossiê excluído aqui ou
     em outra aba, o órfão do acervo cujo complemento foi excluído) volta a ela, em vez de
     um segundo nível vazio. */
  const valido = (a: Aceso | null): a is Aceso =>
    a !== null &&
    (a.tipo === "acervo"
      ? acervo.data === null || porDossie.has(a.dossie)
      : a.dossie === null
        ? comSemDossie
        : layer.loading || dossies.some((d) => d.id === a.dossie));
  const aceso: Aceso | null = valido(escolhido) ? escolhido : null;

  const dossieAceso = aceso?.tipo === "cliente" && aceso.dossie ? dossies.find((d) => d.id === aceso.dossie) : null;
  const nomeDoAceso = aceso?.tipo === "cliente" ? (dossieAceso?.nome ?? (aceso.dossie ? "" : rotuloSemDossie)) : "";
  const docsDoAceso = aceso?.tipo === "cliente" ? docsDe(aceso.dossie) : [];
  const primeiroDoAceso = docsDoAceso[0]?.id;

  /* O dossiê do cliente abre no primeiro documento, como o do acervo: aqui não há a linha
     Diretrizes. */
  const { selecionado, selecionar } = view;
  useEffect(() => {
    if (aceso?.tipo === "cliente" && selecionado === DIRETRIZES_ID && primeiroDoAceso) {
      selecionar(primeiroDoAceso);
    }
  }, [aceso, selecionado, selecionar, primeiroDoAceso]);
  /* Só documento deste dossiê abre o editor: o recém-criado, antes de a lista voltar, e o
     recém-excluído deixariam o editor de Diretrizes dentro de Dossiês. */
  const docAberto = docsDoAceso.find((d) => d.id === selecionado) ?? null;

  const doDossie = aceso?.tipo === "acervo" ? (porDossie.get(aceso.dossie) ?? []) : [];
  const documentoAceso = doDossie.find((d) => d.ref === refAcesa) ?? doDossie[0] ?? null;

  const abrirDoCliente = (dossie: string | null) => {
    setEscolhido({ tipo: "cliente", dossie });
    view.selecionar(docsDe(dossie)[0]?.id ?? DIRETRIZES_ID);
  };
  const abrirDoAcervo = (dossie: string) => {
    setEscolhido({ tipo: "acervo", dossie });
    setRefAcesa(null);
  };

  /* As linhas se comportam como as de Dossiês (21/10): o dossiê do cliente é `folder`, para
     receber o documento arrastado da coluna ao lado, e o clique direito abre o mesmo ⋮.
     "Sem dossiê" e os do acervo seguem `file`: não recebem documento. */
  const doCliente: TreeNode[] = [
    ...dossies.map((d) => ({
      id: `${prefixoDoCliente}${d.id}`,
      name: d.nome,
      kind: "folder" as const,
      icon: folderIcon(aceso?.tipo === "cliente" && aceso.dossie === d.id),
      /* A contagem que vira ⋮ no hover, como no dossiê da Biblioteca. Carregando, sem
         número: 0 diria que não há nenhum. */
      actionsIdle: layer.loading ? undefined : String(docsDe(d.id).length),
      source: d.id,
      actions: [
        {
          id: "renomear",
          label: "Renomear",
          icon: <Pencil className="size-3.5" />,
          onSelect: () => setNomeando({ dossie: d }),
        },
        {
          id: "excluir",
          label: "Excluir",
          icon: <Trash2 className="size-3.5" />,
          tone: "destructive" as const,
          onSelect: () => setExcluindo(d),
        },
      ],
    })),
    ...(comSemDossie
      ? [
          {
            id: SEM_DOSSIE,
            name: rotuloSemDossie,
            kind: "file" as const,
            icon: folderIcon(aceso?.tipo === "cliente" && aceso.dossie === null),
            meta: String(semDossie.length),
            source: SEM_DOSSIE,
          },
        ]
      : []),
  ];
  const doAcervo: TreeNode[] = [...porDossie.entries()].map(([dossie, itens]) => {
    const complementos = itens.filter((d) => d.complemento).length;
    return {
      id: `${prefixoDoAcervo}${dossie}`,
      name: dossie,
      kind: "file",
      icon: folderIcon(aceso?.tipo === "acervo" && aceso.dossie === dossie),
      meta: complementos > 0 ? String(complementos) : undefined,
      source: dossie,
    };
  });
  const selecionadoNaColuna =
    aceso === null
      ? undefined
      : aceso.tipo === "acervo"
        ? `${prefixoDoAcervo}${aceso.dossie}`
        : aceso.dossie === null
          ? SEM_DOSSIE
          : `${prefixoDoCliente}${aceso.dossie}`;

  /** Soltar um documento num dossiê do cliente o move para ele. */
  const soltarDocumento = (node: TreeNode, docId: string) => {
    if (!node.id.startsWith(prefixoDoCliente)) return;
    const destino = String(node.source);
    const doc = docs.find((d) => d.id === docId);
    if (!doc || dossieDoDocumento(doc, dossies) === destino) return;
    void layer.editarDocumento(doc.id, { dossie: destino });
  };

  const abrir = (node: TreeNode) => {
    if (node.id === SEM_DOSSIE) return abrirDoCliente(null);
    if (node.id.startsWith(prefixoDoCliente)) return abrirDoCliente(String(node.source));
    abrirDoAcervo(String(node.source));
  };

  /* A trilha começa na contagem da seção, como a de Squads (21/10), e não no nome do
     cliente, que a aba do header já diz. Carregando, "Dossiês": 0 diria que não há nenhum. */
  const totalDaSecao =
    layer.loading || acervo.data === null ? null : dossies.length + (comSemDossie ? 1 : 0) + porDossie.size;
  const passos: Passo[] = [
    {
      rotulo: totalDaSecao === null ? "Dossiês" : plural(totalDaSecao, "dossiê", "dossiês"),
      onClick: () => setEscolhido(null),
    },
  ];
  if (aceso?.tipo === "cliente") {
    passos.push({ rotulo: nomeDoAceso, onClick: () => abrirDoCliente(aceso.dossie) });
    if (docAberto) passos.push({ rotulo: docAberto.nome });
  } else if (aceso?.tipo === "acervo") {
    passos.push({ rotulo: aceso.dossie, onClick: () => setRefAcesa(null) });
    if (documentoAceso) passos.push({ rotulo: nomeDoDocumento(documentoAceso.arquivo) });
  }

  const aberto: ReactNode =
    aceso === null ? null : aceso.tipo === "cliente" ? (
      <ColunaDoAberto label={nomeDoAceso}>
        <ClientLayerTree view={view} semDiretrizes dossie={aceso.dossie} />
      </ColunaDoAberto>
    ) : (
      <ColunaDoAberto label={aceso.dossie}>
        <ArtifactTree
          nodes={doDossie.map((d) => ({
            id: d.ref,
            name: nomeDoDocumento(d.arquivo),
            kind: "file",
            icon: leafIcon,
            meta: d.complemento ? "1" : undefined,
            source: d,
          }))}
          mode="navigate"
          size="xs"
          selectedId={documentoAceso?.ref}
          onActivate={(node: TreeNode) => setRefAcesa(node.id)}
        />
      </ColunaDoAberto>
    );

  /* A grade, recortada pela lupa: fica o dossiê cujo nome ou cujos documentos casam. */
  const termo = semAcento(busca.trim());
  const casa = (card: KnowledgeFolderCard) =>
    !termo || semAcento(`${card.label} ${card.docs.map((d) => d.name).join(" ")}`).includes(termo);
  /* Uma grade só: os do cliente, depois os do acervo. O id leva o prefixo da coluna, para
     o card saber o que abrir. */
  const cards: KnowledgeFolderCard[] = [
    ...dossies.map((d) => ({
      id: `${prefixoDoCliente}${d.id}`,
      label: d.nome,
      docs: docsDe(d.id).map((x) => ({ name: x.nome })),
    })),
    ...(comSemDossie ? [{ id: SEM_DOSSIE, label: rotuloSemDossie, docs: semDossie.map((x) => ({ name: x.nome })) }] : []),
    ...[...porDossie.entries()].map(([dossie, itens]) => ({
      id: `${prefixoDoAcervo}${dossie}`,
      label: dossie,
      docs: itens.map((d) => ({ name: nomeDoDocumento(d.arquivo) })),
    })),
  ].filter(casa);
  const abrirCard = (id: string) => {
    if (id === SEM_DOSSIE) return abrirDoCliente(null);
    if (id.startsWith(prefixoDoCliente)) return abrirDoCliente(id.slice(prefixoDoCliente.length));
    abrirDoAcervo(id.slice(prefixoDoAcervo.length));
  };
  const avisoDaGrade = (frase: string, erro = false) => (
    <p
      role={erro ? "alert" : undefined}
      className={cn("py-4 text-small", erro ? "text-destructive" : "text-muted-foreground")}
    >
      {frase}
    </p>
  );
  /* Carregando, nada de grade: ela só entra com as duas listas, para o card do acervo não
     aparecer depois e empurrar os outros. A falha de uma das duas diz qual falhou, e a
     grade mostra o que veio. */
  const grade = (
    <section aria-label={`Dossiês de ${nome}`} className="flex flex-col gap-2">
      {layer.error &&
        avisoDaGrade(`Não foi possível carregar os dossiês de ${nome}. Recarregue a página.`, true)}
      {acervo.error && avisoDaGrade("Não foi possível carregar os dossiês dos squads. Recarregue a página.", true)}
      {(layer.loading && !layer.error) || (acervo.data === null && !acervo.error) ? (
        avisoDaGrade("Carregando…")
      ) : termo && cards.length === 0 ? (
        avisoDaGrade("Nenhum dossiê com esse termo.")
      ) : (
        <KnowledgeFolderCards
          className="p-0"
          folders={cards}
          onOpen={abrirCard}
          onCreate={termo || layer.error || !comPastas ? undefined : () => setNomeando({})}
        />
      )}
    </section>
  );

  const vazio = (frase: string) => <p className="py-8 text-center text-small text-muted-foreground">{frase}</p>;
  const squads = resumo.data?.squads ?? [];
  const conteudo =
    aceso === null ? (
      grade
    ) : aceso.tipo === "acervo" ? (
      documentoAceso ? (
        <ComplementoDoAcervo
          tenantId={tenantId}
          nomeDoCliente={nome}
          documento={documentoAceso}
          onGravou={acervo.recarregar}
        />
      ) : (
        acervo.data === null && vazio("Carregando…")
      )
    ) : docAberto ? (
      <ClientLayerContent
        view={{
          ...view,
          alcance: fraseDeAlcance("documentos", { cliente: nome, squads }),
          leitores: (resumo.data?.agentes ?? []).map((a) => a.nome),
        }}
        moldura
      />
    ) : (
      !layer.loading &&
      docsDoAceso.length === 0 &&
      vazio(
        comPastas
          ? "Nenhum documento neste dossiê. Adicione um pela coluna."
          : `Nenhum documento de ${nome} ainda. Adicione um pela coluna.`,
      )
    );

  return (
    <Moldura
      header={header ?? <LibrarySectionHeader />}
      arvoreLabel={`Dossiês de ${nome}`}
      /* A coluna entra como nas outras abas (fechada até a pessoa mexer no chevron): a
         grade de cards é a navegação de entrada, e a coluna aberta repetia os mesmos
         itens ao lado dela. */
      arvore={
        <div className="flex flex-col gap-1">
          {comPastas && <ShelfActionRow rotulo="Criar dossiê" onClick={() => setNomeando({})} />}
          {/* A falha diz qual lista falhou (o vazio falso mandaria criar documento
              repetido); a coluna mostra o que veio, numa lista só, como a grade. */}
          {layer.error && (
            <p className="px-2 py-1 text-caption text-destructive">
              Não foi possível carregar os dossiês. Recarregue a página.
            </p>
          )}
          {acervo.error && (
            <p className="px-2 py-1 text-caption text-destructive">
              Não foi possível carregar os dossiês dos squads. Recarregue a página.
            </p>
          )}
          {doCliente.length + doAcervo.length > 0 && (
            <ArtifactTree
              nodes={[...(layer.error ? [] : doCliente), ...doAcervo]}
              mode="navigate"
              size="xs"
              selectedId={selecionadoNaColuna}
              onActivate={abrir}
              renderContextMenu={menuDoNo}
              onNodeDrop={comPastas ? soltarDocumento : undefined}
            />
          )}
        </div>
      }
      trilha={<Trilha passos={passos} />}
      aberto={aberto}
    >
      <ScrollArea className="min-h-0 flex-1">
        <div className={cn("w-full px-6 pb-6 pt-4", SOB_A_TRILHA)}>{conteudo}</div>
      </ScrollArea>
      <NomeDoDossieDialog
        open={nomeando !== null}
        atual={nomeando?.dossie?.nome}
        existentes={dossies.filter((d) => d.id !== nomeando?.dossie?.id).map((d) => d.nome)}
        nomeDoCliente={nome}
        onOpenChange={(open) => !open && setNomeando(null)}
        onConfirmar={async (novo) => {
          const alvo = nomeando?.dossie;
          if (alvo) return layer.renomearDossie(alvo.id, novo);
          const criado = await layer.criarDossie(novo);
          if (criado && typeof criado === "object") abrirDoCliente(criado.id);
          return criado !== null;
        }}
      />
      <ExcluirDossieDialog
        dossie={excluindo?.nome ?? null}
        documentos={excluindo ? docsDe(excluindo.id).length : 0}
        onOpenChange={(open) => !open && setExcluindo(null)}
        onExcluir={async () => (excluindo ? layer.apagarDossie(excluindo.id) : false)}
      />
    </Moldura>
  );
}
