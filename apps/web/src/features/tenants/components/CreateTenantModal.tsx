import { useState, useEffect, useMemo, type ReactNode } from 'react';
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
import { DatePicker } from '@aira/ui/components/date-picker';
import { Separator } from '@aira/ui/components/separator';
import { WelcomeEmailToggle } from './WelcomeEmailToggle';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@aira/ui/components/select';
import type { CreateTenantInput, Tenant, TenantAddress } from '../types';
import { UFS, maskCNPJ, maskPhone, maskCEP } from '../lib/masks';
import { usePlans } from '@/features/settings/hooks/use-plans';
import type { Plan, PlanId } from '@/features/settings/lib/plans-services-storage';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (input: CreateTenantInput) => Promise<Tenant>;
}

function RequiredLabel({ htmlFor, children }: { htmlFor: string; children: ReactNode }) {
  return (
    <Label htmlFor={htmlFor}>
      {children}
      <span className="text-destructive ml-0.5" aria-hidden="true">*</span>
    </Label>
  );
}

/* Segmentos sem ponto no domínio: elimina a ambiguidade que faz `.+@.+\..+`
   (e a família `[^\s@]+@[^\s@]+\.[^\s@]+`) retroceder em O(n²) — medido em
   ~15 s com 64k caracteres. Ver typescript:S5852. */
const EMAIL_RE = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

/* Seleção de plano — um `PlanId`, `'trial'` ou `'none'` (sentinelas). O plano
   é OPCIONAL: cliente sem plano nasce sem tool nenhuma (D-1) e recebe o plano
   depois, em Editar cliente. O Radix Select não aceita `value=""`, daí o
   sentinela `'none'` para "Sem plano". */
const NO_PLAN = 'none';
type PlanSelection = PlanId | 'trial' | typeof NO_PLAN;

/* Resync da seleção ao (re)abrir o modal: mantém a escolha atual se ela
   continuar válida no catálogo, senão cai no trial (quando disponível) ou
   no primeiro plano ativo. Pura e no escopo do módulo — o chamador garante
   `activePlans.length > 0`. */
function resolvePlanSelection(
  current: PlanSelection | null,
  activePlans: Plan[],
  trialAvailable: boolean,
): PlanSelection {
  if (current === NO_PLAN) return current;
  if (current === 'trial' && trialAvailable) return current;
  if (current && activePlans.some((p) => p.id === current)) return current;
  return trialAvailable ? 'trial' : activePlans[0].id;
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replaceAll(/\p{Diacritic}/gu, '')
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/(?:^-)|(?:-$)/g, '');
}

// Validações de campo em escopo de módulo. Ficam aqui, e não no corpo do
// componente, porque a complexidade cognitiva do `CreateTenantModal` é medida
// POR FUNÇÃO: cada `||`/`&&` fora de JSX no corpo dele conta, enquanto estas
// funções puras contam separadamente (1 a 2 pontos cada).
const isCnpjValid = (cnpjDigits: string): boolean =>
  cnpjDigits.length === 0 || cnpjDigits.length === 14;

const isPeriodValid = (indeterminate: boolean, start: string, end: string): boolean =>
  indeterminate || (end !== '' && end >= start);

const isAdminValid = (sendWelcome: boolean, name: string, email: string): boolean =>
  !sendWelcome || (name.trim() !== '' && EMAIL_RE.test(email));

export function CreateTenantModal({ open, onOpenChange, onCreate }: Props) {
  // Top-level. Assentos não aparecem no Create — todo tenant nasce com
  // SEATS_DEFAULT; MJV escala depois via Edit. Decisão de produto:
  // remove fricção do onboarding.
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [sendWelcome, setSendWelcome] = useState(true);

  // Planos disponíveis (ativos) + config de billing carregados da API.
  const { plans: allPlans, billing, ensureLoaded: ensurePlansLoaded } = usePlans();
  // Carrega o catálogo sob demanda ao abrir o modal (o provider não busca no
  // login). Idempotente — não refaz fetch se já carregado.
  useEffect(() => {
    if (open) ensurePlansLoaded();
  }, [open, ensurePlansLoaded]);
  const activePlans = useMemo<Plan[]>(() => allPlans.filter((p) => p.active), [allPlans]);
  // Plano subjacente do trial — só vale quando ativo + plano ainda existe ativo.
  const trialUnderlyingPlan = useMemo<Plan | undefined>(() => {
    if (!billing?.trialEnabled) return undefined;
    return activePlans.find((p) => p.id === billing.trialPlanId);
  }, [billing, activePlans]);
  const trialAvailable = !!trialUnderlyingPlan;

  // Seleção — resync ao abrir o modal pra cobrir mudanças no catálogo
  // entre aberturas. Ver `resolvePlanSelection` no topo do arquivo.
  const [planSelection, setPlanSelection] = useState<PlanSelection | null>(null);
  useEffect(() => {
    if (!open || activePlans.length === 0) return;
    setPlanSelection((current) => resolvePlanSelection(current, activePlans, trialAvailable));
  }, [open, activePlans, trialAvailable]);
  const isTrialSelected = planSelection === 'trial';
  const selectedPlan = isTrialSelected
    ? trialUnderlyingPlan
    : activePlans.find((p) => p.id === planSelection);

  // Período: Início e Fim (ISO 'YYYY-MM-DD'). Fim opcional — quando
  // `periodIndeterminate=true`, o input some e mandamos null pro backend.
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [periodStart, setPeriodStart] = useState(todayIso);
  const [periodEnd, setPeriodEnd] = useState('');
  const [periodIndeterminate, setPeriodIndeterminate] = useState(true);

  // Accordions opcionais
  const [identityOpen, setIdentityOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [addressOpen, setAddressOpen] = useState(false);

  const [legalName, setLegalName] = useState('');
  const [tradeName, setTradeName] = useState('');
  const [cnpj, setCnpj] = useState('');
  const [tenantEmail, setTenantEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [website, setWebsite] = useState('');
  const [address, setAddress] = useState<TenantAddress>({});

  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!slugTouched) setSlug(slugify(name));
  }, [name, slugTouched]);

  useEffect(() => {
    if (!open) {
      setName('');
      setSlug('');
      setSlugTouched(false);
      setAdminName('');
      setAdminEmail('');
      setSendWelcome(true);
      setPlanSelection(null);
      setPeriodStart(todayIso);
      setPeriodEnd('');
      setPeriodIndeterminate(true);
      setIdentityOpen(false);
      setContactOpen(false);
      setAddressOpen(false);
      setLegalName('');
      setTradeName('');
      setCnpj('');
      setTenantEmail('');
      setPhone('');
      setWebsite('');
      setAddress({});
      setSubmitting(false);
    }
  }, [open, todayIso]);

  const cnpjDigits = cnpj.replaceAll(/\D/g, '');
  const cnpjValid = isCnpjValid(cnpjDigits);
  const periodValid = isPeriodValid(periodIndeterminate, periodStart, periodEnd);
  const adminValid = isAdminValid(sendWelcome, adminName, adminEmail);

  const canSubmit =
    name.trim() !== '' &&
    slug.trim() !== '' &&
    adminValid &&
    cnpjValid &&
    periodStart !== '' &&
    periodValid &&
    !submitting;

  const fillTestData = () => {
    const n = 'Empresa Homolog';
    setName(n);
    setSlug(slugify(n));
    setSlugTouched(true);
    setAdminName('Admin Teste');
    setAdminEmail('admin@homolog.com.br');
    setSendWelcome(false);
    if (activePlans.length > 0) setPlanSelection(activePlans[0].id);
    setPeriodIndeterminate(true);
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
      // Plano opcional: sem plano, `plan_id` vai undefined e o provider não
      // chama a atribuição (`POST /admin/customers/:id/plan`).
      // TODO: período (start/end) ainda não vai pro backend — quando a
      // API tiver os campos, plugar `period_start`/`period_end` aqui.
      await onCreate({
        name: name.trim(),
        slug: slug.trim(),
        seats_limit: selectedPlan?.assentos ?? 1,
        plan_id: selectedPlan?.id,
        is_trial: isTrialSelected,
        first_admin_name: adminName.trim(),
        first_admin_email: adminEmail.trim(),
        send_welcome_email: sendWelcome,
        legal_name: legalName.trim() || undefined,
        trade_name: tradeName.trim() || undefined,
        cnpj: cnpj.trim() || undefined,
        email: tenantEmail.trim() || undefined,
        phone: phone.trim() || undefined,
        website: website.trim() || undefined,
        address: hasAddress ? trimmedAddress : undefined,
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
          <ResponsiveDialogTitle>Adicionar cliente</ResponsiveDialogTitle>
          <ResponsiveDialogDescription className="text-xs">
            Cadastre um novo cliente e envie convite ao primeiro admin.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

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

          {/* Nome em linha cheia. Assentos saíram do Create — nascem
              em SEATS_DEFAULT e escalam via Edit. */}
          <div className="flex flex-col gap-1.5">
            <RequiredLabel htmlFor="ct-name">Nome</RequiredLabel>
            <Input
              id="ct-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Itaú"
              autoFocus
            />
          </div>

          {/* Plano + Início + Fim — Plano ocupa o espaço fluído (1fr) pra
              caber "Nome · X assentos"; datas vão a 140px (cabe DD/MM/AAAA
              + ícone). Checkbox 'Indeterminado' alinhado ao container do Fim
              (col-start-3 em sm+). */}
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px_140px] gap-x-3 gap-y-2">
            <div className="flex flex-col gap-1.5 min-w-0">
              <Label htmlFor="ct-plan">Plano</Label>
              <Select
                value={planSelection ?? NO_PLAN}
                onValueChange={(v) => setPlanSelection(v as PlanSelection)}
              >
                <SelectTrigger id="ct-plan" className="w-full">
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
                    <SelectValue placeholder="Sem plano" />
                  )}
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_PLAN}>
                    <span className="text-muted-foreground">Sem plano</span>
                  </SelectItem>
                  {trialAvailable && billing && trialUnderlyingPlan && (
                    <SelectItem value="trial">
                      <div className="flex items-center justify-between gap-4 w-full min-w-[220px]">
                        <span className="font-medium truncate">Trial</span>
                        <span className="text-muted-foreground text-xs tabular-nums shrink-0">
                          {billing.trialDays} dias · {trialUnderlyingPlan.assentos} assentos
                        </span>
                      </div>
                    </SelectItem>
                  )}
                  {activePlans.map((plan) => (
                    <SelectItem key={plan.id} value={plan.id}>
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
            </div>
            <div className="flex flex-col gap-1.5">
              <RequiredLabel htmlFor="ct-period-start">Início</RequiredLabel>
              <DatePicker
                id="ct-period-start"
                value={periodStart}
                onChange={setPeriodStart}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ct-period-end">Fim</Label>
              <DatePicker
                id="ct-period-end"
                value={periodEnd}
                onChange={setPeriodEnd}
                disabled={periodIndeterminate}
                minIso={periodStart || undefined}
                placeholder={periodIndeterminate ? 'indeterminado' : '—'}
              />
            </div>
            <label className="sm:col-start-3 flex items-center gap-2 text-xs text-muted-foreground select-none">
              <Checkbox
                id="ct-period-indeterminate"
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

          {/* URL */}
          <div className="flex flex-col gap-1.5">
            <RequiredLabel htmlFor="ct-slug">URL</RequiredLabel>
            <Input
              id="ct-slug"
              value={slug}
              onChange={(e) => {
                setSlug(e.target.value);
                setSlugTouched(true);
              }}
              placeholder="itau"
            />
          </div>

          {/* Admin */}
          <div className="flex flex-col gap-1.5">
            {sendWelcome ? (
              <RequiredLabel htmlFor="ct-admin-name">Nome do admin</RequiredLabel>
            ) : (
              <Label htmlFor="ct-admin-name">Nome do admin</Label>
            )}
            <Input
              id="ct-admin-name"
              value={adminName}
              onChange={(e) => setAdminName(e.target.value)}
              placeholder="Ex.: Bruno Lima"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            {sendWelcome ? (
              <RequiredLabel htmlFor="ct-admin-email">Email do admin</RequiredLabel>
            ) : (
              <Label htmlFor="ct-admin-email">Email do admin</Label>
            )}
            <Input
              id="ct-admin-email"
              type="email"
              value={adminEmail}
              onChange={(e) => setAdminEmail(e.target.value)}
              placeholder="admin@cliente.com.br"
            />
          </div>

          <WelcomeEmailToggle
            id="ct-send-welcome"
            silent
            enabled={sendWelcome}
            onChange={setSendWelcome}
          />

          {/* Accordion: Identidade */}
          <section className="flex flex-col gap-3 pt-2">
            <button
              type="button"
              onClick={() => setIdentityOpen((v) => !v)}
              className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground/70 tracking-wide outline-none hover:text-foreground transition-colors w-fit"
            >
              {identityOpen ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
              Identidade
            </button>
            {identityOpen && (
              <div className="flex flex-col gap-3 animate-in fade-in slide-in-from-top-1 duration-200">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ct-legal">Razão social</Label>
                  <Input id="ct-legal" value={legalName} onChange={(e) => setLegalName(e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ct-trade">Nome fantasia</Label>
                  <Input id="ct-trade" value={tradeName} onChange={(e) => setTradeName(e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ct-cnpj">CNPJ</Label>
                  <Input
                    id="ct-cnpj"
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

          {/* Accordion: Contato */}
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
                  <Label htmlFor="ct-tenant-email">Email institucional</Label>
                  <Input
                    id="ct-tenant-email"
                    type="email"
                    value={tenantEmail}
                    onChange={(e) => setTenantEmail(e.target.value)}
                    placeholder="contato@cliente.com.br"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="ct-phone">Telefone</Label>
                    <Input
                      id="ct-phone"
                      value={phone}
                      onChange={(e) => setPhone(maskPhone(e.target.value))}
                      placeholder="(00) 00000-0000"
                      inputMode="tel"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="ct-website">Website</Label>
                    <Input
                      id="ct-website"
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

          {/* Accordion: Endereço */}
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
                    <Label htmlFor="ct-cep">CEP</Label>
                    <Input
                      id="ct-cep"
                      value={address.cep ?? ''}
                      onChange={(e) => setAddress((a) => ({ ...a, cep: maskCEP(e.target.value) }))}
                      placeholder="00000-000"
                      inputMode="numeric"
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ct-street">Logradouro</Label>
                  <Input
                    id="ct-street"
                    value={address.street ?? ''}
                    onChange={(e) => setAddress((a) => ({ ...a, street: e.target.value }))}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="ct-number">Número</Label>
                    <Input
                      id="ct-number"
                      value={address.number ?? ''}
                      onChange={(e) => setAddress((a) => ({ ...a, number: e.target.value }))}
                    />
                  </div>
                  <div className="sm:col-span-2 flex flex-col gap-1.5">
                    <Label htmlFor="ct-comp">Complemento</Label>
                    <Input
                      id="ct-comp"
                      value={address.complement ?? ''}
                      onChange={(e) => setAddress((a) => ({ ...a, complement: e.target.value }))}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="ct-district">Bairro</Label>
                    <Input
                      id="ct-district"
                      value={address.district ?? ''}
                      onChange={(e) => setAddress((a) => ({ ...a, district: e.target.value }))}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="ct-city">Cidade</Label>
                    <Input
                      id="ct-city"
                      value={address.city ?? ''}
                      onChange={(e) => setAddress((a) => ({ ...a, city: e.target.value }))}
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-1.5 sm:max-w-[120px]">
                  <Label htmlFor="ct-state">UF</Label>
                  <Select
                    value={address.state ?? ''}
                    onValueChange={(v) => setAddress((a) => ({ ...a, state: v }))}
                  >
                    <SelectTrigger id="ct-state">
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
              {submitting ? 'Criando...' : 'Adicionar cliente'}
            </Button>
          </div>
        </form>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

