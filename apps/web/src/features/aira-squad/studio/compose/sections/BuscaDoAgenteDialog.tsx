import { useState } from "react";
import { Plus } from "lucide-react";

import { Button } from "@aira/ui/components/button";
import { Checkbox } from "@aira/ui/components/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@aira/ui/components/dialog";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import { Textarea } from "@aira/ui/components/textarea";

import { BUSCA_LIVRE, BUSCA_SEM_FONTE, buscaDe, buscaDoAgente, comBuscaDoAgente, mesmaBusca, temFonte } from "./busca-na-web";
import { dominioValido, ERRO_DE_SITE, normalizarDominio } from "./BuscaNaWebDoSquad";
import type { SeatRow } from "./phase-seats";
import type { SeatTaskAlvo } from "./SeatTaskDialog";
import type { BuscaDoAgente, PhaseSpec } from "../../lib/studio-types";

/**
 * O que UMA pessoa busca na web nesta fase, num popup (21/10, spec §10.4.3): o irmão
 * do `SeatTaskDialog`, aberto pelo globo da linha de "Quem participa". Duas coisas:
 * **Fontes**, em checkboxes, e a **pergunta** (vazia = busca livre dentro da tarefa).
 *
 * As fontes são **Qualquer fonte pública**, marcada por padrão, e os sites de pesquisa
 * do squad (bloco 2), um por checkbox (desde 21/10): a lista definida no squad, para
 * marcar o que entra, com "Qualquer fonte pública" como uma das opções e marcada por
 * padrão. Não há interruptor: desmarcar todas as fontes é
 * o que tira a pessoa da busca, e a frase sob a lista diz isso antes do Salvar. Os
 * sites se CADASTRAM no squad e se ESCOLHEM aqui; desde 23/10 a pessoa também pode
 * acrescentar, ali mesmo, um site que a lista do squad não tem, e ele vale só para ela
 * nesta fase.
 *
 * Mesmas decisões do `SeatTaskDialog`: grava no Salvar, instrução no placeholder,
 * `pr-8` no título, rascunho que morre com o popup. O formulário é o
 * `BuscaDoAgenteForm`, que a aba do cliente também monta para a versão do cliente.
 *
 * `specOriginal` é a fase no squad do acervo, quando o Workflows edita para um cliente
 * (a cópia do cliente): com ela, o popup ganha o **Voltar ao original**.
 */
export function BuscaDoAgenteDialog({
  alvo,
  spec,
  specOriginal,
  linhas,
  sites,
  onChangeSpec,
  onClose,
}: {
  alvo: SeatTaskAlvo | null;
  spec: PhaseSpec;
  /** A mesma fase no squad do acervo; ausente fora do contexto do cliente, ou quando
      a fase só existe na cópia. */
  specOriginal?: PhaseSpec | null;
  linhas: SeatRow[];
  /** Os sites de pesquisa do squad (`sourcePolicy.domains`). */
  sites: readonly string[];
  onChangeSpec: (updater: (atual: PhaseSpec) => PhaseSpec) => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={alvo !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-lg" aria-describedby={undefined}>
        {alvo && (
          /* Quem ainda não busca abre com a busca livre (qualquer fonte pública): o
             globo é o gesto de ligar, e o padrão é qualquer fonte pública. */
          <BuscaDoAgenteForm
            key={alvo.addr}
            campo={`web-query-${alvo.addr}`}
            nome={alvo.nome}
            inicial={buscaDe(spec, alvo.addr) ? buscaDoAgente(spec, alvo.addr) : BUSCA_LIVRE}
            original={
              specOriginal ? (buscaDe(specOriginal, alvo.addr) ? buscaDoAgente(specOriginal, alvo.addr) : null) : undefined
            }
            sites={sites}
            onSalvar={(busca) => {
              onChangeSpec((s) => comBuscaDoAgente(s, linhas, alvo.addr, busca));
              onClose();
            }}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * O formulário do popup da busca: Fontes em checkboxes, a pergunta e Cancelar ·
 * Salvar. `onSalvar` recebe `null` quando nenhuma fonte ficou marcada (a pessoa sai
 * da busca). O mesmo no Workflows e na aba do cliente (`subtitulo` com "Fase N ·
 * nome · cliente"). Com `original` (`null` = no original ela não busca), o rodapé
 * ganha o **Voltar ao original**, que repõe os campos e só grava no Salvar.
 */
export function BuscaDoAgenteForm({
  campo,
  nome,
  subtitulo,
  inicial,
  original,
  sites,
  onSalvar,
  onClose,
}: {
  /** O id do campo da pergunta. */
  campo: string;
  nome: string;
  subtitulo?: string;
  inicial: BuscaDoAgente;
  original?: BuscaDoAgente | null;
  sites: readonly string[];
  onSalvar: (busca: BuscaDoAgente | null) => void | Promise<void>;
  onClose: () => void;
}) {
  const [busca, setBusca] = useState(inicial);
  const [salvando, setSalvando] = useState(false);
  const daOrigem = original === undefined ? undefined : (original ?? BUSCA_SEM_FONTE);

  const salvar = async () => {
    setSalvando(true);
    try {
      await onSalvar(temFonte(busca) ? busca : null);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <>
      <DialogHeader className="pr-8">
        <DialogTitle>O que {nome} busca nesta fase</DialogTitle>
        {subtitulo && <p className="text-caption text-muted-foreground">{subtitulo}</p>}
      </DialogHeader>
      <CamposDaBusca campo={campo} nome={nome} valor={busca} sites={sites} onChange={setBusca} />
      <DialogFooter>
        {daOrigem && (
          <VoltarAoOriginal
            disabled={mesmaBusca(busca, daOrigem)}
            onClick={() => setBusca(daOrigem)}
          />
        )}
        <Button variant="outline" size="sm" onClick={onClose}>
          Cancelar
        </Button>
        <Button size="sm" disabled={salvando} onClick={() => void salvar()}>
          {salvando ? "Salvando…" : "Salvar"}
        </Button>
      </DialogFooter>
    </>
  );
}

/**
 * O botão do rodapé que repõe o que o squad do acervo define (no Workflows de um
 * cliente) ou o que o squad define (na grade do cliente). À esquerda do Cancelar,
 * `ghost`: não grava, só traz o texto de volta para o Salvar decidir. Apagado quando
 * o campo já é o original.
 */
export function VoltarAoOriginal({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return (
    <Button variant="ghost" size="sm" className="sm:mr-auto" disabled={disabled} onClick={onClick}>
      Voltar ao original
    </Button>
  );
}

/**
 * Os campos da busca, sem título nem rodapé: **Fontes** (qualquer fonte pública, os
 * sites do squad e os que a pessoa acrescentou, com o campo para acrescentar outro) e
 * a **Pergunta de busca**. É a peça do popup da busca e da seção de busca do popup da
 * célula do cliente, que edita tarefa e busca juntas.
 *
 * O `legend` leva a própria margem: dentro do `fieldset` ele não é item da grade, e o
 * `gap` não o afastava da primeira checkbox (23/10).
 */
export function CamposDaBusca({
  campo,
  nome,
  valor,
  sites,
  onChange,
}: {
  campo: string;
  nome: string;
  valor: BuscaDoAgente;
  /** Os sites de pesquisa do squad. */
  sites: readonly string[];
  onChange: (busca: BuscaDoAgente) => void;
}) {
  /* Os sites que a pessoa acrescentou continuam na lista depois de desmarcados,
     enquanto o popup estiver aberto: sumir no clique seria perder o que se digitou. */
  const [acrescentados, setAcrescentados] = useState<string[]>(() => valor.sites.filter((s) => !sites.includes(s)));
  const [novo, setNovo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const opcoes = [...new Set([...sites, ...acrescentados, ...valor.sites])];
  const semFonte = !temFonte(valor);

  const marcar = (site: string, marcado: boolean) =>
    onChange({
      ...valor,
      sites: marcado ? [...valor.sites.filter((s) => s !== site), site] : valor.sites.filter((s) => s !== site),
    });

  const acrescentar = () => {
    const site = normalizarDominio(novo);
    if (!site) return;
    if (!dominioValido(site)) {
      setErro(ERRO_DE_SITE);
      return;
    }
    if (!opcoes.includes(site)) setAcrescentados((a) => [...a, site]);
    marcar(site, true);
    setNovo("");
    setErro(null);
  };

  return (
    <div className="grid gap-5">
      <fieldset className="grid gap-2">
        <Label asChild>
          <legend className="mb-2">Fontes</legend>
        </Label>
        <ul className="grid gap-2">
          <li>
            <label className="flex cursor-pointer items-center gap-2 text-small">
              <Checkbox
                size="sm"
                checked={valor.qualquerFonte}
                onCheckedChange={(v) => onChange({ ...valor, qualquerFonte: v === true })}
              />
              Qualquer fonte pública
            </label>
          </li>
          {opcoes.map((site) => (
            <li key={site}>
              <label className="flex cursor-pointer items-center gap-2 text-small">
                <Checkbox size="sm" checked={valor.sites.includes(site)} onCheckedChange={(v) => marcar(site, v === true)} />
                {site}
              </label>
            </li>
          ))}
        </ul>
        <div className="mt-1 flex gap-2">
          <Input
            aria-label={`Outro site para ${nome}`}
            aria-invalid={erro ? true : undefined}
            placeholder="Outro site, ex.: bcb.gov.br"
            value={novo}
            onChange={(e) => {
              setNovo(e.target.value);
              if (erro) setErro(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                acrescentar();
              }
            }}
            className="h-8 text-small"
          />
          <Button variant="outline" size="sm" aria-label="Adicionar site" disabled={!novo.trim()} onClick={acrescentar}>
            <Plus className="size-3.5" />
            Adicionar
          </Button>
        </div>
        {erro && (
          <p role="alert" className="text-caption text-destructive">
            {erro}
          </p>
        )}
        {semFonte && (
          <p className="text-caption text-muted-foreground">Sem nenhuma fonte marcada, {nome} não busca na web nesta fase.</p>
        )}
      </fieldset>
      <div className="grid gap-2">
        <Label htmlFor={campo}>Pergunta de busca</Label>
        <Textarea
          id={campo}
          aria-label={`Pergunta de busca de ${nome}`}
          placeholder="Ex.: os três últimos movimentos de preço dos concorrentes em seguro auto. Vazio, a busca é livre dentro da tarefa."
          value={valor.pergunta}
          disabled={semFonte}
          onChange={(e) => onChange({ ...valor, pergunta: e.target.value })}
          className="min-h-24 text-small"
        />
      </div>
    </div>
  );
}
