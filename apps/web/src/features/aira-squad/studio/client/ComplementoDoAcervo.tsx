/**
 * Um documento do acervo aberto na seção Dossiês da aba do cliente (spec 2026-10-20
 * §5.3): o texto do documento, editável como **cópia do cliente** desde 23/10 (Editar e
 * Salvar no bloco; a primeira gravação cria a cópia, e **Voltar ao original** a desfaz),
 * e o complemento que o cliente escreve para ele. A cópia é só tela, em memória
 * (`lib/documentos-do-cliente.ts`), como a do squad e a do agente: o motor segue lendo o
 * texto do acervo e o complemento, que é o que o "Como o agente vê" mostra. Até 23/10 o
 * texto era só leitura e o complemento era a única escrita do cliente.
 */

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@aira/ui/components/badge";
import { Button } from "@aira/ui/components/button";
import { useConfirm } from "@/hooks/use-confirm";
import { useCopiaDoDocumento } from "../lib/documentos-do-cliente";
import { CodeBlock } from "@aira/ui/components/code-block";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";
import { Label } from "@aira/ui/components/label";
import { AgentesQueLeem, CampoComTeto, CardDaCamada } from "../../components/ClientLayerEditor";
import {
  useDocumentoDoAcervo,
  type DetalheDoAcervo,
  type DocumentoDoAcervo,
} from "../../lib/use-client-layer";
import { fraseDeAlcance } from "./alcance";
import { BlocoComoOAgenteVe } from "./ComoOAgenteVe";
import { RECURSOS_DA_CAMADA } from "./recursos-da-camada";

/** O teto do motor (`client_layer.COMPLEMENTO_MAX_CHARS`): a API recusa acima dele. */
export const COMPLEMENTO_MAX_CHARS = 20000;

/** O nome do documento na tela é o da slice, como em Dossiês: o arquivo sem o `.md`. */
export const nomeDoDocumento = (arquivo: string) => arquivo.replace(/\.md$/, "");

export function ComplementoDoAcervo({
  tenantId,
  nomeDoCliente,
  documento,
  onGravou,
}: {
  tenantId: string;
  nomeDoCliente: string;
  documento: DocumentoDoAcervo;
  /** Depois de gravar ou excluir: a contagem da coluna acompanha. */
  onGravou: () => void;
}) {
  const detalhe = useDocumentoDoAcervo(tenantId, documento.ref, onGravou);
  if (detalhe.error) {
    return (
      <p className="py-8 text-center text-small text-destructive">
        Não foi possível carregar o documento. Recarregue a página.
      </p>
    );
  }
  if (!detalhe.data || detalhe.data.ref !== documento.ref) {
    return <p className="py-8 text-center text-small text-muted-foreground">Carregando documento…</p>;
  }
  /* A v4 ainda não guarda complemento nem cópia do documento (`recursos-da-camada.ts`):
     o documento se lê como os agentes o recebem, inteiro. */
  if (!RECURSOS_DA_CAMADA.personalizarAcervo) {
    return <DocumentoParaLer documento={documento} detalhe={detalhe.data} />;
  }
  return (
    <EditorDoComplemento
      /* O salvo muda a chave: o rascunho recomeça do que foi gravado. */
      key={`${documento.ref}:${detalhe.data.complemento?.atualizadoEm ?? ""}`}
      tenantId={tenantId}
      documento={documento}
      detalhe={detalhe.data}
      nomeDoCliente={nomeDoCliente}
      salvar={detalhe.salvarComplemento}
      apagar={detalhe.apagarComplemento}
    />
  );
}

function DocumentoParaLer({
  documento,
  detalhe,
}: {
  documento: DocumentoDoAcervo;
  detalhe: DetalheDoAcervo;
}) {
  return (
    <CardDaCamada
      titulo={nomeDoDocumento(documento.arquivo)}
      acoes={<AgentesQueLeem nomes={documento.leitores.map((l) => l.nome)} />}
      moldura
    >
      {detalhe.markdown === null ? (
        <p className="text-caption text-muted-foreground">Este documento saiu do acervo.</p>
      ) : (
        <CodeBlock
          title={documento.arquivo}
          collapsible
          copyable={false}
          value={detalhe.markdown}
          language="markdown"
          size="sm"
          maxHeight={320}
        />
      )}
    </CardDaCamada>
  );
}

function EditorDoComplemento({
  tenantId,
  documento,
  detalhe,
  nomeDoCliente,
  salvar,
  apagar,
}: {
  tenantId: string;
  documento: DocumentoDoAcervo;
  detalhe: DetalheDoAcervo;
  nomeDoCliente: string;
  salvar: (corpoMd: string) => Promise<boolean>;
  apagar: () => Promise<boolean>;
}) {
  const salvo = detalhe.complemento?.corpoMd ?? "";
  const [texto, setTexto] = useState(salvo);
  const [apagando, setApagando] = useState(false);
  const mudou = texto !== salvo;
  const longo = texto.length > COMPLEMENTO_MAX_CHARS;
  const confirm = useConfirm();
  const { copia, gravar, voltarAoOriginal } = useCopiaDoDocumento(tenantId, documento.ref);

  /* O Salvar do bloco: a primeira gravação cria a cópia, as seguintes a atualizam. O
     texto igual ao do acervo, sem cópia, não cria nada. */
  const gravarCopia = (novo: string) => {
    if (copia === null && novo === detalhe.markdown) return;
    gravar(novo);
    toast.success(copia === null ? `Documento personalizado para ${nomeDoCliente}` : "Documento salvo");
  };
  const desfazerCopia = async () => {
    const ok = await confirm({
      title: "Voltar ao original?",
      description: `${nomeDoCliente} passa a usar o documento do acervo, e a personalização sai. As mudanças feitas para ${nomeDoCliente} se perdem.`,
      confirmLabel: "Voltar ao original",
      tone: "destructive",
    });
    if (!ok) return;
    voltarAoOriginal();
    toast.success("Personalização desfeita", {
      description: `${nomeDoCliente} volta a usar o documento do acervo.`,
    });
  };
  return (
    <CardDaCamada
      titulo={nomeDoDocumento(documento.arquivo)}
      descricao={fraseDeAlcance("complemento", {
        cliente: nomeDoCliente,
        squads: [],
        leitores: documento.leitores.map((l) => l.nome),
      })}
      acoes={<AgentesQueLeem nomes={documento.leitores.map((l) => l.nome)} />}
      mudou={mudou}
      podeSalvar={mudou && !longo}
      onReverter={() => setTexto(salvo)}
      onSalvar={() => void salvar(texto)}
      moldura
    >
      {detalhe.markdown === null ? (
        <p className="text-caption text-muted-foreground">
          Este documento saiu do acervo. O complemento não chega a ninguém.
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {copia !== null && (
            <div className="flex items-center gap-2">
              <Badge className="shrink-0">Personalizado para {nomeDoCliente}</Badge>
              <Button size="xs" variant="ghost" onClick={() => void desfazerCopia()}>
                Voltar ao original
              </Button>
            </div>
          )}
          {/* `key` pela cópia: o Voltar ao original repõe o texto do acervo no bloco. */}
          <CodeBlock
            key={copia === null ? "acervo" : "copia"}
            title={documento.arquivo}
            collapsible
            copyable={false}
            value={copia ?? detalhe.markdown}
            language="markdown"
            size="sm"
            maxHeight={320}
            onSave={gravarCopia}
          />
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="complemento-do-cliente">Complemento de {nomeDoCliente}</Label>
        <CampoComTeto
          id="complemento-do-cliente"
          value={texto}
          onChange={setTexto}
          placeholder={`Ex.: Em ${nomeDoCliente}, a conversão medida é 2,1%, não a do mercado.`}
          max={COMPLEMENTO_MAX_CHARS}
        />
      </div>
      <BlocoComoOAgenteVe
        rotulo={`O que chega logo depois deste documento nas sessões de ${nomeDoCliente}`}
        texto={detalhe.blocoDoAgente.trim()}
        vazio="Sem complemento: o agente recebe só o texto do acervo."
        mudou={mudou}
      />
      {detalhe.complemento && (
        <div>
          <Button variant="ghost" size="sm" onClick={() => setApagando(true)}>
            <Trash2 className="size-3.5" />
            Excluir complemento
          </Button>
        </div>
      )}
      <Dialog open={apagando} onOpenChange={setApagando}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Excluir este complemento?</DialogTitle>
            <DialogDescription>
              Os agentes passam a receber só o texto do acervo nas próximas sessões.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setApagando(false)}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setApagando(false);
                void apagar();
              }}
            >
              Excluir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </CardDaCamada>
  );
}
