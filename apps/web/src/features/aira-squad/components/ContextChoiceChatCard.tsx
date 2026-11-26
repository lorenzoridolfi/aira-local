/**
 * ContextChoiceChatCard — o card de escolha de um contexto novo com a sessão em curso
 * (pausar-sessao, Parte 2, CTX-04..07/14). Quando o chat entende que a mensagem é contexto
 * novo, o motor não decide sozinho até onde ele vale: o card mostra o resumo e três
 * opções — só dali em diante (padrão), refazer a fase atual, ou refazer de uma fase
 * anterior (a fase refeita ganha uma versão nova do documento, VER-08) (com a fase que o classificador achou afetada pré-selecionada). Nada entra no
 * run antes do `Aplicar`. Escolhido, vira registro compacto; expirado (a sessão mudou de
 * estado), fecha com o aviso.
 *
 * O card acompanha a sessão enquanto está aberto: a "fase atual" é a que roda agora, e não
 * a de quando o card abriu, e é ela que o `Aplicar` manda refazer. Com a sessão fora de
 * curso (concluída, encerrada), o card fecha sozinho em vez de esperar o clique dar erro.
 */

import { useId, useState } from "react";
import { CheckCircle2, Info, MessageSquarePlus, TriangleAlert } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { Card } from "@aira/ui/components/card";
import { Label } from "@aira/ui/components/label";
import { NativeSelect } from "@aira/ui/components/native-select";
import { RadioGroup, RadioGroupItem } from "@aira/ui/components/radio-group";
import { cn } from "@/lib/utils";
import type { SquadChatEscolhaContexto, SquadFaseRef, SquadOpcaoContexto } from "../lib/squad-engine";

/** O que o `Aplicar` manda à rota da escolha. */
export interface EscolhaDoCard {
  opcao: SquadOpcaoContexto;
  desde_fase?: number;
}

type OpcaoDoCard = "adiante" | "atual" | "anterior";

/** O texto do card expirado sem aviso específico (ex.: a sessão terminou com o card aberto). */
export const AVISO_EXPIRADO_PADRAO = "O contexto não entrou: a sessão mudou de estado.";

/** O aviso das opções de refazer (VER-08): nada se perde, a versão anterior fica guardada. */
export const AVISO_VERSAO_NOVA = "A fase gera uma versão nova do documento; a anterior fica em Arquivos.";

/** O aviso do 409 na escolha (CTX-14). */
export const AVISO_MOMENTO_MUDOU = "O contexto não entrou: a sessão mudou de estado enquanto você escolhia.";

/** O card ainda aberto quando a sessão saiu de curso (concluiu ou foi encerrada). */
export const AVISO_FORA_DE_CURSO = "O contexto não entrou: a sessão terminou antes da escolha.";

interface ContextChoiceChatCardProps {
  contexto: SquadChatEscolhaContexto;
  /** Escolha em voo: o card fica em "Aplicando…". */
  aplicando: boolean;
  /** Texto do card expirado; sem ele, `AVISO_EXPIRADO_PADRAO`. */
  aviso?: string;
  /** O nome de uma fase do plano (1-based), para dizer em qual fase o contexto entra. */
  nomeDaFase?: (n: number) => string | undefined;
  /** A fase que roda agora, do `progress` do stream. Quando a sessão já passou da fase em
      que o card abriu, é ela a "atual", e as do meio viram fases anteriores. */
  faseCorrente?: SquadFaseRef | null;
  /** A sessão segue em curso (rodando, pausada ou na fila). `false` fecha o card aberto. */
  emCurso?: boolean;
  onApply: (escolha: EscolhaDoCard) => void;
}

/** O card com a fase de agora: a atual avança com a sessão, e as fases que ela passou desde
    que o card abriu entram nas anteriores. Nunca volta para trás da fase do card. */
export function contextoNaFaseCorrente(
  contexto: SquadChatEscolhaContexto,
  faseCorrente: SquadFaseRef | null | undefined,
  nomeDaFase?: (n: number) => string | undefined,
): SquadChatEscolhaContexto {
  const doCard = contexto.fase_atual;
  if (!faseCorrente || faseCorrente.n <= doCard.n) return contexto;
  const conhecidas = new Set(contexto.fases_anteriores.map((f) => f.n));
  const passadas: SquadFaseRef[] = [];
  for (let n = doCard.n; n < faseCorrente.n; n++) {
    if (conhecidas.has(n)) continue;
    passadas.push(n === doCard.n ? doCard : { n, chave: "", nome: nomeDaFase?.(n) ?? `Fase ${n}` });
  }
  return {
    ...contexto,
    fase_atual: faseCorrente,
    fases_anteriores: [...contexto.fases_anteriores, ...passadas],
  };
}

/** "a fase 1 fica como está" / "as fases 1 e 2 ficam como estão" / "as fases 1 a N…",
    no mesmo jeito da confirmação do motor. */
function oQueFica(n: number): string {
  if (n <= 1) return "a fase 1 fica como está";
  if (n === 2) return "as fases 1 e 2 ficam como estão";
  return `as fases 1 a ${n} ficam como estão`;
}

/** O detalhe da opção "Só dali em diante". */
export function textoAdiante(contexto: SquadChatEscolhaContexto, nomeDaFase?: (n: number) => string | undefined): string {
  const { n } = contexto.fase_atual;
  if (n >= contexto.total_fases) return "Entra no entregável; as fases ficam como estão.";
  const nome = nomeDaFase?.(n + 1);
  return `Entra a partir da fase ${n + 1}${nome ? ` (${nome})` : ""}; ${oQueFica(n)}.`;
}

/** O registro compacto do que foi escolhido. */
export function textoDaEscolha(contexto: SquadChatEscolhaContexto): string {
  const escolha = contexto.escolha;
  if (!escolha || escolha.opcao === "adiante") return "Só dali em diante";
  const k = escolha.desde_fase ?? contexto.fase_atual.n;
  if (k === contexto.fase_atual.n) return `Refez a fase atual (fase ${k})`;
  const nome = contexto.fases_anteriores.find((f) => f.n === k)?.nome;
  return `Refez desde a fase ${k}${nome ? ` (${nome})` : ""}`;
}

export function ContextChoiceChatCard({
  contexto: doMotor,
  aplicando,
  aviso,
  nomeDaFase,
  faseCorrente = null,
  emCurso = true,
  onApply,
}: ContextChoiceChatCardProps) {
  const ids = useId();
  const [opcao, setOpcao] = useState<OpcaoDoCard>("adiante");
  const [anterior, setAnterior] = useState<number | null>(doMotor.sugerida?.n ?? null);
  const contexto =
    doMotor.estado === "pendente" ? contextoNaFaseCorrente(doMotor, faseCorrente, nomeDaFase) : doMotor;
  const atual = contexto.fase_atual;
  const temAnterior = contexto.fases_anteriores.length > 0;

  if (contexto.estado === "pendente" && !emCurso) {
    return <AvisoDoCard texto={AVISO_FORA_DE_CURSO} resumo={contexto.resumo} />;
  }

  if (contexto.estado === "escolhido") {
    return (
      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-primary" />
        <span className="min-w-0">
          Contexto novo · {textoDaEscolha(contexto)}
          {contexto.resumo ? ` · “${contexto.resumo}”` : ""}
        </span>
      </p>
    );
  }

  if (contexto.estado === "expirado") {
    return <AvisoDoCard texto={aviso ?? AVISO_EXPIRADO_PADRAO} resumo={contexto.resumo} />;
  }

  const descarta = opcao === "atual" || opcao === "anterior";
  const podeAplicar = !aplicando && (opcao !== "anterior" || anterior !== null);
  const aplicar = () => {
    if (opcao === "adiante") onApply({ opcao: "adiante" });
    else if (opcao === "atual") onApply({ opcao: "refazer", desde_fase: atual.n });
    else if (anterior !== null) onApply({ opcao: "refazer", desde_fase: anterior });
  };
  const idDe = (o: OpcaoDoCard) => `${ids}-${o}`;

  return (
    <Card className="flex flex-col gap-3 rounded-2xl border-primary/30 bg-primary/[0.03] p-4">
      <div className="flex items-start gap-2">
        <MessageSquarePlus className="mt-0.5 size-4 shrink-0 text-primary" />
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-sm font-medium leading-relaxed text-foreground">Até onde vale o contexto novo?</p>
          {contexto.resumo && <p className="text-xs text-muted-foreground">“{contexto.resumo}”</p>}
        </div>
      </div>

      <RadioGroup
        value={opcao}
        onValueChange={(v) => setOpcao(v as OpcaoDoCard)}
        disabled={aplicando}
        aria-label="Até onde vale o contexto novo"
        className="gap-2.5"
      >
        <div className="flex items-start gap-2">
          <RadioGroupItem value="adiante" id={idDe("adiante")} className="mt-0.5" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <Label htmlFor={idDe("adiante")} className="text-sm">
              Só dali em diante
            </Label>
            <p className="text-xs text-muted-foreground">{textoAdiante(contexto, nomeDaFase)}</p>
          </div>
        </div>
        <div className="flex items-start gap-2">
          <RadioGroupItem value="atual" id={idDe("atual")} className="mt-0.5" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <Label htmlFor={idDe("atual")} className="text-sm">
              Refazer a fase atual
            </Label>
            <p className="text-xs text-muted-foreground">
              Refaz a fase {atual.n} ({atual.nome}) com o contexto novo; o documento dela ganha uma versão nova.
            </p>
          </div>
        </div>
        {temAnterior && (
          <div className="flex items-start gap-2">
            <RadioGroupItem value="anterior" id={idDe("anterior")} className="mt-0.5" />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Label htmlFor={idDe("anterior")} className="text-sm">
                Refazer de uma fase anterior
              </Label>
              <NativeSelect
                aria-label="Fase de onde refazer"
                className="h-8 text-xs"
                disabled={aplicando}
                value={anterior === null ? "" : String(anterior)}
                onChange={(e) => {
                  setAnterior(e.target.value ? Number(e.target.value) : null);
                  setOpcao("anterior");
                }}
              >
                <option value="" disabled>
                  Escolha a fase
                </option>
                {contexto.fases_anteriores.map((f) => (
                  <option key={f.n} value={f.n}>
                    Fase {f.n} ({f.nome})
                  </option>
                ))}
              </NativeSelect>
              {contexto.sugerida && (
                <p className="text-xs text-muted-foreground">
                  A {contexto.sugerida.nome} (fase {contexto.sugerida.n}) parece afetada
                  {contexto.sugerida.motivo ? `: ${contexto.sugerida.motivo}` : "."}
                </p>
              )}
            </div>
          </div>
        )}
      </RadioGroup>

      {/* O aviso tem lugar reservado: surgir em cima do Aplicar movia o botão no meio do
          clique. Sem refazer ele só fica invisível. */}
      <p
        className={cn("flex items-center gap-1.5 text-xs text-muted-foreground", !descarta && "invisible")}
        aria-hidden={!descarta}
      >
        <Info className="size-3.5 shrink-0" />
        {AVISO_VERSAO_NOVA}
      </p>

      <Button size="sm" className="self-start" disabled={!podeAplicar} onClick={aplicar}>
        {aplicando ? "Aplicando…" : "Aplicar"}
      </Button>
    </Card>
  );
}

/** O card que fechou sem a escolha: o aviso em tom de alerta, nunca o check do sucesso. */
function AvisoDoCard({ texto, resumo }: { texto: string; resumo?: string }) {
  return (
    <p className="flex items-start gap-2 text-xs text-muted-foreground">
      <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warning" />
      <span className="min-w-0">
        {texto}
        {resumo ? ` · “${resumo}”` : ""}
      </span>
    </p>
  );
}
