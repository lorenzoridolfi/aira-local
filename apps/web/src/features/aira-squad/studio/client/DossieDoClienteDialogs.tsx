/**
 * Os diálogos das pastas da aba do cliente (spec 2026-10-20 §10.1): o nome, para criar e
 * para renomear, a confirmação de excluir, que diz quantos itens saem junto, e o mover de
 * um item para outra pasta. Servem ao dossiê do cliente e, desde 21/10, à pasta dos anexos
 * (`tipo`): a mecânica é a mesma, e só o texto muda. A escrita é de quem monta; aqui só se
 * pede e se confirma, e o diálogo fica aberto enquanto grava e quando a gravação falha.
 */

import { useEffect, useRef, useState } from "react";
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

/** De que pasta se fala: o dossiê do cliente (documentos) ou a pasta dos anexos (arquivos). */
export type TipoDePasta = "dossie" | "pasta";

const TEXTOS: Record<
  TipoDePasta,
  {
    criar: string;
    renomear: string;
    descricaoDeCriar: (cliente: string) => string;
    descricaoDeRenomear: string;
    exemplo: string;
    repetido: string;
    campo: string;
    excluirTitulo: string;
    excluirBotao: string;
    consequencia: (nome: string, itens: number) => string;
    moverDescricao: string;
    moverSemDestino: string;
    moverRotulo: string;
    moverBotao: string;
  }
> = {
  dossie: {
    criar: "Criar dossiê",
    renomear: "Renomear dossiê",
    descricaoDeCriar: (c) => `Agrupa documentos de ${c}. Todo agente dos squads de ${c} pode consultá-los.`,
    descricaoDeRenomear: "Os agentes passam a ver o nome novo nas próximas sessões.",
    exemplo: "Ex.: Operação de emissão",
    repetido: "Já existe um dossiê com esse nome. Escolha outro.",
    campo: "dossie-do-cliente-nome",
    excluirTitulo: "Excluir este dossiê?",
    excluirBotao: "Excluir dossiê",
    consequencia: (nome, n) =>
      n === 0
        ? `“${nome}” sai da lista. Ele não tem documentos.`
        : n === 1
          ? `“${nome}” e o documento dele saem, e os agentes deixam de lê-lo nas próximas sessões.`
          : `“${nome}” e os ${n} documentos dele saem, e os agentes deixam de lê-los nas próximas sessões.`,
    moverDescricao: "O documento muda de dossiê. Os agentes seguem lendo o mesmo texto.",
    moverSemDestino: "Não há outro dossiê. Crie um antes de mover.",
    moverRotulo: "Dossiê",
    moverBotao: "Mover documento",
  },
  pasta: {
    criar: "Criar pasta",
    renomear: "Renomear pasta",
    descricaoDeCriar: (c) => `Organiza os anexos de ${c} por assunto.`,
    descricaoDeRenomear: "Só o nome muda: os arquivos ficam na pasta.",
    exemplo: "Ex.: Relatórios mensais",
    repetido: "Já existe uma pasta com esse nome. Escolha outro.",
    campo: "pasta-dos-anexos-nome",
    excluirTitulo: "Excluir esta pasta?",
    excluirBotao: "Excluir pasta",
    consequencia: (nome, n) =>
      n === 0
        ? `“${nome}” sai da lista. Ela não tem arquivos.`
        : n === 1
          ? `“${nome}” e o arquivo dela saem, e não podem ser recuperados.`
          : `“${nome}” e os ${n} arquivos dela saem, e não podem ser recuperados.`,
    moverDescricao: "O arquivo muda de pasta. O texto extraído fica como está.",
    moverSemDestino: "Não há outra pasta. Crie uma antes de mover.",
    moverRotulo: "Pasta",
    moverBotao: "Mover arquivo",
  },
};

/** Nome igual sem olhar maiúscula nem acento: "Operação" e "operacao" são o mesmo dossiê,
    e o catálogo do motor os escreveria na mesma pasta. */
export const mesmoNome = (a: string, b: string) =>
  a.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase() ===
  b.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/** Criar (sem `atual`) ou renomear (com o nome de hoje). `onConfirmar` diz se gravou: falhou,
    o diálogo fica aberto para tentar de novo. `existentes` são os nomes dos outros dossiês
    do cliente, para recusar o repetido antes de ir à API. */
export function NomeDoDossieDialog({
  open,
  atual,
  existentes = [],
  nomeDoCliente,
  tipo = "dossie",
  onOpenChange,
  onConfirmar,
}: {
  open: boolean;
  tipo?: TipoDePasta;
  atual?: string;
  existentes?: readonly string[];
  nomeDoCliente: string;
  onOpenChange: (open: boolean) => void;
  onConfirmar: (nome: string) => Promise<boolean>;
}) {
  /* O modo (criar ou renomear) se decide ao abrir e fica até fechar: o pai zera o alvo no
     fechar, e sem isto o título trocava durante a animação de saída. */
  const modo = useRef(atual);
  if (open) modo.current = atual;
  const renomear = modo.current !== undefined;
  const [nome, setNome] = useState(atual ?? "");
  const [gravando, setGravando] = useState(false);
  useEffect(() => {
    if (open) setNome(atual ?? "");
  }, [open, atual]);
  const limpo = nome.trim();
  const repetido =
    limpo !== "" &&
    !(atual !== undefined && mesmoNome(limpo, atual)) &&
    existentes.some((outro) => mesmoNome(outro, limpo));
  const pode = limpo !== "" && limpo !== atual && !repetido && !gravando;
  const confirmar = async () => {
    setGravando(true);
    const ok = await onConfirmar(limpo);
    setGravando(false);
    if (ok) onOpenChange(false);
  };
  const t = TEXTOS[tipo];
  const acao = renomear ? "Salvar" : t.criar;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{renomear ? t.renomear : t.criar}</DialogTitle>
          <DialogDescription>
            {renomear ? t.descricaoDeRenomear : t.descricaoDeCriar(nomeDoCliente)}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={t.campo}>Nome</Label>
          <Input
            id={t.campo}
            value={nome}
            autoFocus
            placeholder={t.exemplo}
            aria-invalid={repetido || undefined}
            aria-describedby={repetido ? `${t.campo}-erro` : undefined}
            onChange={(e) => setNome(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && pode && void confirmar()}
          />
          {repetido && (
            <p id={`${t.campo}-erro`} role="alert" className="text-caption text-destructive">
              {t.repetido}
            </p>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button disabled={!pode} onClick={() => void confirmar()}>
            {gravando ? (renomear ? "Salvando…" : "Criando…") : acao}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ExcluirDossieDialog({
  dossie,
  documentos,
  tipo = "dossie",
  onOpenChange,
  onExcluir,
}: {
  /** O nome da pasta a excluir; `null` fecha. */
  dossie: string | null;
  /** Quantos itens saem junto (documentos do dossiê, arquivos da pasta). */
  documentos: number;
  tipo?: TipoDePasta;
  onOpenChange: (open: boolean) => void;
  /** Diz se excluiu: falhou, o diálogo fica aberto. */
  onExcluir: () => Promise<boolean>;
}) {
  const ultimo = useRef(dossie);
  if (dossie !== null) ultimo.current = dossie;
  const nome = dossie ?? ultimo.current;
  const [excluindo, setExcluindo] = useState(false);
  const t = TEXTOS[tipo];
  const consequencia = t.consequencia(nome ?? "", documentos);
  const excluir = async () => {
    setExcluindo(true);
    const ok = await onExcluir();
    setExcluindo(false);
    if (ok) onOpenChange(false);
  };
  return (
    <Dialog open={dossie !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>{t.excluirTitulo}</DialogTitle>
          <DialogDescription>{consequencia}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button variant="destructive" disabled={excluindo} onClick={() => void excluir()}>
            {excluindo ? "Excluindo…" : t.excluirBotao}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** O item e as pastas só pelo que o diálogo precisa: o nome e o id. */
type Pastinha = { id: string; nome: string };

/** Mover um item (documento de dossiê, arquivo dos anexos) para outra pasta do cliente.
    `pastaDe` diz onde o item está hoje, para não oferecer a própria pasta. */
export function MoverParaPastaDialog<T extends Pastinha>({
  item,
  pastas,
  pastaDe,
  tipo = "dossie",
  onOpenChange,
  onMover,
}: {
  /** O item a mover; `null` fecha. */
  item: T | null;
  pastas: readonly Pastinha[];
  pastaDe: (item: T) => string | null;
  tipo?: TipoDePasta;
  onOpenChange: (open: boolean) => void;
  /** Diz se moveu: falhou, o diálogo fica aberto. */
  onMover: (id: string, destino: string) => Promise<boolean>;
}) {
  /* O alvo fica até o diálogo fechar: o pai zera o item no fechar, e sem isto o título
     sumia durante a animação de saída. */
  const ultimo = useRef(item);
  if (item !== null) ultimo.current = item;
  const alvo = item ?? ultimo.current;
  const atual = alvo ? pastaDe(alvo) : null;
  const destinos = [...pastas].filter((p) => p.id !== atual).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const [destino, setDestino] = useState("");
  const [movendo, setMovendo] = useState(false);
  useEffect(() => {
    if (item) setDestino("");
  }, [item]);
  const escolhido = destinos.find((p) => p.id === destino) ?? destinos[0] ?? null;
  const t = TEXTOS[tipo];
  const campo = `mover-para-${tipo}`;
  const mover = async () => {
    if (!alvo || !escolhido) return;
    setMovendo(true);
    const ok = await onMover(alvo.id, escolhido.id);
    setMovendo(false);
    if (ok) onOpenChange(false);
  };
  return (
    <Dialog open={item !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Mover “{alvo?.nome}”</DialogTitle>
          <DialogDescription>{t.moverDescricao}</DialogDescription>
        </DialogHeader>
        {destinos.length === 0 ? (
          <p className="text-caption text-muted-foreground">{t.moverSemDestino}</p>
        ) : (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={campo}>{t.moverRotulo}</Label>
            <NativeSelect id={campo} value={escolhido?.id ?? ""} onChange={(e) => setDestino(e.target.value)}>
              {destinos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button disabled={!escolhido || movendo} onClick={() => void mover()}>
            {movendo ? "Movendo…" : t.moverBotao}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
