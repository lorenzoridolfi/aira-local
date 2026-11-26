import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { SCENARIO_DEFAULTS } from '../scenario-defaults';

/**
 * Cruza `SCENARIO_DEFAULTS` (código) com `SCENARIO_CATALOG` (seed do banco).
 *
 * **Por que isto existe.** `GetMessageUseCase` busca PRIMEIRO a linha em
 * `email_scenarios` e só então cai no default (`get-message.usecase.ts:38-41`):
 * sem a linha, ele lança `ScenarioNotFoundError` mesmo com o conteúdo escrito no
 * código. O cenário existe "só no TypeScript" e o envio falha em silêncio, porque
 * quem chama embrulha o envio em try/catch e apenas audita.
 *
 * O catálogo é lido do ARQUIVO, não importado: `prisma/seed.ts` abre um `Pool` no
 * topo do módulo, e importá-lo num teste tentaria conectar no banco.
 */

const seedPath = path.resolve(__dirname, '../../../../prisma/seed.ts');

function idsDoCatalogo(): string[] {
  const seed = fs.readFileSync(seedPath, 'utf8');
  const inicio = seed.indexOf('const SCENARIO_CATALOG');
  const fim = seed.indexOf('\n];', inicio);
  expect(inicio, 'SCENARIO_CATALOG não encontrado em prisma/seed.ts').toBeGreaterThan(-1);
  return [...seed.slice(inicio, fim).matchAll(/id:\s*'([^']+)'/g)].map((m) => m[1]!);
}

/**
 * ⚠️ DÍVIDA PRÉ-EXISTENTE, não licença para novas.
 *
 * O catálogo grava `onboarding.invite.mjv-member` (hífen) e tanto
 * `SCENARIO_DEFAULTS` quanto `invite-customer-members.usecase.ts:304` pedem
 * `onboarding.invite.mjv_member` (sublinhado). Conferido contra o banco de dev em
 * 11/09/2026: só a linha com hífen existe. Efeito: o e-mail de convite a
 * consultor MJV NUNCA é enviado — a busca lança, o try/catch engole, e fica só a
 * auditoria "Falha no envio de convite MJV".
 *
 * Não foi corrigido aqui porque o ramo MJV está declarado intocável nesta entrega
 * (RN-CLA-022) e a correção muda comportamento. Está em Todos no STATE.md.
 */
const DIVERGENCIA_CONHECIDA = new Set(['onboarding.invite.mjv_member']);

describe('SCENARIO_DEFAULTS × SCENARIO_CATALOG', () => {
  it('todo cenário com conteúdo no código tem linha no catálogo do seed', () => {
    const catalogo = idsDoCatalogo();

    const semLinha = Object.keys(SCENARIO_DEFAULTS)
      .filter((id) => !catalogo.includes(id))
      .filter((id) => !DIVERGENCIA_CONHECIDA.has(id));

    expect(semLinha).toEqual([]);
  });

  it('a divergência conhecida ainda é exatamente uma — se virar duas, alguém repetiu o erro', () => {
    const catalogo = idsDoCatalogo();

    const todas = Object.keys(SCENARIO_DEFAULTS).filter((id) => !catalogo.includes(id));

    // Este caso é o oposto de uma exceção permanente: ele quebra tanto se alguém
    // CORRIGIR a dívida (aí é só apagar as duas linhas) quanto se alguém criar
    // outra. Nos dois casos alguém precisa olhar.
    expect(todas).toEqual([...DIVERGENCIA_CONHECIDA]);
  });

  it('o cenário de convite por link de aceite está nos dois lados', () => {
    expect(idsDoCatalogo()).toContain('onboarding.invite.accept');
    expect(SCENARIO_DEFAULTS['onboarding.invite.accept']).toBeDefined();
  });
});

describe('SCENARIO_DEFAULTS — onboarding.invite.accept', () => {
  const cenario = SCENARIO_DEFAULTS['onboarding.invite.accept']!;

  it.each(['pt-BR', 'en', 'es'] as const)('tem conteúdo em %s', (locale) => {
    const c = cenario[locale];
    expect(c).toBeDefined();
    expect(c.subject).toBeTruthy();
    expect(c.bodyHtml).toBeTruthy();
    expect(c.ctaLabel).toBeTruthy();
  });

  // `greeting` e `title` são slots da casca de e-mail: contam como parte do
  // conteúdo do cenário, então as variáveis podem viver neles.
  const textoCompleto = (locale: 'pt-BR' | 'en' | 'es') => {
    const c = cenario[locale];
    return `${c.subject}${c.greeting ?? ''}${c.title ?? ''}${c.bodyHtml}`;
  };

  it.each(['pt-BR', 'en', 'es'] as const)('%s usa as variáveis de contexto do convite', (locale) => {
    const texto = textoCompleto(locale);
    expect(texto).toContain('{{validade_dias}}');
    expect(texto).toContain('{{nome_cliente}}');
    expect(texto).toContain('{{nome_quem_convidou}}');
  });

  // `{{link_aceite}}` é o ÚNICO que diverge por locale, e a divergência é
  // intencional: pt-BR foi migrado para a casca, que recebe a URL por `ctaHref` e
  // já imprime o fallback "copie este link no navegador" abaixo do botão. Manter a
  // variável no corpo faria o convidado ler o mesmo fallback duas vezes.
  // `en`/`es` seguem no formato antigo, com o link inline — fora do escopo desta
  // entrega (o envio é pt-BR cravado em `send-invitation-email.service.ts`).
  it('pt-BR delega o link de aceite à casca; en/es ainda o carregam inline', () => {
    expect(textoCompleto('pt-BR')).not.toContain('{{link_aceite}}');
    expect(textoCompleto('en')).toContain('{{link_aceite}}');
    expect(textoCompleto('es')).toContain('{{link_aceite}}');
  });

  it.each(['pt-BR', 'en', 'es'] as const)(
    '%s NÃO usa nome do convidado, senha temporária nem link de redefinição',
    (locale) => {
      const texto = textoCompleto(locale);
      // {{nome_convidado}}: no convite não se sabe o nome (D7) — a pessoa o
      // informa na tela de aceite. Deixar a variável renderizaria vazio.
      expect(texto).not.toContain('{{nome_convidado}}');
      // As duas abaixo pertencem ao cenário antigo, de senha temporária. Se
      // aparecerem aqui, alguém copiou o template errado.
      expect(texto).not.toContain('{{senha_temporaria}}');
      expect(texto).not.toContain('{{link_redefinir_senha}}');
    },
  );

  it('não promete 30 minutos — a validade do link de aceite é de dias', () => {
    expect(cenario['pt-BR'].bodyHtml).not.toContain('30 minutos');
  });

  it('pt-BR preenche os slots da casca (greeting e title)', () => {
    // Sem nome no `greeting`: no convite não se sabe quem é o convidado (D7).
    expect(cenario['pt-BR'].greeting).toBe('Olá,');
    expect(cenario['pt-BR'].title).toBe('Você foi convidado para a {{nome_cliente}}');
  });

  it('pt-BR é FRAGMENTO — a casca é quem monta o documento', () => {
    const corpo = cenario['pt-BR'].bodyHtml;
    // Documento dentro de documento: se o corpo trouxer wrapper/layout próprio,
    // a casca o embrulharia de novo e o e-mail sairia quebrado.
    expect(corpo).not.toMatch(/<(div|html|body|table|head)\b/i);
    expect(corpo).not.toContain('style=');
    // `{{link_aceite}}` vira o href do CTA na casca — o corpo não repete o botão.
    expect(corpo).not.toMatch(/<a\b/i);
    expect(corpo).toMatch(/^(<p>.*?<\/p>){2}$/);
  });
});

describe('cenários antigos permanecem intocados (D8)', () => {
  it.each([
    'onboarding.invite.customer_member',
    'onboarding.invite.customer_admin',
  ])('%s segue baseado em senha temporária', (id) => {
    // São EDITÁVEIS pelo mjv-admin: linhas já customizadas no banco continuam
    // pedindo {{senha_temporaria}}. Reaproveitar um deles para o link de aceite
    // faria a variável renderizar vazio nessas linhas.
    const texto = SCENARIO_DEFAULTS[id]!['pt-BR'].bodyHtml;
    expect(texto).toContain('{{senha_temporaria}}');
    expect(texto).not.toContain('{{link_aceite}}');
  });
});
