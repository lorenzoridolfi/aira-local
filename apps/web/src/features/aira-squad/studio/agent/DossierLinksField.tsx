import { X } from "lucide-react";
import { Chip } from "@aira/ui/components/chip";
import { NativeSelect } from "@aira/ui/components/native-select";
import type { DossieDoAgenteV3 } from "../lib/agents-api";
import { comDossies, semDossie } from "../lib/agent-ficha-v3";

/**
 * Os dossiês que o agente abre (23/10). Até aqui o vínculo só se lia: a ficha mandava
 * `dossiers` de volta intacto (TD-5) e a lente prometia que o servidor tiraria os vínculos
 * da prosa, o que a v4 não faz.
 *
 * Edita a lista CRUA da API: vincular acrescenta o dossiê inteiro e desvincular tira a
 * entrada; um vínculo por fatias que fica viaja como veio, com os propósitos. Seleção por
 * lista, como as tensões: um slug digitado errado seria 422 no salvar.
 */
interface DossierLinksFieldProps {
  value: DossieDoAgenteV3[];
  /** O acervo de dossiês (`state.dossiers`), para o nome e para a lista de escolha. */
  dossiers: readonly { slug: string; name: string }[];
  /** Os dossiês citados na lente que ainda não estão vinculados: entram ao salvar. */
  daProsa: readonly string[];
  onChange: (value: DossieDoAgenteV3[]) => void;
}

export function DossierLinksField({ value, dossiers, daProsa, onChange }: DossierLinksFieldProps) {
  const nomePorSlug = new Map(dossiers.map((d) => [d.slug, d.name]));
  const vinculados = new Set(value.map((d) => d.dossier_slug));
  const disponiveis = dossiers.filter((d) => !vinculados.has(d.slug));
  const pendentes = daProsa.filter((slug) => !vinculados.has(slug));

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-1.5">
        {value.map((d) => {
          const nome = nomePorSlug.get(d.dossier_slug) ?? d.dossier_slug;
          const fatias = d.slices?.length ?? 0;
          return (
            <Chip key={d.dossier_slug} variant="outline" size="sm" className="gap-1.5">
              📚 {nome}
              {fatias > 0 && (
                <span className="text-muted-foreground">
                  · {fatias} {fatias === 1 ? "documento" : "documentos"}
                </span>
              )}
              <button
                type="button"
                aria-label={`Desvincular ${nome}`}
                onClick={() => onChange(semDossie(value, d.dossier_slug))}
                className="text-muted-foreground transition-colors hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            </Chip>
          );
        })}
        {pendentes.map((slug) => (
          <Chip key={`prosa-${slug}`} variant="muted" size="sm">
            📚 {nomePorSlug.get(slug) ?? slug} · da lente, entra ao salvar
          </Chip>
        ))}
        {value.length + pendentes.length === 0 && (
          <span className="text-xs text-muted-foreground">Nenhum dossiê vinculado.</span>
        )}
      </div>
      <NativeSelect
        aria-label="Vincular dossiê"
        value=""
        onChange={(e) => {
          if (e.target.value) onChange(comDossies(value, [e.target.value]));
        }}
        className="h-8 max-w-sm text-xs"
      >
        <option value="">Vincular dossiê…</option>
        {disponiveis.map((d) => (
          <option key={d.slug} value={d.slug}>
            {d.name}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}
