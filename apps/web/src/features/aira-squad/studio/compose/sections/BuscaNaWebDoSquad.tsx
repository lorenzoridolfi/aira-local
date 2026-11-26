import { Globe } from "lucide-react";
import { Checkbox } from "@aira/ui/components/checkbox";
import { Label } from "@aira/ui/components/label";
import type { SquadSourcePolicy, StudioSquad } from "../../lib/studio-types";
import { LabelHint } from "./LabelHint";
import { ListaComAdicionar } from "./ListaComAdicionar";

/**
 * **Buscar na web** no nível do SQUAD (spec 2026-10-19 §10.4.1, linha "Construção do
 * squad: squad"): o padrão das fases novas e a política de fonte, no bloco 2 do plano,
 * abaixo das Regras do squad. São duas chaves do `squad.yaml`:
 *
 * - `leitura_padrao.web` (`webByDefault`): a fase criada no modal Adicionar fase, e a
 *   fase que o Sugerir squad propõe, nascem com o cartão da fase ligado. É **padrão
 *   para fase nova, não herança**: a fase copia o valor para o `inject.web` dela e
 *   segue sozinha, então desligar aqui não desliga fase nenhuma. A decisão entre as
 *   duas leituras estava com o dono do produto na spec; esta é a que o nome do cartão
 *   já dizia ("nas fases novas"), e a que não muda uma fase pelas costas.
 * - `politica_de_fonte` (`sourcePolicy`): os sites permitidos e se cada fonte cita a
 *   URL. Vale para TODA fase que busca, porque a lista de sites é do assunto do squad,
 *   não de uma fase: repeti-la fase a fase era o que a pessoa não queria fazer.
 *
 * A mesma lista de sites (`ListaDeSites`) serve à seção Diretrizes do CLIENTE
 * (`studio/client/BuscaNaWebDoCliente.tsx`, §10.4.4): lá são os sites de pesquisa do
 * cliente, que os squads novos dele copiam ao nascer.
 *
 * Sem a frase "O motor ainda não busca na web" sob o título (desde 21/10): o
 * cartão diz o que o squad faz, não o estado do motor.
 */

/** A fase nova deste squad nasce buscando na web? Ausente e `null` são "não". */
export function buscaNaWebPorPadrao(squad: Pick<StudioSquad, "webByDefault">): boolean {
  return squad.webByDefault === true;
}

/** A política de fonte, sempre na forma cheia: o resto do código não trata `null`. */
export function politicaDeFonte(squad: Pick<StudioSquad, "sourcePolicy">): SquadSourcePolicy {
  return {
    domains: squad.sourcePolicy?.domains ?? [],
    citeUrl: squad.sourcePolicy?.citeUrl === true,
  };
}

/** Há algo declarado? É o que decide se a chave sai no Code e se a ficha mostra a linha. */
export function temPoliticaDeFonte(politica: SquadSourcePolicy): boolean {
  return politica.domains.length > 0 || politica.citeUrl;
}

/** Liga ou desliga o padrão. Desligado grava `null`, que o Code não escreve. */
export function comBuscaNaWebPorPadrao(squad: StudioSquad, ligada: boolean): StudioSquad {
  return { ...squad, webByDefault: ligada ? true : null };
}

/** A política limpa: hosts normalizados, sem vazio nem repetição. */
export function politicaLimpa(politica: SquadSourcePolicy): SquadSourcePolicy {
  return {
    domains: [...new Set(politica.domains.map(normalizarDominio).filter((d) => d !== ""))],
    citeUrl: politica.citeUrl === true,
  };
}

/** Troca a política inteira; sem nada declarado grava `null`, que o Code não escreve. */
export function comPoliticaDeFonte(squad: StudioSquad, politica: SquadSourcePolicy): StudioSquad {
  const limpa = politicaLimpa(politica);
  return { ...squad, sourcePolicy: temPoliticaDeFonte(limpa) ? limpa : null };
}

/**
 * O host que a pessoa quis dizer: sem esquema, sem caminho, sem porta, minúsculo.
 * Colar `https://www.bcb.gov.br/estabilidadefinanceira` tem de virar `www.bcb.gov.br`
 * sem ela ter de editar o chip; o `www.` fica, porque é parte do host que ela deu.
 */
export function normalizarDominio(bruto: string): string {
  return bruto
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "");
}

/** Um host com ao menos um ponto, só letras, dígitos, hífen e ponto: `bcb.gov.br`. */
export function dominioValido(host: string): boolean {
  return /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) && !host.endsWith("-");
}

/** A frase do erro quando o que se digitou não é host. */
export const ERRO_DE_SITE = "Escreva só o endereço do site, como bcb.gov.br.";

/**
 * A lista de sites, um por linha, com o campo e o **Adicionar** das Regras do squad
 * (`ListaComAdicionar`, desde 21/10). O site vira host antes de entrar
 * (`normalizarDominio`), e o que não é host fica no campo com `ERRO_DE_SITE`.
 */
export function ListaDeSites({
  sites,
  onChange,
  rotuloDoCampo,
}: {
  sites: readonly string[];
  onChange: (sites: string[]) => void;
  rotuloDoCampo: string;
}) {
  return (
    <ListaComAdicionar
      itens={sites}
      onChange={onChange}
      rotuloDoCampo={rotuloDoCampo}
      placeholder="Ex.: bcb.gov.br"
      rotuloDoRemover={(site) => `Remover ${site}`}
      rotuloDoAdicionar="Adicionar site"
      normalizar={normalizarDominio}
      validar={(site) => (dominioValido(site) ? null : ERRO_DE_SITE)}
    />
  );
}

interface BuscaNaWebDoSquadProps {
  squad: StudioSquad;
  onChange: (updater: (atual: StudioSquad) => StudioSquad) => void;
}

/**
 * No bloco 2: os sites e a citação, sem interruptor. "Buscar na web nas fases novas"
 * saiu em 21/10, porque basta o campo para adicionar sites: quem decide se uma fase busca é a fase, e quem busca
 * nela é a linha da pessoa. `webByDefault` segue lido (o YAML pode trazê-lo), mas
 * nenhuma tela o escreve.
 */
export function BuscaNaWebDoSquad({ squad, onChange }: BuscaNaWebDoSquadProps) {
  const politica = politicaDeFonte(squad);
  return (
    <div className="grid gap-3">
      <div className="grid gap-1.5">
        <div className="flex items-center gap-1.5">
          <Label>Sites de pesquisa</Label>
          <LabelHint texto="As opções que cada agente pode marcar na busca da fase, além de qualquer fonte pública." />
        </div>
        <ListaDeSites
          sites={politica.domains}
          rotuloDoCampo="Novo site de pesquisa"
          onChange={(domains) => onChange((s) => comPoliticaDeFonte(s, { ...politicaDeFonte(s), domains }))}
        />
      </div>
      {/* O mesmo feitio de "Conferir as fontes das afirmações" do bloco 5. */}
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          size="sm"
          checked={politica.citeUrl}
          onCheckedChange={(v) =>
            onChange((s) => comPoliticaDeFonte(s, { ...politicaDeFonte(s), citeUrl: v === true }))
          }
        />
        Citar a URL de cada fonte no entregável
      </label>
    </div>
  );
}

/**
 * A mesma política, só leitura, para a ficha do squad (a do cliente): uma linha com
 * o globo, quantas fases buscam e os sites.
 * Sem fase que busca e sem política, nada: a linha existiria para dizer o vazio.
 */
export function FontesDaWeb({
  politica,
  fasesQueBuscam,
}: {
  politica: SquadSourcePolicy;
  fasesQueBuscam: number;
}) {
  if (fasesQueBuscam === 0 && !temPoliticaDeFonte(politica)) return null;
  const partes = [
    fasesQueBuscam === 0
      ? "Nenhuma fase busca na web"
      : `${fasesQueBuscam} ${fasesQueBuscam === 1 ? "fase busca" : "fases buscam"} na web`,
    politica.domains.length > 0 ? `Sites: ${politica.domains.join(", ")}` : "Qualquer site",
    politica.citeUrl ? "Cita a URL de cada fonte" : null,
  ].filter((p): p is string => p !== null);
  return (
    <p className="flex items-start gap-1.5 text-caption text-muted-foreground">
      <Globe aria-hidden className="mt-0.5 size-3 shrink-0 text-info" />
      <span>{partes.join(" · ")}</span>
    </p>
  );
}
