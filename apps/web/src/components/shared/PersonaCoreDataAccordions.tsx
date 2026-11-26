/**
 * PersonaCoreDataAccordions — os 3 accordions de dados "de ficha" da persona:
 * Comportamentais, Demográficos e Firmográficos (B2B).
 *
 * Comportamentais e Demográficos sempre renderizam (b2c e b2b); Firmográficos
 * só quando `user.b2b` está presente — em B2C o objeto fica ausente.
 * Comportamentais ainda gateiam por ter ao menos 1 atributo.
 *
 * Extraído de PersonaProfileSections para reuso na aba "Respostas individuais"
 * da research (RespostasView).
 */

import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@aira/ui/components/accordion";
import { Field } from "@/components/ProfileHelpers";
import type { PersonaProfile } from "@/features/users/types";

export function PersonaCoreDataAccordions({ user }: { user: PersonaProfile }) {
  return (
    <div className="flex flex-col gap-6">
      {/* ─── Dados comportamentais — grid 1 col (rótulo:valor). Só renderiza
            quando há atributos. ─── */}
      {(user.atributosComportamentais?.length ?? 0) > 0 && (
        <Accordion type="single" collapsible size="xs">
          <AccordionItem value="dados-comportamentais">
            <AccordionTrigger chevronPosition="left" variant="ghost">
              Dados comportamentais
            </AccordionTrigger>
            <AccordionContent>
              <div className="grid grid-cols-1 gap-y-3">
                {user.atributosComportamentais!.map((a) => (
                  <Field key={a.nome} label={a.nome} value={a.valor} />
                ))}
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      )}

      {/* ─── Dados demográficos — accordion ghost xs, chev à esquerda ─── */}
      <Accordion type="single" collapsible size="xs">
        <AccordionItem value="dados-demograficos">
          <AccordionTrigger chevronPosition="left" variant="ghost">
            Dados demográficos
          </AccordionTrigger>
          <AccordionContent>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-3">
              <Field label="Idade" value={`${user.idade} anos`} />
              <Field label="Educação" value={user.escolaridade} />
              <Field label="Gênero" value={user.sexo} />
              <Field label="Cargo" value={user.cargo} />
              <Field label="Cidade" value={user.cidade} />
              <Field label="Classe Social" value={user.classe} />
              <Field label="Bairro" value={user.bairro} />
              <Field label="Renda Familiar" value={user.rendaFamiliar} />
              <Field label="Ocupação" value={user.profissao} />
              <Field label="Filhos" value={user.filhos === 0 ? "Não" : `Sim (${user.filhos})`} />
              <Field label="Idade dos Filhos" value={user.idadeFilhos} />
              <Field label="Estado Civil" value={user.estadoCivil} />
              {user.atributosDemograficos?.map((a) => (
                <Field key={`demo-custom-${a.nome}`} label={a.nome} value={a.valor} />
              ))}
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      {/* ─── Dados firmográficos (B2B) — accordion ghost xs, chev à esquerda ─── */}
      {(user.b2b || (user.atributosFirmograficos?.length ?? 0) > 0) && (
        <Accordion type="single" collapsible size="xs">
          <AccordionItem value="dados-firmograficos">
            <AccordionTrigger chevronPosition="left" variant="ghost">
              Dados firmográficos
            </AccordionTrigger>
            <AccordionContent>
              <div className="grid grid-cols-1 gap-y-3">
                <Field label="Características da Empresa" value={user.b2b?.caracteristicasEmpresa} />
                <Field label="Responsabilidades Profissionais" value={user.b2b?.responsabilidadesProfissionais} />
                <Field label="Processo de Decisão" value={user.b2b?.processoDecisao} />
                <Field label="Exposição a Risco" value={user.b2b?.exposicaoRisco} />
                <Field label="Ambição e Evolução" value={user.b2b?.ambicaoEvolucao} />
                {user.atributosFirmograficos?.map((a) => (
                  <Field key={`firmo-custom-${a.nome}`} label={a.nome} value={a.valor} />
                ))}
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      )}
    </div>
  );
}
