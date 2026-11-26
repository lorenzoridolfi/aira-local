/**
 * TenantCapacitySection — drill-in MJV→cliente: tetos de uso do tenant
 * (`Tenant.capacity_limits`), no accordion "Capacidade" do `OperationsPanel`.
 *
 * Cada teto só aparece com a funcionalidade dele ligada no `tools_enabled`:
 * Personas para grupos e personas por grupo; Pesquisa Quali para pesquisas (a
 * Quali do tenant vale sozinha, independente de Personas — mesma regra da
 * sessão). Sem nenhuma ligada, a seção não aparece.
 *
 * O save manda os TRÊS tetos, inclusive o de campo oculto: desligar uma
 * ferramenta não apaga o teto dela.
 */

import { useState } from 'react';
import { Button } from '@aira/ui/components/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@aira/ui/components/field';
import { Input } from '@aira/ui/components/input';
import { resolveToolsEnabled } from '../tools-meta';
import type { Tenant, TenantCapacityLimits, TenantToolsEnabled, TenantUpdate } from '../types';
import { SectionAccordion } from './OperationsPanel';

type CapacityKey = keyof TenantCapacityLimits;

interface CapacityFieldMeta {
  key: CapacityKey;
  label: string;
  hint: string;
  /** Liga o campo a partir das tools resolvidas do tenant. */
  visible: (tools: TenantToolsEnabled) => boolean;
}

const CAPACITY_FIELDS: readonly CapacityFieldMeta[] = [
  { key: 'personas_grupos_max', label: 'Grupos de persona', hint: 'Total no cliente', visible: (t) => t.personas_sinteticas },
  { key: 'personas_por_grupo_max', label: 'Personas por grupo', hint: 'Em cada grupo', visible: (t) => t.personas_sinteticas },
  { key: 'pesquisas_quali_max', label: 'Pesquisas quali', hint: 'Total no cliente', visible: (t) => t.pesquisa_quali !== false },
];

const MAX_LIMIT = 100_000;

const ILIMITADO: TenantCapacityLimits = {
  personas_grupos_max: null,
  personas_por_grupo_max: null,
  pesquisas_quali_max: null,
};

type Drafts = Partial<Record<CapacityKey, string>>;

const toText = (value: number | null | undefined) => (value == null ? '' : String(value));

/** Campo vazio = ilimitado. Inteiro de 1 a MAX_LIMIT; o resto é erro. */
function parseLimit(text: string): { value: number | null; error?: string } {
  const trimmed = text.trim();
  if (trimmed === '') return { value: null };
  if (!/^\d+$/.test(trimmed)) return { value: null, error: 'Use um número inteiro' };
  const value = Number(trimmed);
  if (value < 1) return { value: null, error: 'Use um valor maior que zero' };
  if (value > MAX_LIMIT) return { value: null, error: `Use no máximo ${MAX_LIMIT}` };
  return { value };
}

interface Props {
  tenant: Tenant;
  onUpdate: (patch: TenantUpdate) => Promise<unknown> | unknown;
}

export function TenantCapacitySection({ tenant, onUpdate }: Props) {
  const saved = { ...ILIMITADO, ...tenant.capacity_limits };
  const tools = resolveToolsEnabled(tenant.tools_enabled);
  const fields = CAPACITY_FIELDS.filter((f) => f.visible(tools));

  // Só as edições ficam em estado; o valor exibido é derivado do gravado.
  const [drafts, setDrafts] = useState<Drafts>({});
  const [saving, setSaving] = useState(false);

  if (fields.length === 0) return null;

  const textOf = (key: CapacityKey) => drafts[key] ?? toText(saved[key]);
  const parsed = Object.fromEntries(
    CAPACITY_FIELDS.map(({ key }) => [key, parseLimit(textOf(key))]),
  ) as Record<CapacityKey, ReturnType<typeof parseLimit>>;

  const hasError = fields.some(({ key }) => parsed[key].error);
  const dirty = CAPACITY_FIELDS.some(({ key }) => textOf(key).trim() !== toText(saved[key]));

  const handleSave = async () => {
    // Campo oculto com edição inválida (a tool desligou no meio) volta ao gravado.
    const valueOf = (key: CapacityKey) => (parsed[key].error ? saved[key] : parsed[key].value);
    const capacity_limits: TenantCapacityLimits = {
      personas_grupos_max: valueOf('personas_grupos_max'),
      personas_por_grupo_max: valueOf('personas_por_grupo_max'),
      pesquisas_quali_max: valueOf('pesquisas_quali_max'),
    };
    setSaving(true);
    try {
      await onUpdate({ capacity_limits });
      setDrafts({});
    } catch {
      /* erro já reportado pelo caller que persiste (toast do TenantsProvider) */
    } finally {
      setSaving(false);
    }
  };

  return (
    <SectionAccordion value="capacidade" title="Capacidade" subtitle="Limites de uso">
      <div className="flex flex-col gap-4 p-4">
        <p className="text-xs text-muted-foreground">
          Deixe vazio para não limitar. Por enquanto os limites ficam só
          registrados: as funcionalidades ainda não os aplicam.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {fields.map(({ key, label, hint }) => {
            const id = `tenant-capacity-${key}`;
            const error = parsed[key].error;
            return (
              <Field key={key}>
                <FieldLabel htmlFor={id}>{label}</FieldLabel>
                <Input
                  id={id}
                  inputMode="numeric"
                  placeholder="Ilimitado"
                  value={textOf(key)}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? `${id}-error` : `${id}-hint`}
                  onChange={(e) => setDrafts((prev) => ({ ...prev, [key]: e.target.value }))}
                />
                {error
                  ? <FieldError id={`${id}-error`}>{error}</FieldError>
                  : <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>}
              </Field>
            );
          })}
        </div>
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!dirty || saving}
            onClick={() => setDrafts({})}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!dirty || hasError || saving}
            onClick={() => { void handleSave(); }}
          >
            Salvar
          </Button>
        </div>
      </div>
    </SectionAccordion>
  );
}
