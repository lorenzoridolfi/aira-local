import { useRef, useState } from "react";
import { ChevronDown, Loader2, Plus } from "lucide-react";
import { Input } from "@aira/ui/components/input";
import { Textarea } from "@aira/ui/components/textarea";
import { Button } from "@aira/ui/components/button";
import { Label } from "@aira/ui/components/label";
import { Slider } from "@aira/ui/components/slider";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { Tabs, TabsList, TabsTrigger } from "@aira/ui/components/tabs";
import { Tooltip, TooltipTrigger, TooltipContent } from "@aira/ui/components/tooltip";
import { PageHeader } from "@aira/ui/patterns/page-header";
import { MOBILE_CTA_CLEARANCE } from "@/lib/ui/spacing";
import type { Audience } from "@/providers/ReviewContext";
import { TagPicker } from "../components/TagPicker";
import { useTokenCounter } from "@/hooks/use-token-counter";
import { cn } from "@/lib/utils";

const NAME_MAX_CHARS = 80;
// Cabe um briefing com evidência (fonte em cada item e o bloco "não sabemos");
// o resumo do backend encolhe esse texto sem cortar a persona gerada.
const DESCRICAO_MAX_CHARS = 20000;
const CONTEXTO_MAX_CHARS = 20000;

export interface BriefingData {
  name: string;
  descricao: string;
  participantes: number;
  contexto?: string;
  tags?: string[];
  audience: Audience;
}

interface BriefingStepProps {
  value: BriefingData;
  onChange: (value: BriefingData) => void;
  onContinue: () => void;
  isSubmitting?: boolean;
}

export function BriefingStep({ value, onChange, onContinue, isSubmitting = false }: BriefingStepProps) {
  const [contextoOpen, setContextoOpen] = useState((value.contexto ?? "").length > 0);
  const [errors, setErrors] = useState<{ name?: string; descricao?: string }>({});
  const nameInputRef = useRef<HTMLInputElement>(null);
  const profileInputRef = useRef<HTMLTextAreaElement>(null);

  const setField = <K extends keyof BriefingData>(key: K, val: BriefingData[K]) => {
    if (key === "name" && errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
    if (key === "descricao" && errors.descricao) setErrors((prev) => ({ ...prev, descricao: undefined }));
    onChange({ ...value, [key]: val });
  };

  const validate = (): boolean => {
    const next: { name?: string; descricao?: string } = {};
    if (!value.name.trim()) next.name = "Nome do grupo é obrigatório";
    if (!value.descricao.trim()) next.descricao = "Perfil das personas é obrigatório";
    setErrors(next);
    if (next.name) nameInputRef.current?.focus();
    else if (next.descricao) profileInputRef.current?.focus();
    return !next.name && !next.descricao;
  };

  const handleContinue = () => {
    if (validate()) onContinue();
  };

  const descricaoCounter = useTokenCounter(value.descricao, {
    maxChars: DESCRICAO_MAX_CHARS,
  });
  const canContinue =
    value.name.trim().length > 0 && descricaoCounter.state !== "over";

  return (
    <>
      <ScrollArea className="flex-1 h-0 min-h-0">
        <div className={`px-4 sm:px-8 pt-8 ${MOBILE_CTA_CLEARANCE}`}>
        <PageHeader
          title="Novo grupo de personas"
          actions={
            // Em md+ fica no header; em <md vai pro bottom bar flutuante.
            <Button
              size="sm"
              className="hidden md:inline-flex"
              onClick={handleContinue}
              disabled={!canContinue || isSubmitting}
            >
              {isSubmitting && <Loader2 className="size-4 animate-spin" />}
              {isSubmitting ? "Gerando…" : "Continuar"}
            </Button>
          }
        />

        <div className="flex flex-col gap-6">
          <Tabs
            value={value.audience}
            onValueChange={(v) => setField("audience", v as Audience)}
            className="w-fit"
          >
            <TabsList variant="tray">
              {/* span wrapper: TabsTrigger no @aira/ui não usa forwardRef.
                  Sem o span, o ref/Slot do TooltipTrigger asChild quebra o
                  registro do trigger no Collection do Radix Tabs (sem
                  data-state ativo, sem navegação por seta). Veja memory
                  [[feedback_ds_consumption_verify_first]]. */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <TabsTrigger value="b2c">B2C</TabsTrigger>
                  </span>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs text-center">
                  Negócios para consumidor final — pessoas físicas e decisões pessoais.
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <TabsTrigger value="b2b">B2B</TabsTrigger>
                  </span>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs text-center">
                  Negócios entre empresas — clientes corporativos e decisores B2B.
                </TooltipContent>
              </Tooltip>
            </TabsList>
          </Tabs>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="briefing-name" className="font-normal text-secondary-foreground">
              Nome
            </Label>
            <div className="flex items-start gap-2">
              <Input
                ref={nameInputRef}
                id="briefing-name"
                value={value.name}
                onChange={(e) => setField("name", e.target.value)}
                                placeholder="Ex: Jovens Urbanos, Profissionais Sênior, Mães 30+"
                maxLength={NAME_MAX_CHARS}
                aria-invalid={!!errors.name}
                className="flex-1 min-w-0"
              />
              <TagPicker
                value={value.tags ?? []}
                onChange={(next) => setField("tags", next)}
                className="shrink-0 pt-0.5"
              />
            </div>
            {errors.name && (
              <span className="text-destructive text-xs">{errors.name}</span>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="briefing-profile" className="font-normal text-secondary-foreground">
              Perfil das personas {value.audience.toUpperCase()}
            </Label>
            <Textarea
              ref={profileInputRef}
              id="briefing-profile"
              rows={6}
              value={value.descricao}
              onChange={(e) => setField("descricao", e.target.value)}
                            placeholder="Inclua hábitos, contexto e motivações — quanto mais específico, mais coerentes ficam as personas."
              maxLength={DESCRICAO_MAX_CHARS}
              aria-invalid={descricaoCounter.state === "over" || !!errors.descricao}
              className="w-full field-sizing-fixed resize-y min-h-[140px]"
            />
            {errors.descricao && (
              <span className="text-destructive text-xs">{errors.descricao}</span>
            )}
            {descricaoCounter.ratio >= 0.5 && (
              <span
                className={cn(
                  "text-[10px] tabular-nums self-end",
                  descricaoCounter.state === "over" && "text-destructive font-medium",
                  descricaoCounter.state === "warn" && "text-warning",
                  descricaoCounter.state === "ok" && "text-muted-foreground",
                )}
                aria-live="polite"
              >
                {descricaoCounter.label}
              </span>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setContextoOpen((v) => !v)}
              aria-expanded={contextoOpen}
              className="-ml-2 w-fit gap-1.5 text-xs text-muted-foreground hover:text-foreground"
            >
              <Plus className="size-3.5" />
              Contexto do produto ou serviço
              <span className="text-muted-foreground/70">(opcional)</span>
              <ChevronDown
                className={cn("size-3.5 transition-transform", contextoOpen && "rotate-180")}
              />
            </Button>
            {contextoOpen && (
              <Textarea
                id="briefing-contexto"
                rows={4}
                value={value.contexto ?? ""}
                onChange={(e) => setField("contexto", e.target.value)}
                placeholder="Descreva o produto para que as personas respondam com fatos e cenas concretas, não só opiniões gerais. Ex.: categoria, diferenciais, público-alvo, momento de uso, canais."
                maxLength={CONTEXTO_MAX_CHARS}
                className="w-full field-sizing-fixed animate-in fade-in slide-in-from-top-1 duration-200"
              />
            )}
          </div>

          <div className="rounded-lg border border-border bg-muted/20 p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground">Participantes</p>
              <span className="text-sm font-semibold tabular-nums text-foreground">
                {value.participantes}
              </span>
            </div>
            <Slider
              min={1}
              max={20}
              step={1}
              value={[value.participantes]}
              onValueChange={([v]) => setField("participantes", v)}
            />
          </div>
        </div>
        </div>
      </ScrollArea>

      {/* CTA bar mobile — flutuante na base */}
      <div className="md:hidden absolute bottom-0 left-0 right-0 z-40 p-4 bg-gradient-to-t from-background via-background/95 to-transparent">
        <Button
          size="default"
          className="w-full shadow-md"
          onClick={handleContinue}
          disabled={!canContinue || isSubmitting}
        >
          {isSubmitting && <Loader2 className="size-4 animate-spin" />}
          {isSubmitting ? "Gerando…" : "Continuar"}
        </Button>
      </div>
    </>
  );
}
