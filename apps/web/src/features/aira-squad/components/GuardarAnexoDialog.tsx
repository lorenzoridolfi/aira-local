/**
 * Guardar nos documentos de {cliente} (spec 2026-10-20-anexos §5.2): o anexo da sessão vira
 * documento do cliente pela rota de documentos que já existe (`POST …/layer/docs`, origem
 * `arquivo`), com o texto lido no navegador. Funciona contra o motor de hoje, que ainda não
 * recebe o anexo na sessão.
 *
 * Levar o anexo à base é um gesto, não um efeito da sessão: a base é lida por todo squad do
 * cliente, e encher-se de cópia é o mesmo erro humano dos dossiês editados por cliente. Por
 * isso o "Para que serve" é obrigatório aqui: sem busca, é por ele que o agente decide abrir.
 *
 * O corpo só monta com o diálogo aberto, e é ele que chama a camada: a sala não busca a pasta
 * do cliente só por ter anexo.
 *
 * Com dossiês do cliente (spec 2026-10-20 §10.1) o anexo vai para um deles, escolhido aqui;
 * sem a escolha ele cairia em Sem dossiê, a linha de defesa da aba.
 */

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@aira/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import { NativeSelect } from "@aira/ui/components/native-select";
import {
  attachmentLabel,
  type AttachmentRef,
} from "@/features/workspaces/components/attachments/types";
import { useClientLayer, useClientLayerResumo } from "../lib/use-client-layer";
import { fraseDeAlcance } from "../studio/client/alcance";
import { AJUDA_DO_PARA_QUE_SERVE } from "./ClientLayerEditor";

interface Props {
  /** O anexo a guardar; `null` fecha o diálogo. */
  anexo: AttachmentRef | null;
  tenantId: string;
  nomeDoCliente: string;
  onOpenChange: (open: boolean) => void;
  /** O anexo virou documento: a linha dele passa a dizer "Nos documentos". */
  onGuardado: (id: string) => void;
}

export function GuardarAnexoDialog({ anexo, ...props }: Props) {
  return (
    <Dialog open={anexo !== null} onOpenChange={props.onOpenChange}>
      {anexo && <Corpo anexo={anexo} {...props} />}
    </Dialog>
  );
}

function Corpo({
  anexo,
  tenantId,
  nomeDoCliente,
  onOpenChange,
  onGuardado,
}: Omit<Props, "anexo"> & { anexo: AttachmentRef }) {
  const layer = useClientLayer(tenantId);
  const resumo = useClientLayerResumo(tenantId);
  const [nome, setNome] = useState(() => attachmentLabel(anexo).replace(/\.(md|txt)$/i, ""));
  const [descricao, setDescricao] = useState("");
  const [guardando, setGuardando] = useState(false);
  const dossies = useMemo(
    () => [...(layer.data?.dossies ?? [])].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    [layer.data?.dossies],
  );
  /* Vazio é "o primeiro da lista": a camada chega depois de o diálogo abrir. */
  const [escolhido, setEscolhido] = useState("");
  const dossie = dossies.find((d) => d.id === escolhido) ?? dossies[0] ?? null;
  const alcance = resumo.data
    ? fraseDeAlcance("documento", { cliente: nomeDoCliente, squads: resumo.data.squads })
    : null;

  /* Com a camada ainda em voo, `dossies` está vazio e o documento iria para Sem dossiê
     mesmo com dossiês no cliente: o botão espera a lista. */
  const guardar = async () => {
    if (anexo.kind !== "file" || !anexo.file || layer.loading) return;
    setGuardando(true);
    let corpoMd: string;
    try {
      corpoMd = await anexo.file.text();
    } catch {
      setGuardando(false);
      toast.error("Não foi possível ler o arquivo. Anexe de novo e tente outra vez.");
      return;
    }
    const doc = await layer.criarDocumento({
      nome: nome.trim(),
      descricao: descricao.trim(),
      corpoMd,
      origem: "arquivo",
      arquivo: anexo.name,
      ...(dossie ? { dossie: dossie.id } : {}),
    });
    setGuardando(false);
    // A falha já virou toast no `useClientLayer`; o diálogo fica para tentar de novo.
    if (!doc) return;
    toast.success("Documento guardado", {
      description: dossie
        ? `Está no dossiê ${dossie.nome}, em Dossiês de ${nomeDoCliente}.`
        : `Está nos documentos de ${nomeDoCliente}, em Dossiês.`,
    });
    onGuardado(anexo.id);
    onOpenChange(false);
  };

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Guardar nos documentos de {nomeDoCliente}</DialogTitle>
        {alcance ? (
          <DialogDescription>{alcance}</DialogDescription>
        ) : (
          <DialogDescription className="sr-only">
            O anexo vira um documento de {nomeDoCliente}.
          </DialogDescription>
        )}
      </DialogHeader>
      <div className="flex flex-col gap-3">
        {dossie && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="guardar-anexo-dossie">Dossiê</Label>
            <NativeSelect
              id="guardar-anexo-dossie"
              value={dossie.id}
              onChange={(e) => setEscolhido(e.target.value)}
            >
              {dossies.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nome}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="guardar-anexo-nome">Nome</Label>
          <Input id="guardar-anexo-nome" value={nome} onChange={(e) => setNome(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="guardar-anexo-descricao">Para que serve</Label>
          <Input
            id="guardar-anexo-descricao"
            value={descricao}
            placeholder="Ex.: números de mercado do setor"
            aria-describedby="guardar-anexo-descricao-ajuda"
            onChange={(e) => setDescricao(e.target.value)}
          />
          <p id="guardar-anexo-descricao-ajuda" className="text-caption text-muted-foreground">
            {AJUDA_DO_PARA_QUE_SERVE}
          </p>
        </div>
        <p className="text-caption text-muted-foreground">
          Se o arquivo tiver dado pessoal, anonimize antes de guardar: os agentes leem o texto
          como está.
        </p>
      </div>
      <DialogFooter className="gap-2">
        <Button variant="outline" onClick={() => onOpenChange(false)}>
          Cancelar
        </Button>
        <Button
          disabled={!nome.trim() || !descricao.trim() || guardando || layer.loading}
          onClick={() => void guardar()}
        >
          {guardando ? "Guardando…" : "Guardar documento"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
