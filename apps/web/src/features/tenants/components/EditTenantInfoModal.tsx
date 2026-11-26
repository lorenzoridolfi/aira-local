import { useState, useEffect, useMemo } from 'react';
import { ChevronDown, ChevronRight, Wand2 } from 'lucide-react';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
} from '@/components/shared/responsive-modal';
import { Input } from '@aira/ui/components/input';
import { Button } from '@aira/ui/components/button';
import { Label } from '@aira/ui/components/label';
import { Checkbox } from '@aira/ui/components/checkbox';
import { Separator } from '@aira/ui/components/separator';
import { DatePicker } from '@aira/ui/components/date-picker';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@aira/ui/components/select';
// OptionCard/OptionCardGroup removidos — bloco de plano saiu da UI no MVP.
import type { Tenant, TenantAddress, TenantUpdate } from '../types';
import { UFS, maskCNPJ, maskPhone, maskCEP } from '../lib/masks';
import { usePlans } from '@/features/settings/hooks/use-plans';
import type { Plan, PlanId } from '@/features/settings/lib/plans-services-storage';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenant: Tenant;
  onSave: (patch: TenantUpdate) => Promise<unknown> | unknown;
}

export function EditTenantInfoModal({ open, onOpenChange, tenant, onSave }: Props) {
  const [name, setName] = useState(tenant.name);
  const [legalName, setLegalName] = useState(tenant.legal_name ?? '');
  const [tradeName, setTradeName] = useState(tenant.trade_name ?? '');
  const [cnpj, setCnpj] = useState(tenant.cnpj ?? '');
  const [email, setEmail] = useState(tenant.email ?? '');
  const [phone, setPhone] = useState(tenant.phone ?? '');
  const [website, setWebsite] = useState(tenant.website ?? '');
  const [address, setAddress] = useState<TenantAddress>(tenant.address ?? {});
  const [firstAdminName, setFirstAdminName] = useState(tenant.firstAdminName ?? '');
  const [firstAdminEmail, setFirstAdminEmail] = useState(tenant.firstAdminEmail ?? '');
  const [adminOpen, setAdminOpen] = useState(false);
  const [identidadeOpen, setIdentidadeOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [addressOpen, setAddressOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Planos ativos + config de billing carregados do contexto PlansProvider.
  const { plans: allPlans, billing, ensureLoaded: ensurePlansLoaded } = usePlans();
  // Carrega o catálogo sob demanda ao abrir o modal (o provider não busca no
  // login). Idempotente — não refaz fetch se já carregado.
  useEffect(() => {
    if (open) ensurePlansLoaded();
  }, [open, ensurePlansLoaded]);
  const activePlans = useMemo<Plan[]>(() => allPlans.filter((p) => p.active), [allPlans]);
  const trialUnderlyingPlan = useMemo<Plan | undefined>(() => {
    if (!billing?.trialEnabled) return undefined;
    return activePlans.find((p) => p.id === billing.trialPlanId);
  }, [billing, activePlans]);
  const trialAvailable = !!trialUnderlyingPlan;

  // Seleção — pode ser um `PlanId` ou `'trial'` (sentinela). Inicializa
  // a partir do estado atual do tenant: status='trial' vira `'trial'`;
  // caso contrário, o `plan_id` contratado.
  type PlanSelection = PlanId | 'trial';
  const [planSelection, setPlanSelection] = useState<PlanSelection | null>(null);
  useEffect(() => {
    if (!open || activePlans.length === 0) return;
    if (tenant.status === 'trial' && trialAvailable) {
      setPlanSelection('trial');
    } else {
      setPlanSelection(tenant.plan_id ?? activePlans[0].id);
    }
  }, [open, tenant.status, tenant.plan_id, activePlans, trialAvailable]);
  const isTrialSelected = planSelection === 'trial';
  const selectedPlan = isTrialSelected
    ? trialUnderlyingPlan
    : activePlans.find((p) => p.id === planSelection);

  // Seats efetivos do plano selecionado — usado pra validação e pra
  // sinalizar quando um plano não cabe no tenant atual (assentos < em uso).
  const seatsFromPlan = selectedPlan?.assentos ?? tenant.seats_limit;

  // Período: campos locais (UI-only no MVP — backend não tem start/end).
  // Default: indeterminado=true; se o tenant tiver dados de período no
  // futuro, plugar aqui.
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [periodStart, setPeriodStart] = useState(todayIso);
  const [periodEnd, setPeriodEnd] = useState('');
  const [periodIndeterminate, setPeriodIndeterminate] = useState(true);

  useEffect(() => {
    if (open) {
      setName(tenant.name);
      setLegalName(tenant.legal_name ?? '');
      setTradeName(tenant.trade_name ?? '');
      setCnpj(tenant.cnpj ?? '');
      setEmail(tenant.email ?? '');
      setPhone(tenant.phone ?? '');
      setWebsite(tenant.website ?? '');
      setAddress(tenant.address ?? {});
      setPeriodStart(todayIso);
      setPeriodEnd('');
      setPeriodIndeterminate(true);
      setFirstAdminName(tenant.firstAdminName ?? '');
      setFirstAdminEmail(tenant.firstAdminEmail ?? '');
      setAdminOpen(false);
      setIdentidadeOpen(false);
      setContactOpen(false);
      setAddressOpen(false);
    }
  }, [open, tenant, todayIso]);

  const cnpjDigits = cnpj.replaceAll(/\D/g, '');
  const cnpjValid = cnpjDigits.length === 0 || cnpjDigits.length === 14;
  const periodValid =
    periodIndeterminate || (periodEnd !== '' && periodEnd >= periodStart);
  // Hard min: o plano selecionado não pode ter menos assentos do que já
  // está em uso (per types.ts:29).
  const seatsFit = seatsFromPlan >= tenant.member_count;
  const canSubmit =
    name.trim() !== '' &&
    cnpjValid &&
    selectedPlan !== undefined &&
    seatsFit &&
    periodValid &&
    !submitting;

  const fillTestData = () => {
    setName(tenant.name || 'Empresa Homolog');
    setLegalName('Empresa Homolog S.A.');
    setTradeName('Homolog Corp');
    setCnpj(maskCNPJ('12345678000190'));
    setEmail('contato@homolog.com.br');
    setPhone(maskPhone('11999998888'));
    setWebsite('https://homolog.com.br');
    setAddress({
      cep: maskCEP('01310100'),
      street: 'Av. Paulista',
      number: '1000',
      complement: 'Sala 42',
      district: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
    });
    setFirstAdminName('Admin Teste');
    setFirstAdminEmail('admin@homolog.com.br');
    setPeriodIndeterminate(true);
    if (activePlans.length > 0) setPlanSelection(activePlans[0].id);
    setAdminOpen(true);
    setIdentidadeOpen(true);
    setContactOpen(true);
    setAddressOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const trimmedAddress: TenantAddress = {
        cep: address.cep?.trim() || undefined,
        street: address.street?.trim() || undefined,
        number: address.number?.trim() || undefined,
        complement: address.complement?.trim() || undefined,
        district: address.district?.trim() || undefined,
        city: address.city?.trim() || undefined,
        state: address.state?.trim() || undefined,
      };
      const hasAddress = Object.values(trimmedAddress).some((v) => v !== undefined);
      // Status segue a seleção: trial vs ativo. Preserva 'pausado' (nunca
      // mudamos pausado a partir desse modal — vive no TenantStatusActions).
      // Plan_id: se trial selecionado, mantém o contrato atual (post-trial);
      // caso contrário, atualiza pro plano escolhido.
      // TODO: período (start/end) ainda não vai pro backend — quando a API
      // tiver os campos, plugar `period_start`/`period_end` aqui.
      const statusDaSelecao = isTrialSelected ? 'trial' : 'ativo';
      const nextStatus = tenant.status === 'pausado' ? tenant.status : statusDaSelecao;
      const nextPlanId: PlanId = isTrialSelected
        ? tenant.plan_id ?? activePlans[0]?.id ?? 'p'
        : (planSelection as PlanId);
      await onSave({
        name: name.trim(),
        seats_limit: seatsFromPlan,
        plan_id: nextPlanId,
        status: nextStatus,
        legal_name: legalName.trim() || undefined,
        trade_name: tradeName.trim() || undefined,
        cnpj: cnpj.trim() || undefined,
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        website: website.trim() || undefined,
        address: hasAddress ? trimmedAddress : undefined,
        firstAdminName: firstAdminName.trim() || undefined,
        firstAdminEmail: firstAdminEmail.trim() || undefined,
      });
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent className="sm:max-w-[560px] max-h-[90vh] overflow-y-auto">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Dados de {tenant.name}</ResponsiveDialogTitle>
          <ResponsiveDialogDescription className="text-xs">
            Atualize os dados do cliente.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        {/* Layout espelha o CreateTenantModal — Nome linha cheia, cards de
            plano abaixo. Assentos saíram daqui (escalam via outro fluxo).
            Edição é "create preenchido" sem URL/admin/welcome. */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-4 px-4 pb-4 sm:px-0 sm:pb-0">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={fillTestData}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors outline-none"
            >
              <Wand2 className="size-3" />
              Preencher dados de teste
            </button>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="tenant-info-name">Nome</Label>
            <Input
              id="tenant-info-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Itaú"
            />
          </div>

          {/* Plano + Início + Fim — Plano ocupa o espaço fluído (1fr) pra
              caber "Nome · X assentos"; datas vão a 140px. Checkbox
              'Indeterminado' alinhado ao container do Fim (col-start-3
              em sm+). */}
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px_140px] gap-x-3 gap-y-2">
            <div className="flex flex-col gap-1.5 min-w-0">
              <Label htmlFor="tenant-info-plan">Plano</Label>
              <Select
                value={planSelection ?? ''}
                onValueChange={(v) => setPlanSelection(v as PlanSelection)}
                disabled={activePlans.length === 0}
              >
                <SelectTrigger id="tenant-info-plan" className="w-full">
                  {selectedPlan ? (
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="font-medium truncate">
                        {isTrialSelected ? 'Trial' : selectedPlan.title}
                      </span>
                      <span className="text-muted-foreground text-xs tabular-nums shrink-0">
                        · {isTrialSelected
                          ? `${billing?.trialDays ?? 0} dias`
                          : `${selectedPlan.assentos} assentos`}
                      </span>
                    </span>
                  ) : (
                    <SelectValue placeholder="Selecione um plano" />
                  )}
                </SelectTrigger>
                <SelectContent>
                  {trialAvailable && billing && trialUnderlyingPlan && (
                    <SelectItem
                      value="trial"
                      disabled={trialUnderlyingPlan.assentos < tenant.member_count}
                    >
                      <div className="flex items-center justify-between gap-4 w-full min-w-[220px]">
                        <span className="font-medium truncate">Trial</span>
                        <span className="text-muted-foreground text-xs tabular-nums shrink-0">
                          {billing.trialDays} dias · {trialUnderlyingPlan.assentos} assentos
                        </span>
                      </div>
                    </SelectItem>
                  )}
                  {activePlans.map((plan) => (
                    <SelectItem
                      key={plan.id}
                      value={plan.id}
                      disabled={plan.assentos < tenant.member_count}
                    >
                      <div className="flex items-center justify-between gap-4 w-full min-w-[220px]">
                        <span className="font-medium truncate">{plan.title}</span>
                        <span className="text-muted-foreground text-xs tabular-nums shrink-0">
                          {plan.assentos} assentos
                        </span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!seatsFit && selectedPlan && (
                <span className="text-[10px] text-destructive">
                  {seatsFromPlan} assentos &lt; {tenant.member_count} em uso.
                </span>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tenant-info-period-start">Início</Label>
              <DatePicker
                id="tenant-info-period-start"
                value={periodStart}
                onChange={setPeriodStart}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tenant-info-period-end">Fim</Label>
              <DatePicker
                id="tenant-info-period-end"
                value={periodEnd}
                onChange={setPeriodEnd}
                disabled={periodIndeterminate}
                minIso={periodStart || undefined}
                placeholder={periodIndeterminate ? 'indeterminado' : '—'}
              />
            </div>
            <label className="sm:col-start-3 flex items-center gap-2 text-xs text-muted-foreground select-none">
              <Checkbox
                id="tenant-info-period-indeterminate"
                checked={periodIndeterminate}
                onCheckedChange={(v) => {
                  const next = v === true;
                  setPeriodIndeterminate(next);
                  if (next) setPeriodEnd('');
                }}
              />
              Indeterminado
            </label>
          </div>

          <Separator />

          {/* Admin responsável (collapsible) — snapshot do primeiro admin
              cadastrado no Create; editável aqui. Refletido em
              tenant.firstAdminName/firstAdminEmail. */}
          <section className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => setAdminOpen((v) => !v)}
              className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground/70 tracking-wide outline-none hover:text-foreground transition-colors w-fit"
            >
              {adminOpen ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
              Admin responsável
            </button>
            {adminOpen && (
              <div className="flex flex-col gap-3 animate-in fade-in slide-in-from-top-1 duration-200">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="tenant-info-admin-name">Nome</Label>
                  <Input
                    id="tenant-info-admin-name"
                    value={firstAdminName}
                    onChange={(e) => setFirstAdminName(e.target.value)}
                    placeholder="Ex.: Bruno Lima"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="tenant-info-admin-email">Email</Label>
                  <Input
                    id="tenant-info-admin-email"
                    type="email"
                    value={firstAdminEmail}
                    onChange={(e) => setFirstAdminEmail(e.target.value)}
                    placeholder="admin@cliente.com.br"
                  />
                </div>
              </div>
            )}
          </section>

          {/* Identidade (collapsible) */}
          <section className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => setIdentidadeOpen((v) => !v)}
              className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground/70 tracking-wide outline-none hover:text-foreground transition-colors w-fit"
            >
              {identidadeOpen ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
              Identidade
            </button>
            {identidadeOpen && (
              <div className="flex flex-col gap-3 animate-in fade-in slide-in-from-top-1 duration-200">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="tenant-info-legal">Razão social</Label>
                  <Input
                    id="tenant-info-legal"
                    value={legalName}
                    onChange={(e) => setLegalName(e.target.value)}
                    placeholder="Ex.: Itaú Unibanco S.A."
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="tenant-info-trade">Nome fantasia</Label>
                  <Input
                    id="tenant-info-trade"
                    value={tradeName}
                    onChange={(e) => setTradeName(e.target.value)}
                    placeholder="Ex.: Itaú"
                  />
                </div>
                <div className="flex flex-col gap-1.5 sm:max-w-[280px]">
                  <Label htmlFor="tenant-info-cnpj">CNPJ</Label>
                  <Input
                    id="tenant-info-cnpj"
                    value={cnpj}
                    onChange={(e) => setCnpj(maskCNPJ(e.target.value))}
                    placeholder="00.000.000/0000-00"
                    inputMode="numeric"
                  />
                  {!cnpjValid && (
                    <span className="text-[10px] text-destructive">CNPJ deve ter 14 dígitos.</span>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Contato (collapsible) */}
          <section className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => setContactOpen((v) => !v)}
              className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground/70 tracking-wide outline-none hover:text-foreground transition-colors w-fit"
            >
              {contactOpen ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
              Contato
            </button>
            {contactOpen && (
              <div className="flex flex-col gap-3 animate-in fade-in slide-in-from-top-1 duration-200">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="tenant-info-email">Email institucional</Label>
                  <Input
                    id="tenant-info-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="contato@cliente.com.br"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="tenant-info-phone">Telefone</Label>
                    <Input
                      id="tenant-info-phone"
                      value={phone}
                      onChange={(e) => setPhone(maskPhone(e.target.value))}
                      placeholder="(00) 00000-0000"
                      inputMode="tel"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="tenant-info-website">Website</Label>
                    <Input
                      id="tenant-info-website"
                      type="url"
                      value={website}
                      onChange={(e) => setWebsite(e.target.value)}
                      placeholder="https://cliente.com.br"
                    />
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Endereço (collapsible) */}
          <section className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => setAddressOpen((v) => !v)}
              className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground/70 tracking-wide outline-none hover:text-foreground transition-colors w-fit"
            >
              {addressOpen ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
              Endereço
            </button>
            {addressOpen && (
              <div className="flex flex-col gap-3 animate-in fade-in slide-in-from-top-1 duration-200">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="tenant-addr-cep">CEP</Label>
                    <Input
                      id="tenant-addr-cep"
                      value={address.cep ?? ''}
                      onChange={(e) => setAddress((a) => ({ ...a, cep: maskCEP(e.target.value) }))}
                      placeholder="00000-000"
                      inputMode="numeric"
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="tenant-addr-street">Logradouro</Label>
                  <Input
                    id="tenant-addr-street"
                    value={address.street ?? ''}
                    onChange={(e) => setAddress((a) => ({ ...a, street: e.target.value }))}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="tenant-addr-number">Número</Label>
                    <Input
                      id="tenant-addr-number"
                      value={address.number ?? ''}
                      onChange={(e) => setAddress((a) => ({ ...a, number: e.target.value }))}
                    />
                  </div>
                  <div className="sm:col-span-2 flex flex-col gap-1.5">
                    <Label htmlFor="tenant-addr-comp">Complemento</Label>
                    <Input
                      id="tenant-addr-comp"
                      value={address.complement ?? ''}
                      onChange={(e) => setAddress((a) => ({ ...a, complement: e.target.value }))}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="tenant-addr-district">Bairro</Label>
                    <Input
                      id="tenant-addr-district"
                      value={address.district ?? ''}
                      onChange={(e) => setAddress((a) => ({ ...a, district: e.target.value }))}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="tenant-addr-city">Cidade</Label>
                    <Input
                      id="tenant-addr-city"
                      value={address.city ?? ''}
                      onChange={(e) => setAddress((a) => ({ ...a, city: e.target.value }))}
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-1.5 sm:max-w-[120px]">
                  <Label htmlFor="tenant-addr-state">UF</Label>
                  <Select
                    value={address.state ?? ''}
                    onValueChange={(v) => setAddress((a) => ({ ...a, state: v }))}
                  >
                    <SelectTrigger id="tenant-addr-state">
                      <SelectValue placeholder="UF" />
                    </SelectTrigger>
                    <SelectContent>
                      {UFS.map((uf) => (
                        <SelectItem key={uf} value={uf}>{uf}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}
          </section>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {submitting ? 'Salvando...' : 'Salvar'}
            </Button>
          </div>
        </form>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
