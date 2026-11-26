import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Play, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@aira/ui/components/badge";
import { Button } from "@aira/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@aira/ui/components/card";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@aira/ui/components/select";
import { Textarea } from "@aira/ui/components/textarea";
import { cn } from "@/lib/utils";
import type { EnsaioDoRoteiro, ProporRoteiro } from "../../plan/use-propor-roteiro";
import {
  fasesDoRoteiro,
  fraseDeValidacao,
  linhaEmBranco,
  linhasPropostas,
  linhasValidadas,
  pedidoDoRoteiro,
  placarDoEnsaio,
  precisaDeProposta,
  type ResultadoDoEnsaio,
  type SessaoDoEnsaio,
} from "../../lib/roteiro-de-chat";
import type { ChatScriptLine, StudioRecipe, StudioSquad } from "../../lib/studio-types";

/**
 * O cartão **Roteiro de chat** do bloco 5 do plano (29/10), sob a Verificação final: a
 * régua do chat, como a verificação é a do entregável. Cada linha é uma mensagem que
 * alguém manda no chat da sessão de referência e o que se espera da resposta.
 *
 * Quem escreve é a Flint, quem valida é o autor: com fases no bloco 3 e roteiro vazio, o
 * cartão pede a proposta ao entrar (uma vez por squad), as linhas chegam como **Proposta**
 * e cada uma espera o **Validar** (ou o **Tirar**). Linha que o autor escreve nasce
 * validada. Só as validadas vão ao PUT (`studio-payload.ts`).
 */

/** O valor do select para "qualquer gate": a string vazia é reservada pelo Radix. */
const QUALQUER_GATE = "qualquer";

interface RoteiroDeChatSectionProps {
  squad: StudioSquad;
  recipe: StudioRecipe;
  onChange: (fn: (s: StudioSquad) => StudioSquad) => void;
  /** A chamada à Flint. `null` sem sessão de autenticação: o cartão não propõe sozinho e
      o botão não aparece; o autor escreve as linhas à mão. */
  propor: ProporRoteiro | null;
  /** O ensaio contra uma sessão concluída. `null` sem token ou sem cliente: a seção
      Ensaio não aparece. */
  ensaio?: EnsaioDoRoteiro | null;
}

export function RoteiroDeChatSection({ squad, recipe, onChange, propor, ensaio = null }: RoteiroDeChatSectionProps) {
  const linhas = squad.chatScript ?? [];
  const fases = fasesDoRoteiro(recipe);
  const temFases = fases.length > 0;
  const [propondo, setPropondo] = useState(false);
  /* Uma proposta sozinha por squad: trocar de squad propõe de novo, tirar todas as
     linhas não (o botão continua lá para quem quiser outra). */
  const propostoPara = useRef<string | null>(null);

  const setLinhas = (fn: (linhas: ChatScriptLine[]) => ChatScriptLine[]) =>
    onChange((s) => ({ ...s, chatScript: fn(s.chatScript ?? []) }));

  const gerar = async (substituir: boolean) => {
    if (!propor || propondo) return;
    setPropondo(true);
    try {
      const propostas = linhasPropostas(await propor(pedidoDoRoteiro(squad, recipe)));
      /* "Gerar de novo" troca o que ainda era proposta e guarda o que o autor validou. */
      setLinhas((atuais) => [...(substituir ? atuais.filter((l) => l.validada) : atuais), ...propostas]);
      toast.success("Roteiro proposto", {
        description: `${propostas.length} ${propostas.length === 1 ? "mensagem" : "mensagens"} a validar.`,
      });
    } catch {
      toast.error("Não foi possível propor o roteiro. Tente de novo.");
    } finally {
      setPropondo(false);
    }
  };

  useEffect(() => {
    if (!propor || propondo) return;
    if (propostoPara.current === squad.slug) return;
    if (!precisaDeProposta(squad, recipe)) return;
    propostoPara.current = squad.slug;
    void gerar(false);
    // `gerar` lê o squad do momento; o gatilho é só entrar no bloco com fases e sem roteiro.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [squad.slug, propor, temFases, linhas.length]);

  const editar = (id: string, parcial: Partial<ChatScriptLine>) =>
    setLinhas((atuais) => atuais.map((l) => (l.id === id ? { ...l, ...parcial } : l)));
  const tirar = (id: string) => setLinhas((atuais) => atuais.filter((l) => l.id !== id));

  const aValidar = fraseDeValidacao(squad);

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div className="grid gap-1">
          <CardTitle className="text-small font-semibold">Roteiro de chat</CardTitle>
          <CardDescription>
            As mensagens de teste do chat da sessão de referência. A Flint propõe a partir
            das fases; você valida cada uma.
          </CardDescription>
        </div>
        {propor && temFases && (
          <Button
            variant="ghost"
            size="sm"
            className="-mr-2 shrink-0"
            disabled={propondo}
            onClick={() => void gerar(linhas.length > 0)}
          >
            {propondo ? <Loader2 className="animate-spin" /> : <Sparkles />}
            {linhas.length > 0 ? "Gerar de novo" : "Gerar com a Flint"}
          </Button>
        )}
      </CardHeader>
      <CardContent className="grid gap-3">
        {!temFases && (
          <p className="text-caption text-muted-foreground">
            Defina as fases no bloco 3 para a Flint propor o roteiro.
          </p>
        )}
        {temFases && propondo && linhas.length === 0 && (
          <p className="flex items-center gap-2 text-caption text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin text-primary" />
            A Flint está escrevendo o roteiro…
          </p>
        )}
        {aValidar && (
          <p className="text-caption text-muted-foreground" data-testid="roteiro-a-validar">
            {aValidar}
          </p>
        )}

        <ol className="grid gap-3">
          {linhas.map((linha, i) => (
            <li
              key={linha.id}
              aria-label={`Mensagem ${i + 1}`}
              className={cn(
                "grid gap-2 rounded-lg border p-3",
                linha.validada ? "border-border" : "border-primary/40 bg-primary/5",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <Select
                  value={
                    linha.momento === "entrega"
                      ? "entrega"
                      : `gate:${linha.fase ?? QUALQUER_GATE}`
                  }
                  onValueChange={(v) => {
                    if (v === "entrega") editar(linha.id, { momento: "entrega", fase: null });
                    else {
                      const fase = v.slice("gate:".length);
                      editar(linha.id, { momento: "gate", fase: fase === QUALQUER_GATE ? null : fase });
                    }
                  }}
                >
                  <SelectTrigger size="sm" aria-label="Momento" className="w-auto max-w-72">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="entrega">Com o entregável pronto</SelectItem>
                    <SelectItem value={`gate:${QUALQUER_GATE}`}>No gate de qualquer fase</SelectItem>
                    {fases
                      .filter((f) => f.validacaoHumana || f.slug === linha.fase)
                      .map((f) => (
                        <SelectItem key={f.slug} value={`gate:${f.slug}`}>
                          No gate de {f.nome}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                <div className="flex shrink-0 items-center gap-1">
                  {linha.validada ? (
                    <Badge variant="secondary" className="h-5 px-1.5 text-tiny font-medium">
                      Validada
                    </Badge>
                  ) : (
                    <>
                      <Badge variant="outline" className="h-5 px-1.5 text-tiny font-medium">
                        Proposta
                      </Badge>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => editar(linha.id, { validada: true })}
                        aria-label={`Validar a mensagem ${i + 1}`}
                      >
                        <Check />
                        Validar
                      </Button>
                    </>
                  )}
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => tirar(linha.id)}
                    aria-label={`Tirar a mensagem ${i + 1}`}
                  >
                    <X />
                  </Button>
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor={`roteiro-${linha.id}-mensagem`}>Mensagem</Label>
                <Input
                  id={`roteiro-${linha.id}-mensagem`}
                  value={linha.mensagem}
                  placeholder="Ex.: De onde veio o número de 18%?"
                  onChange={(e) => editar(linha.id, { mensagem: e.target.value })}
                  className="h-8"
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor={`roteiro-${linha.id}-esperado`}>Resposta esperada</Label>
                <Textarea
                  id={`roteiro-${linha.id}-esperado`}
                  value={linha.esperado}
                  placeholder="Ex.: Aponta a fonte e abre o documento."
                  rows={2}
                  onChange={(e) => editar(linha.id, { esperado: e.target.value })}
                />
              </div>
            </li>
          ))}
        </ol>

        {temFases && (
          <div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setLinhas((atuais) => [...atuais, linhaEmBranco()])}
            >
              Adicionar mensagem
            </Button>
          </div>
        )}

        {ensaio && linhasValidadas(squad).length > 0 && (
          <EnsaioDoRoteiroBloco squad={squad} ensaio={ensaio} />
        )}
      </CardContent>
    </Card>
  );
}

/**
 * O ensaio (29/10): as linhas validadas rodam no chat de uma sessão concluída do squad, e
 * um juiz diz se cada resposta atende o esperado. O resultado fica só na tela: ensaiar de
 * novo depois de mudar o roteiro é o gesto, e nada se grava.
 */
function EnsaioDoRoteiroBloco({ squad, ensaio }: { squad: StudioSquad; ensaio: EnsaioDoRoteiro }) {
  const [sessoes, setSessoes] = useState<SessaoDoEnsaio[] | null>(null);
  const [sessaoId, setSessaoId] = useState<string>("");
  const [ensaiando, setEnsaiando] = useState(false);
  const [resultados, setResultados] = useState<ResultadoDoEnsaio[] | null>(null);

  useEffect(() => {
    let vivo = true;
    ensaio
      .listarSessoes()
      .then((lista) => {
        if (!vivo) return;
        setSessoes(lista);
        setSessaoId((atual) => atual || lista[0]?.id || "");
      })
      .catch(() => vivo && setSessoes([]));
    return () => {
      vivo = false;
    };
  }, [ensaio]);

  const ensaiar = async () => {
    if (!sessaoId || ensaiando) return;
    setEnsaiando(true);
    try {
      setResultados(await ensaio.ensaiar(sessaoId, linhasValidadas(squad)));
    } catch {
      toast.error("Não foi possível ensaiar o roteiro. Tente de novo.");
    } finally {
      setEnsaiando(false);
    }
  };

  return (
    <section aria-label="Ensaio do roteiro" className="grid gap-3 border-t border-border pt-3">
      <div className="grid gap-1">
        <h4 className="text-small font-semibold">Ensaio</h4>
        <p className="text-caption text-muted-foreground">
          Manda as mensagens validadas ao chat de uma sessão concluída e confere cada resposta.
        </p>
      </div>
      {sessoes === null ? (
        <p className="flex items-center gap-2 text-caption text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          Carregando sessões…
        </p>
      ) : sessoes.length === 0 ? (
        <p className="text-caption text-muted-foreground">
          Nenhuma sessão concluída deste squad. Rode uma sessão para ensaiar o roteiro.
        </p>
      ) : (
        <div className="flex items-center gap-2">
          <Select value={sessaoId} onValueChange={setSessaoId}>
            <SelectTrigger size="sm" aria-label="Sessão do ensaio" className="min-w-0 flex-1">
              <SelectValue placeholder="Escolha uma sessão concluída" />
            </SelectTrigger>
            <SelectContent>
              {sessoes.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.desafio}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button size="sm" onClick={() => void ensaiar()} disabled={!sessaoId || ensaiando}>
            {ensaiando ? <Loader2 className="animate-spin" /> : <Play />}
            {ensaiando ? "Ensaiando…" : "Ensaiar"}
          </Button>
        </div>
      )}

      {resultados && (
        <div className="grid gap-2">
          <p className="text-caption font-medium" data-testid="placar-do-ensaio">
            {placarDoEnsaio(resultados)}
          </p>
          <ol className="grid gap-2">
            {resultados.map((r, i) => (
              <li
                key={`${i}-${r.mensagem}`}
                aria-label={`Resultado ${i + 1}`}
                className="grid gap-1 rounded-lg border border-border p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-caption font-medium">{r.mensagem}</p>
                  <Badge
                    variant={r.atende ? "success" : "error"}
                    className="h-5 shrink-0 px-1.5 text-tiny font-medium"
                  >
                    {r.atende ? "Atende" : "Não atende"}
                  </Badge>
                </div>
                <p className="text-caption text-muted-foreground">{r.motivo}</p>
                <details className="text-caption">
                  <summary className="cursor-pointer text-muted-foreground">Ver a resposta</summary>
                  <p className="mt-1 whitespace-pre-wrap">{r.resposta}</p>
                </details>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
