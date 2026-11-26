import { useMemo } from "react";
import { ScrollText } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { CardItemToggle } from "@aira/ui/components/card-item-toggle";
import { Checkbox } from "@aira/ui/components/checkbox";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@aira/ui/components/select";
import { useStudioStoreOptional } from "../../lib/studio-store";
import type { StudioSquad } from "../../lib/studio-types";
import { AVISO_DO_NIVEL, ReasoningLevelSelect } from "./ReasoningLevelSelect";

/**
 * Verificação final (pin 11) — **DUAS opções na tela, tri-estado no arquivo**
 * (usuário, 2026-09-10: "qual a diferença entre nao declarada e desligada? nao
 * é melhor apenas ter ligada e desligada?").
 *
 * Ele estava certo: para a SESSÃO não existe diferença. Bloco ausente e bloco
 * com `ativa: false` levam ao mesmo lugar — o motor pula o passo. A diferença é
 * do arquivo, e é real: `loader.py` distingue os dois (`QualityGate(**qg) if
 * isinstance(qg, dict) else None`), e achatar em boolean fazia o round-trip
 * inventar um `verificacao:` onde o autor não escreveu nenhum (§3.4 do plano,
 * `20-chaves/chaves-da-verificacao.md`). Só que essa é uma preocupação de
 * serialização, não uma pergunta a fazer a quem monta o squad: escolher entre
 * "não declarada" e "desligada" era escolher como o YAML fica, sabendo que a
 * sessão não muda.
 *
 * Como as duas coisas convivem agora:
 *
 * · o interruptor desenha `null` DESLIGADO, porque é o que vai acontecer;
 * · nada é escrito enquanto ninguém toca nele — o squad que chegou sem bloco
 *   continua sem bloco, e o round-trip segue intacto;
 * · ligar grava `true` e desligar grava `false`.
 *
 * O bloco NUNCA é pendente (usuário, 2026-09-10, noite), como o Entregável:
 * `null` já é desligada na sessão e o interruptor mostra isso, então não há
 * pergunta em aberto (`plan-summary`). Até a tarde era `enabled !== null` que
 * respondia o bloco, e o segmento tinha o gesto para isso (clicar em
 * Desligada, já marcada, gravava `false`); o Switch não tem, e cobrar a
 * resposta obrigaria a ligar e desligar só para calar o sumário.
 *
 * **O controle é um `CardItemToggle`** (usuário, 2026-09-10, noite), e não mais
 * o `ToggleGroup` Desligada · Ligada da tarde, que por sua vez tinha tirado o
 * `RadioGroup` em cartão de 05/09. A pergunta é liga/desliga, e no DS isso é
 * Switch: o `ToggleGroup` escolhe UMA entre N opções nomeadas (o trio do
 * Checkpoint), e com duas palavras que só negavam uma à outra ensinava a
 * gramática errada. Com o Switch o ESTADO está no interruptor, então o título
 * é fixo, "Verificação final": um interruptor rotulado "Sem verificação"
 * deixaria em aberto se ligá-lo liga a verificação ou a ausência dela. A
 * descrição diz o que ele liga, e é a resposta à pergunta do bloco ("quem
 * confere": um juiz).
 *
 * O juiz (`judgeModel`) não é conveniência: sem ele o motor faz o juiz herdar
 * o provider da síntese — e foi assim que 18 sessões saíram com o mesmo modelo
 * julgando o que ele mesmo escreveu. Por isso o vazio AVISA, no mesmo tom do
 * aviso que já existia aqui: o estado perigoso é o default.
 *
 * Revisão de 2026-09-10 — a tela dizia três coisas que o motor não faz:
 *
 * 1. A caixa de ancoragem desenhava `null` como desmarcada, e `grounding` tem
 *    default `True` no motor (`models.py:323`). Com "Ligada" e a caixa vazia, o
 *    juiz conferia as fontes assim mesmo. Além disso desmarcar gravava `null`,
 *    nunca `false`: não havia como desligar. Agora `null` desenha MARCADA (é o
 *    que vai acontecer) e desmarcar grava `false`, que o parser aceita
 *    (`squad_parser.py:133`).
 * 2. "Amostras" vazio parecia nenhuma, e o default é `1`.
 * 3. "Critério" era texto livre para um SLUG que o grafo valida: erro de
 *    digitação passava aqui e só estourava na ingestão. Virou escolha fechada,
 *    alimentada pelas rubricas do corpus. E o aviso "ligada sem critério"
 *    saiu — sem rubrica de domínio o juiz aplica as seis dimensões padrão
 *    (`verification.py:161`), que é modo suportado, não configuração pela
 *    metade.
 *
 * Revisão de 2026-09-21 (usuário, com a tela na mão):
 *
 * · **O interruptor em `xs`, os campos em `sm`** (usuário, 21/09: "-xs era
 *   somente o card toggle, os outros componentes sm"): o `md` do interruptor
 *   e o `default` dos selects eram a única régua grande dentro do plano.
 * · **O critério diz onde mora.** A ajuda que repetia a descrição da rubrica
 *   ("Rubrica de qualidade do readout de comitê de crise…") não dizia como
 *   criar outra nem onde editar esta, e é isso que quem lê quer saber. Saiu.
 *   No lugar, `Editar em Métodos` ao lado do rótulo leva à aba Métodos, onde
 *   a rubrica é um método `kind: rubric` com a mesma ficha das técnicas. Um
 *   modal aqui seria um segundo editor de método, e a biblioteca já existe.
 * · **As duas colunas alinham pelo topo** (`items-start`): sem isso o grid
 *   estica a coluna mais curta e o `align-content` do próprio grid distribui a
 *   sobra entre as linhas, e "Nível do juiz" descia em relação a "Julgamentos".
 */
interface QualityGateSectionProps {
  squad: StudioSquad;
  onChange: (updater: (atual: StudioSquad) => StudioSquad) => void;
  /** Leva à aba Métodos, onde os critérios (as rubricas) se criam e editam.
      Ausente quando a superfície não tem as abas do estúdio em volta. */
  onOpenMethods?: () => void;
}

/** O valor do select quando não há rubrica de domínio. A string vazia não serve:
    o Select do Radix a reserva para "nada escolhido". */
const SEM_RUBRICA = "padrao";

const AJUDA_PADRAO = "Sem rubrica do domínio, o juiz confere as seis dimensões padrão.";

/* O `Input` do DS não tem `size`: a altura é a do `SelectTrigger size="sm"`
   (h-8), para o campo ao lado do select medir o mesmo. */
const INPUT_SM = "h-8";

export function QualityGateSection({ squad, onChange, onOpenMethods }: QualityGateSectionProps) {
  const gate = squad.qualityGate;
  const setGate = (parcial: Partial<StudioSquad["qualityGate"]>) =>
    onChange((s) => ({ ...s, qualityGate: { ...s.qualityGate, ...parcial } }));

  /* As rubricas são os métodos `kind: rubric` do corpus — hoje duas
     (`readout-crisis`, `readout-workshop`). Vêm da loja, e não de uma lista
     escrita aqui: rubrica nova no corpus aparece sozinha, e a tela não vira um
     segundo registro do que o corpus já sabe. `Optional` porque nem toda
     superfície que monta este bloco tem o provider acima. */
  const loja = useStudioStoreOptional();
  const rubricas = useMemo(() => {
    const doCorpus = (loja?.state.methods ?? [])
      .filter((m) => m.kind === "rubric")
      .map((m) => ({ slug: m.slug, nome: m.name }));
    /* Um critério já gravado que a loja não conhece CONTINUA na lista: fora
       dela, abrir a tela apagaria em silêncio o que o manifesto declara. */
    if (gate.rubric && !doCorpus.some((r) => r.slug === gate.rubric)) {
      doCorpus.push({ slug: gate.rubric, nome: gate.rubric });
    }
    return doCorpus;
  }, [loja?.state.methods, gate.rubric]);

  return (
    <div className="grid gap-4">
      {/* Interruptor, e não segmento: ver o cabeçalho do arquivo. O cartão
          inteiro é o alvo do clique (o `CardItemToggle` é um `<label>`), e o
          nome acessível do Switch é o título mais a descrição. */}
      <CardItemToggle
        size="xs"
        title="Verificação final"
        description="Um juiz confere o entregável no fim da sessão."
        checked={gate.enabled === true}
        onCheckedChange={(ligada) => setGate({ enabled: ligada })}
      />

      {/* A configuração aparece com a verificação LIGADA, e só. Antes ela
          aparecia também na desligada (o `!== null` de quando havia três
          opções), e ali eram quatro campos que não afetam sessão nenhuma. O que
          já estiver escrito não se perde: continua no `qualityGate` e no YAML,
          e volta à tela quando alguém ligar de novo. */}
      {gate.enabled === true && (
        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <div className="flex h-8 items-center justify-between gap-2">
              <Label htmlFor="studio-gate-rubric">Critério</Label>
              {/* O critério é um método da biblioteca (aba Métodos, tipo
                  rubrica). O botão fica na linha do rótulo, como o `Editar`
                  do cabeçalho do bloco 4: quem quer outro critério vai onde
                  ele se cria, e não a um segundo editor aqui. */}
              {onOpenMethods && (
                <Button variant="ghost" size="sm" className="-mr-2" onClick={onOpenMethods}>
                  <ScrollText />
                  Editar em Métodos
                </Button>
              )}
            </div>
            <Select
              value={gate.rubric ?? SEM_RUBRICA}
              onValueChange={(v) => setGate({ rubric: v === SEM_RUBRICA ? null : v })}
            >
              <SelectTrigger id="studio-gate-rubric" size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={SEM_RUBRICA}>Dimensões padrão</SelectItem>
                {rubricas.map((r) => (
                  <SelectItem key={r.slug} value={r.slug}>
                    {r.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {/* Só o default explica o que acontece sem rubrica. A rubrica
                escolhida não repete a própria descrição aqui: a ficha dela
                está em Métodos, a um clique. */}
            {!gate.rubric && <p className="text-caption text-muted-foreground">{AJUDA_PADRAO}</p>}
          </div>

          <div className="grid grid-cols-2 items-start gap-4">
            <div className="grid gap-1.5">
              {/* O NÍVEL do juiz, e não mais o spec em texto livre (15/09): a
                  mesma troca da mesa, pelo mesmo motivo (reunião técnica de
                  14/09). O `juiz:` que o YAML já declara continua valendo e
                  muda pela aba Code; o nível é rascunho local. */}
              <Label htmlFor="studio-gate-judge">Nível do juiz</Label>
              <ReasoningLevelSelect
                id="studio-gate-judge"
                size="sm"
                value={gate.judgeLevel}
                onChange={(nivel) => setGate({ judgeLevel: nivel })}
              />
              {gate.judgeLevel && (
                <p className="text-caption text-muted-foreground">{AVISO_DO_NIVEL}</p>
              )}
              {/* O vazio é o default E é a armadilha (PRD §7.3): sem juiz
                  próprio o motor herda o provider da síntese. Só avisa com a
                  verificação LIGADA — gate que não roda não julga nada. Olha o
                  `judgeModel`, e não o nível: é o spec que o motor lê. */}
              {gate.enabled === true && !gate.judgeModel && (
                <p className="text-caption text-warning">
                  Sem juiz próprio, quem escreveu a síntese também a julga.
                </p>
              )}
            </div>
            <div className="grid gap-1.5">
              {/* "Amostras" era o nome da chave (`amostras`/`samples`) posto na
                  tela: jargão de estatística para uma pergunta simples, quantas
                  vezes o juiz julga (usuário, 2026-09-10: "Amostra pra mim
                  tambem nao é claro"). O número não mudou de significado nem de
                  chave. */}
              <Label htmlFor="studio-gate-samples">Julgamentos</Label>
              <Input
                id="studio-gate-samples"
                type="number"
                min={1}
                className={INPUT_SM}
                value={gate.samples ?? ""}
                /* O default do motor é 1 (`models.py:329`); vazio parecia
                   nenhuma. Mesmo acerto do "Teto (palavras)" do painel da fase. */
                placeholder="1"
                onChange={(e) =>
                  setGate({ samples: e.target.value ? Number(e.target.value) : null })
                }
              />
              <p className="text-caption text-muted-foreground">
                Mais de um: o veredito sai por maioria, e o mais severo desempata.
              </p>
            </div>
          </div>

          {/* `!== false`, e não `=== true`: no motor `grounding` tem default
              `True`, então NÃO DECLARADO significa ligado. Desenhar `null`
              desmarcado dizia o contrário do que a sessão ia fazer. Desmarcar
              grava `false` — antes gravava `null`, e não havia como desligar. */}
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              size="sm"
              checked={gate.grounding !== false}
              onCheckedChange={(v) => setGate({ grounding: v === true })}
            />
            Conferir as fontes das afirmações
          </label>
        </div>
      )}
    </div>
  );
}
