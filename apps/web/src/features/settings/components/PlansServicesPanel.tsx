// PlansServicesPanel — overview read-only dos planos cadastrados pelo
// mjv-admin. Criação acontece via CreatePlanModal (CTA "Novo plano" no
// PageHeader.actions). PLAN_LIMITS_CONFIG no topo do arquivo é o ponto
// único pra ajustar ranges/unidades/helper text dos sliders do modal.

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ChevronDown, ChevronRight, Info, MoreVertical, Pencil, Plus, Trash2, UserRound, X } from 'lucide-react';
import { Button } from '@aira/ui/components/button';
import { Card } from '@aira/ui/components/card';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@aira/ui/components/alert-dialog';
import { buttonVariants } from '@aira/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@aira/ui/components/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@aira/ui/components/dropdown-menu';
import { IconButton } from '@aira/ui/components/icon-button';
import { cn } from '@/lib/utils';
import { Input } from '@aira/ui/components/input';
import { Separator } from '@aira/ui/components/separator';
import { Slider } from '@aira/ui/components/slider';
import { Tabs, TabsList, TabsTrigger } from '@aira/ui/components/tabs';
import { Textarea } from '@aira/ui/components/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@aira/ui/components/tooltip';
import { COPY } from '@/lib/ui/copy';
import {
  type BillingSettings,
  type Plan,
} from '../lib/plans-services-storage';
import type { CreatePlanInput, UpdatePlanInput } from '../hooks/use-plans';

type LimitKey = 'assentos' | 'tokens' | 'storage';

interface LimitConfig {
  label: string;
  min: number;
  max: number;
  step: number;
  /** Sufixo exibido no input numérico (ex: 'GB', 'M'). */
  unit: string;
  /** Tooltip explicativo. */
  help: string;
}

const PLAN_LIMITS_CONFIG: Record<LimitKey, LimitConfig> = {
  assentos: {
    label: 'Assentos',
    min: 1,
    max: 500,
    step: 1,
    unit: '',
    help: 'Usuários que o cliente pode convidar no plano.',
  },
  tokens: {
    label: 'Tokens',
    min: 0,
    max: 1000,
    step: 10,
    unit: 'M',
    help: 'Cota mensal de tokens (em milhões) para features de IA.',
  },
  storage: {
    label: 'Storage',
    min: 0,
    max: 2000,
    step: 50,
    unit: 'GB',
    help: 'Armazenamento total de arquivos do cliente.',
  },
};

const LIMIT_KEYS: LimitKey[] = ['assentos', 'tokens', 'storage'];

/** CTA do painel Planos & Serviços — abre o modal de criação. */
export function PlansHomeActions({ onCreatePlan }: { onCreatePlan: () => void }) {
  return (
    <Button size="sm" onClick={onCreatePlan}>
      <Plus />
      Novo plano
    </Button>
  );
}

type PriceMode = 'mensal' | 'promocional';
type CurrencyCode = 'BRL' | 'USD' | 'EUR';

const CURRENCIES: { code: CurrencyCode; symbol: string; label: string }[] = [
  { code: 'BRL', symbol: 'R$', label: 'Real (BRL)' },
  { code: 'USD', symbol: 'US$', label: 'Dólar (USD)' },
  { code: 'EUR', symbol: '€', label: 'Euro (EUR)' },
];

const PRICE_PARSER = (raw: string): number | null => {
  if (raw === '') return 0;
  const normalized = raw.replace(',', '.');
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
};

/**
 * Modal de criação/edição de plano. MVP: form completo (nome, capacidade,
 * preço), mas o submit é stub — toast de confirmação + fechamento. O plano não
 * tem ferramentas: elas moram no tenant (spec `ferramentas-so-no-tenant`).
 * Persistência exigirá relaxar `PlanId` (hoje fixo em P/M/G) no storage
 * e atualizar `hydratePlansArray` que valida `length === 3`.
 *
 * `initialPlan` opcional: quando passado, o modal abre em modo edição
 * com os campos pré-preenchidos. O parent deve usar `key` no modal pra
 * forçar remount quando trocar de plano.
 */
export function CreatePlanModal({
  open,
  onOpenChange,
  initialPlan,
  onSubmit,
  onSubmitEdit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPlan?: Plan | null;
  onSubmit?: (input: CreatePlanInput) => Promise<{ id: string } | undefined>;
  onSubmitEdit?: (id: string, data: UpdatePlanInput) => Promise<void>;
}) {
  const isEditMode = !!initialPlan;
  const [name, setName] = useState(initialPlan?.title ?? '');
  const [assentos, setAssentos] = useState(initialPlan?.assentos ?? 10);
  const [tokens, setTokens] = useState(initialPlan?.tokens ?? 100);
  const [storage, setStorage] = useState(initialPlan?.storage ?? 500);
  const [priceMode, setPriceMode] = useState<PriceMode>('mensal');
  const [currency, setCurrency] = useState<CurrencyCode>('BRL');
  const [monthlyPrice, setMonthlyPrice] = useState(initialPlan?.monthlyPrice ?? 0);
  const [yearlyDiscount, setYearlyDiscount] = useState(15);
  const [promoPrice, setPromoPrice] = useState(0);
  const [promoDays, setPromoDays] = useState(30);
  const [descricao, setDescricao] = useState('');
  const [descricaoOpen, setDescricaoOpen] = useState(false);

  const currencySymbol =
    CURRENCIES.find((c) => c.code === currency)?.symbol ?? 'R$';

  // Anual = mensal × 12 com desconto aplicado. 2 casas decimais.
  const yearlyPrice =
    Math.round(monthlyPrice * 12 * (1 - yearlyDiscount / 100) * 100) / 100;

  const resetForm = () => {
    setName(initialPlan?.title ?? '');
    setAssentos(initialPlan?.assentos ?? 10);
    setTokens(initialPlan?.tokens ?? 100);
    setStorage(initialPlan?.storage ?? 500);
    setPriceMode('mensal');
    setCurrency('BRL');
    setMonthlyPrice(initialPlan?.monthlyPrice ?? 0);
    setYearlyDiscount(15);
    setPromoPrice(0);
    setPromoDays(30);
    setDescricao('');
    setDescricaoOpen(false);
  };

  const handleClose = (next: boolean) => {
    if (!next) resetForm();
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (!name.trim()) return;

    if (onSubmit && !isEditMode) {
      await onSubmit({
        name: name.trim(),
        seats: assentos,
        tokens,
        storageGb: storage,
        trialDays: undefined,
        monthlyPrice,
        yearlyPrice,
      });
      handleClose(false);
      return;
    }

    if (!isEditMode || !initialPlan?.id || !onSubmitEdit) return;

    try {
      await onSubmitEdit(initialPlan.id, {
        name: name.trim(),
        seats: assentos,
        tokens,
        storageGb: storage,
        monthlyPrice,
        yearlyPrice,
      });
    } catch (err) {
      // O diálogo NÃO fecha: o servidor pode recusar a edição, e fechar aqui
      // afirmaria um salvamento que não aconteceu.
      toast.error(err instanceof Error ? err.message : COPY.errors.save);
      return;
    }

    handleClose(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto gap-8">
        <DialogHeader>
          <DialogTitle>
            {isEditMode ? `Editar plano ${initialPlan?.title}` : 'Novo plano'}
          </DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-6">
          {/* Nome + assentos */}
          <div className="flex flex-wrap items-end gap-4">
            <div className="flex flex-col gap-1.5 flex-1 min-w-[200px]">
              <label
                htmlFor="create-plan-name"
                className="text-[10px] font-medium tracking-wide text-muted-foreground"
              >
                Nome do plano
              </label>
              <Input
                id="create-plan-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Premium"
                maxLength={32}
                autoFocus
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="create-plan-members"
                className="text-[10px] font-medium tracking-wide text-muted-foreground"
              >
                Assentos
              </label>
              <Input
                id="create-plan-members"
                type="number"
                min={PLAN_LIMITS_CONFIG.assentos.min}
                max={PLAN_LIMITS_CONFIG.assentos.max}
                step={PLAN_LIMITS_CONFIG.assentos.step}
                value={assentos}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw === '') {
                    setAssentos(PLAN_LIMITS_CONFIG.assentos.min);
                    return;
                  }
                  const n = Number.parseInt(raw, 10);
                  if (!Number.isNaN(n)) {
                    const clamped = Math.min(
                      PLAN_LIMITS_CONFIG.assentos.max,
                      Math.max(PLAN_LIMITS_CONFIG.assentos.min, n),
                    );
                    setAssentos(clamped);
                  }
                }}
                className="h-8 w-20 text-right tabular-nums"
              />
            </div>
          </div>

          <Separator />

          {/* Capacidade — Tokens + Storage. */}
          <div className="flex flex-col gap-5">
            <LimitControl
              config={PLAN_LIMITS_CONFIG.tokens}
              value={tokens}
              warning={null}
              onValueChange={setTokens}
            />
            <LimitControl
              config={PLAN_LIMITS_CONFIG.storage}
              value={storage}
              warning={null}
              onValueChange={setStorage}
            />
          </div>

          <Separator />

          {/* Cobrança: tray decide o modelo (XOR). Sem label header — a
              própria tray comunica o que está sendo configurado. */}
          <div className="flex flex-col gap-3">
            <Tabs
              value={priceMode}
              onValueChange={(v) => setPriceMode(v as PriceMode)}
              className="w-fit"
            >
              <TabsList variant="tray" size="sm">
                <TabsTrigger value="mensal">Cobrança mensal</TabsTrigger>
                <TabsTrigger value="promocional">Preço promocional</TabsTrigger>
              </TabsList>
            </Tabs>
            <div className="flex flex-wrap items-end gap-4">
              <div className="flex flex-col gap-1.5">
                <span className="text-xs text-muted-foreground">Moeda</span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1 tabular-nums"
                      aria-label={`Moeda: ${currencySymbol}`}
                    >
                      {currencySymbol}
                      <ChevronDown className="size-3" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" size="xs">
                    {CURRENCIES.map((c) => (
                      <DropdownMenuItem
                        key={c.code}
                        onClick={() => setCurrency(c.code)}
                      >
                        <span className="font-mono w-8 text-muted-foreground">
                          {c.symbol}
                        </span>
                        {c.label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              {priceMode === 'mensal' ? (
                <>
                  <PriceField
                    label="Mensal"
                    value={monthlyPrice}
                    parsePrice={PRICE_PARSER}
                    onParsedChange={(v) => v !== null && setMonthlyPrice(v)}
                    currencySymbol={currencySymbol}
                  />
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs text-muted-foreground">Desconto</span>
                    <div className="relative">
                      <Input
                        type="number"
                        value={yearlyDiscount}
                        min={0}
                        max={100}
                        step={1}
                        onChange={(e) => {
                          const parsed = Number(e.target.value);
                          if (Number.isFinite(parsed)) {
                            setYearlyDiscount(Math.min(100, Math.max(0, parsed)));
                          } else if (e.target.value === '') {
                            setYearlyDiscount(0);
                          }
                        }}
                        aria-label="Desconto anual em porcentagem"
                        className="h-8 w-20 pr-6 text-right tabular-nums"
                      />
                      <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                        %
                      </span>
                    </div>
                  </div>
                  <PriceField
                    label="Anual"
                    value={yearlyPrice}
                    parsePrice={PRICE_PARSER}
                    onParsedChange={() => {}}
                    disabled
                    currencySymbol={currencySymbol}
                  />
                </>
              ) : (
                <>
                  <PriceField
                    label="Preço"
                    value={promoPrice}
                    parsePrice={PRICE_PARSER}
                    onParsedChange={(v) => v !== null && setPromoPrice(v)}
                    currencySymbol={currencySymbol}
                  />
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs text-muted-foreground">Período (dias)</span>
                    <Input
                      type="number"
                      value={promoDays}
                      min={1}
                      step={1}
                      onChange={(e) => {
                        const parsed = Number(e.target.value);
                        if (Number.isFinite(parsed) && parsed >= 1) {
                          setPromoDays(Math.floor(parsed));
                        } else if (e.target.value === '') {
                          setPromoDays(1);
                        }
                      }}
                      className="h-8 w-28 text-right tabular-nums"
                      aria-label="Período promocional em dias"
                    />
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Accordion: Descrição — opcional, mesmo padrão visual dos
             accordions opcionais do CreateTenantModal (Identidade/Contato/
             Endereço). */}
          <section className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => setDescricaoOpen((v) => !v)}
              className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground/70 tracking-wide outline-none hover:text-foreground transition-colors w-fit"
            >
              {descricaoOpen ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
              Descrição
            </button>
            {descricaoOpen && (
              <div className="flex flex-col gap-1.5 animate-in fade-in slide-in-from-top-1 duration-200">
                <Textarea
                  id="create-plan-descricao"
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value.slice(0, 280))}
                  placeholder="Ex: ideal para times pequenos validando primeiras hipóteses."
                  rows={3}
                  maxLength={280}
                  className="resize-none"
                />
                <span className="self-end text-[10px] text-muted-foreground tabular-nums">
                  {descricao.length}/280
                </span>
              </div>
            )}
          </section>
        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => handleClose(false)}>
            Cancelar
          </Button>
          <Button size="sm" onClick={handleSubmit} disabled={!name.trim()}>
            {isEditMode ? 'Salvar' : 'Criar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Painel de detalhe do plano (read-only). Renderiza inline no layout
 * split-screen do PlansServicesPanel (50% direita). Substitui o antigo
 * PlanDetailModal — view por click em card agora atualiza o painel lateral
 * em vez de abrir modal.
 */
export function PlanDetailPanel({
  plan,
  onEdit,
  onDelete,
  onClose,
}: {
  plan: Plan;
  onEdit: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  return (
    <Card className="rounded-lg p-5 gap-6 bg-muted/10">
      {/* Header: título empilhado (label + nome, mesma hierarquia dos cards) + ações + close X */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col">
          <span className="text-[10px] font-medium tracking-wide text-muted-foreground">
            Plano
          </span>
          <span className="text-2xl font-semibold text-foreground leading-tight">
            {plan.title}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <IconButton label="Editar plano" size="sm" onClick={onEdit}>
            <Pencil />
          </IconButton>
          <IconButton
            label="Excluir plano"
            size="sm"
            onClick={onDelete}
            className="text-destructive hover:text-destructive hover:bg-destructive/10"
          >
            <Trash2 />
          </IconButton>
          <IconButton
            label="Fechar"
            size="sm"
            onClick={onClose}
            className="text-muted-foreground/60 hover:text-foreground"
          >
            <X />
          </IconButton>
        </div>
      </div>

      <div className="flex flex-col gap-5">
        {/* Descrição — pitch comercial do plano (opcional). Empty state
           discreto pra sinalizar que o admin ainda não preencheu. */}
        <section className="flex flex-col gap-2">
          <span className="text-sm text-secondary-foreground">Descrição</span>
          {plan.description ? (
            <p className="text-xs text-foreground/85 leading-relaxed whitespace-pre-wrap">
              {plan.description}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground/60 italic">
              Sem descrição definida.
            </p>
          )}
        </section>

        <Separator />

        {/* Capacidade */}
        <section className="flex flex-col gap-2">
          <span className="text-sm text-secondary-foreground">Capacidade</span>
          <dl className="grid grid-cols-[120px_1fr] gap-y-1.5 text-xs">
            <dt className="text-muted-foreground">Assentos</dt>
            <dd className="text-foreground font-medium tabular-nums">{plan.assentos}</dd>
            <dt className="text-muted-foreground">Tokens</dt>
            <dd className="text-foreground font-medium tabular-nums">{plan.tokens}M</dd>
            <dt className="text-muted-foreground">Storage</dt>
            <dd className="text-foreground font-medium tabular-nums">{plan.storage}GB</dd>
          </dl>
        </section>

        <Separator />

        {/* Preço */}
        <section className="flex flex-col gap-2">
          <span className="text-sm text-secondary-foreground">Preço</span>
          <dl className="grid grid-cols-[120px_1fr] gap-y-1.5 text-xs">
            <dt className="text-muted-foreground">Mensal</dt>
            <dd className="text-foreground font-medium tabular-nums">
              R$ {BRL_FORMAT.format(plan.monthlyPrice)}
            </dd>
            <dt className="text-muted-foreground">Anual</dt>
            <dd className="text-foreground font-medium tabular-nums">
              R$ {BRL_FORMAT.format(plan.yearlyPrice)}
            </dd>
          </dl>
        </section>
      </div>
    </Card>
  );
}

function PlanDetailEmptyState() {
  return (
    <Card className="rounded-lg p-8 gap-2 items-center justify-center text-center min-h-[280px] border-dashed bg-muted/10">
      <span className="text-sm text-muted-foreground">
        Selecione um plano para ver detalhes.
      </span>
    </Card>
  );
}

/**
 * @deprecated Substituído por PlanDetailPanel (split-screen). Mantido só pra
 * não quebrar imports legados durante a transição — remover quando confirmar
 * que nada mais usa.
 */
export function PlanDetailModal({
  open,
  onOpenChange,
  plan,
  onEdit,
  onDelete,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: Plan | null;
  onEdit: () => void;
  onDelete: () => void;
}) {
  if (!plan) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg gap-6">
        <DialogHeader>
          <DialogTitle>Plano {plan.title}</DialogTitle>
        </DialogHeader>
        <PlanDetailPanel
          plan={plan}
          onEdit={onEdit}
          onDelete={onDelete}
          onClose={() => onOpenChange(false)}
        />
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Confirmação destrutiva de exclusão de plano. Copy vem de
 * `COPY.destructive.deletePlan` — pergunta + consequência (clientes
 * perdem acesso) + irreversibilidade.
 */
export function DeletePlanConfirm({
  open,
  onOpenChange,
  planTitle,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  planTitle: string;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{COPY.destructive.deletePlan.title(planTitle)}</AlertDialogTitle>
          <AlertDialogDescription>
            {COPY.destructive.deletePlan.description}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            className={buttonVariants({ variant: 'destructive' })}
            onClick={onConfirm}
          >
            {COPY.destructive.deletePlan.confirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

interface PlansServicesPanelProps {
  plans: Plan[];
  billing: BillingSettings;
  selectedPlan: Plan | null;
  onCreatePlan: () => void;
  onSelectPlan: (plan: Plan | null) => void;
  onEditPlan: (plan: Plan) => void;
  onDeletePlan: (plan: Plan) => void;
}

export function PlansServicesPanel({
  plans,
  billing,
  selectedPlan,
  onCreatePlan,
  onSelectPlan,
  onEditPlan,
  onDeletePlan,
}: PlansServicesPanelProps) {
  return (
    <div className="flex flex-col">
      {/* CTA mobile-only (desktop usa PageHeader.actions). */}
      <div className="md:hidden flex items-center justify-end gap-2 mb-4">
        <PlansHomeActions onCreatePlan={onCreatePlan} />
      </div>

      {/* Split layout: 50% cards | 50% detalhe (xl+). Stack vertical em <xl
         (sidebar de settings já come parte do main → split só faz sentido
         em telas largas). */}
      <div className="flex flex-col xl:flex-row xl:gap-6">
        <div className="xl:w-1/2 xl:min-w-0">
          <PlansOverview
            plans={plans}
            billing={billing}
            selectedPlan={selectedPlan}
            onSelectPlan={onSelectPlan}
            onEditPlan={onEditPlan}
            onDeletePlan={onDeletePlan}
          />
        </div>
        <div className="xl:w-1/2 xl:min-w-0 mt-6 xl:mt-0">
          {selectedPlan ? (
            <PlanDetailPanel
              plan={selectedPlan}
              onEdit={() => onEditPlan(selectedPlan)}
              onDelete={() => onDeletePlan(selectedPlan)}
              onClose={() => onSelectPlan(null)}
            />
          ) : (
            <PlanDetailEmptyState />
          )}
        </div>
      </div>
    </div>
  );
}

function PlansOverview({
  plans,
  billing,
  selectedPlan,
  onSelectPlan,
  onEditPlan,
  onDeletePlan,
}: {
  plans: Plan[];
  billing: BillingSettings;
  selectedPlan: Plan | null;
  onSelectPlan: (plan: Plan | null) => void;
  onEditPlan: (plan: Plan) => void;
  onDeletePlan: (plan: Plan) => void;
}) {
  // Trial é apenas mais um card no grid — sem tratamento visual especial.
  // Reusa os dados do plano vigente (billing.trialPlanId) com title='Trial'
  // e descrição derivada de billing.trialDays. View/Edit/Delete seguem o
  // mesmo fluxo dos demais cards.
  const trialUnderlyingPlan = billing.trialEnabled
    ? plans.find((p) => p.id === billing.trialPlanId)
    : undefined;
  const trialCardPlan: Plan | undefined = trialUnderlyingPlan
    ? {
        ...trialUnderlyingPlan,
        title: 'Trial',
        description: `Período de teste ${billing.trialDays} dias.`,
        active: billing.trialEnabled,
      }
    : undefined;

  // Toggle: clicar no card já selecionado fecha o painel; clicar em outro
  // troca a seleção.
  const toggleSelect = (plan: Plan) => {
    if (selectedPlan?.id === plan.id && selectedPlan?.title === plan.title) {
      onSelectPlan(null);
    } else {
      onSelectPlan(plan);
    }
  };

  // Helper pra marcar visualmente o card selecionado. Compara id + title
  // pra distinguir o Trial (mesmo id que o plano subjacente, title diferente).
  const isSelected = (plan: Plan) =>
    !!selectedPlan &&
    selectedPlan.id === plan.id &&
    selectedPlan.title === plan.title;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      {trialCardPlan && (
        <PlanSummaryCard
          plan={trialCardPlan}
          selected={isSelected(trialCardPlan)}
          onView={() => toggleSelect(trialCardPlan)}
          onEdit={() => onEditPlan(trialCardPlan)}
          onDelete={() => onDeletePlan(trialCardPlan)}
        />
      )}
      {plans.map((plan) => (
        <PlanSummaryCard
          key={plan.id}
          plan={plan}
          selected={isSelected(plan)}
          onView={() => toggleSelect(plan)}
          onEdit={() => onEditPlan(plan)}
          onDelete={() => onDeletePlan(plan)}
        />
      ))}
    </div>
  );
}

function CardActionsMenu({
  onEdit,
  onDelete,
  editLabel,
}: {
  onEdit: () => void;
  onDelete?: () => void;
  editLabel: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Mais ações"
          // Evita propagar o click pro Card clicável atrás.
          onClick={(e) => e.stopPropagation()}
          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 transition-opacity"
        >
          <MoreVertical />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" size="xs">
        <DropdownMenuItem onClick={onEdit}>
          <Pencil className="mr-2 size-3.5" />
          {editLabel}
        </DropdownMenuItem>
        {onDelete && (
          <DropdownMenuItem onClick={onDelete} className="text-destructive focus:text-destructive">
            <Trash2 className="mr-2 size-3.5" />
            Excluir
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Descritivo curto exibido no card fechado. Por enquanto hardcoded por
// PlanId — quando o storage suportar `description`, vem de lá.
const PLAN_DESCRIPTIONS: Record<string, string> = {
  p: 'Entrada com recursos essenciais.',
  m: 'Equilibrado entre capacidade e custo.',
  g: 'Plano completo, sem limites.',
};

function PlanCardShell({
  title,
  description,
  assentos,
  active,
  selected = false,
  editLabel,
  onClick,
  onEdit,
  onDelete,
}: {
  title: string;
  description: string;
  assentos: number;
  active: boolean;
  /** Realça o card com border accent quando ele é o selecionado no
   *  painel lateral. */
  selected?: boolean;
  editLabel: string;
  onClick?: () => void;
  onEdit: () => void;
  onDelete?: () => void;
}) {
  const clickable = !!onClick;
  return (
    <Card
      onClick={onClick}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-pressed={clickable ? selected : undefined}
      className={cn(
        'group rounded-lg p-3 gap-2 transition-colors hover:bg-accent/10',
        clickable && 'cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        selected && 'border-primary/60 bg-accent/10',
        !active && 'opacity-60',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col">
          <span className="text-[10px] font-medium tracking-wide text-muted-foreground">
            Plano
          </span>
          <span className="text-2xl font-semibold text-foreground leading-tight">
            {title}
          </span>
        </div>
        <CardActionsMenu onEdit={onEdit} onDelete={onDelete} editLabel={editLabel} />
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-xs text-muted-foreground leading-snug line-clamp-2 min-h-[2lh]">
          {description}
        </p>
        <div className="flex items-center justify-end gap-1 text-muted-foreground">
          <UserRound className="size-3" />
          <span className="text-[10px] tabular-nums font-medium text-foreground">
            {assentos}
          </span>
        </div>
      </div>
    </Card>
  );
}

function PlanSummaryCard({
  plan,
  selected = false,
  onView,
  onEdit,
  onDelete,
}: {
  plan: Plan;
  selected?: boolean;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <PlanCardShell
      title={plan.title}
      description={plan.description ?? PLAN_DESCRIPTIONS[plan.id] ?? 'Plano customizado.'}
      assentos={plan.assentos}
      active={plan.active}
      selected={selected}
      editLabel="Editar plano"
      onClick={onView}
      onEdit={onEdit}
      onDelete={onDelete}
    />
  );
}

const BRL_FORMAT = new Intl.NumberFormat('pt-BR', { style: 'decimal', minimumFractionDigits: 0, maximumFractionDigits: 2 });

interface PriceFieldProps {
  label: string;
  value: number;
  parsePrice: (raw: string) => number | null;
  onParsedChange: (value: number | null) => void;
  /** Quando preenchido, renderiza um ⓘ ao lado do label com esse texto no tooltip. */
  info?: string | null;
  disabled?: boolean;
  /** Símbolo da moeda exibido como prefixo. Default 'R$'. */
  currencySymbol?: string;
}

function PriceField({
  label,
  value,
  parsePrice,
  onParsedChange,
  info,
  disabled,
  currencySymbol = 'R$',
}: PriceFieldProps) {
  const [draft, setDraft] = useState<string>(() => (value === 0 ? '0' : BRL_FORMAT.format(value)));

  // Sincroniza display quando o pai trocar o value (cancel, save).
  useEffect(() => {
    setDraft(value === 0 ? '0' : BRL_FORMAT.format(value));
  }, [value]);

  const commit = () => {
    const parsed = parsePrice(draft);
    if (parsed === null) {
      // input inválido — restaura display
      setDraft(value === 0 ? '0' : BRL_FORMAT.format(value));
      return;
    }
    onParsedChange(parsed);
    setDraft(parsed === 0 ? '0' : BRL_FORMAT.format(parsed));
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1">
        <span className="text-xs text-muted-foreground">{label}</span>
        {info && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={`Sobre ${label}`}
                className="text-muted-foreground/60 hover:text-muted-foreground transition-colors outline-none"
              >
                <Info className="size-3" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" className="max-w-[260px] text-xs">
              {info}
            </TooltipContent>
          </Tooltip>
        )}
      </div>
      <div className="relative">
        <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
          {currencySymbol}
        </span>
        <Input
          type="text"
          inputMode="decimal"
          value={draft}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          aria-label={label}
          className="h-8 w-28 pl-9 text-right tabular-nums"
        />
      </div>
    </div>
  );
}

interface LimitControlProps {
  config: LimitConfig;
  value: number;
  warning: string | null;
  onValueChange: (value: number) => void;
}

function LimitControl({ config, value, warning, onValueChange }: LimitControlProps) {
  const clamp = (n: number) => Math.min(config.max, Math.max(config.min, n));

  const handleInput = (raw: string) => {
    if (raw === '') {
      onValueChange(config.min);
      return;
    }
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) onValueChange(clamp(parsed));
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <span className="text-sm text-secondary-foreground w-20 shrink-0">
          {config.label}
        </span>
        <Slider
          value={[value]}
          min={config.min}
          max={config.max}
          step={config.step}
          onValueChange={(v) => onValueChange(v[0] ?? config.min)}
          aria-label={config.label}
          className="flex-1"
        />
        <Input
          type="number"
          value={value}
          min={config.min}
          max={config.max}
          step={config.step}
          onChange={(e) => handleInput(e.target.value)}
          aria-label={`${config.label} (valor)`}
          className="h-8 w-20 text-right tabular-nums shrink-0"
        />
        <span className="text-xs text-muted-foreground w-6 shrink-0">
          {config.unit}
        </span>
      </div>
      {warning && (
        <p className="text-xs text-muted-foreground">{warning}</p>
      )}
    </div>
  );
}
