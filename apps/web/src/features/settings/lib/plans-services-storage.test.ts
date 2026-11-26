// Rede de caracterização de `loadPlansServicesFromStorage`.
//
// A complexidade do arquivo está nos RAMOS de hidratação, não na leitura do
// localStorage: cada campo de `Plan`/`BillingSettings` tem um fallback próprio
// quando o valor salvo está ausente ou com tipo errado, e ainda existe o shape
// legacy (array cru de Plan) convivendo com o shape novo `{ plans, billing }`.
//
// Por isso os casos abaixo cobrem, para o mesmo dado de entrada:
//   (a) ausência total          → DEFAULT_STATE
//   (b) JSON corrompido         → DEFAULT_STATE (catch)
//   (c) shape legacy (array)    → planos hidratados + billing default
//   (d) shape novo (objeto)     → planos + billing hidratados
//   (e) tipo errado campo a campo → fallback para o default de cada campo
//
// Golden master via `toMatchInlineSnapshot()` porque a função é pura em relação
// ao conteúdo do storage: o snapshot fixa o objeto inteiro, então qualquer
// campo que mude de fallback durante a refatoração quebra o teste.

import { beforeEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_BILLING_SETTINGS,
  DEFAULT_PLANS,
  DEFAULT_STATE,
  PLANS_STORAGE_KEY,
  loadPlansServicesFromStorage,
} from './plans-services-storage';

function seed(raw: string) {
  window.localStorage.setItem(PLANS_STORAGE_KEY, raw);
}

function seedJson(value: unknown) {
  seed(JSON.stringify(value));
}

/** Plano salvo "completo", com todo campo divergente do default. */
const FULL_STORED_P = {
  id: 'p',
  title: 'Starter',
  description: 'Para começar',
  assentos: 3,
  tokens: 42,
  storage: 123,
  tools: {
    personas_sinteticas: false,
    pesquisa_quali: true,
    ai_squad: true,
    workspaces: true,
  },
  monthlyPrice: 9.9,
  yearlyPrice: 99,
  active: false,
};

beforeEach(() => {
  window.localStorage.clear();
});

describe('loadPlansServicesFromStorage — ausência e falha de parse', () => {
  it('sem nada salvo devolve o estado default', () => {
    expect(loadPlansServicesFromStorage()).toEqual(DEFAULT_STATE);
  });

  it('valor salvo vazio ("") cai no default sem tentar parsear', () => {
    seed('');
    expect(loadPlansServicesFromStorage()).toEqual(DEFAULT_STATE);
  });

  it('JSON corrompido cai no default (catch)', () => {
    seed('{ isso não é json');
    expect(loadPlansServicesFromStorage()).toEqual(DEFAULT_STATE);
  });

  it('JSON válido mas primitivo (número) cai no default', () => {
    seedJson(42);
    expect(loadPlansServicesFromStorage()).toEqual(DEFAULT_STATE);
  });

  it('JSON "null" cai no default', () => {
    seed('null');
    expect(loadPlansServicesFromStorage()).toEqual(DEFAULT_STATE);
  });
});

describe('loadPlansServicesFromStorage — shape legacy (array cru)', () => {
  it('array com tamanho diferente de 3 é descartado inteiro', () => {
    seedJson([FULL_STORED_P]);
    const state = loadPlansServicesFromStorage();
    expect(state.plans).toEqual(DEFAULT_PLANS);
    expect(state.billing).toEqual(DEFAULT_BILLING_SETTINGS);
  });

  it('array de 3 hidrata os planos e usa billing default', () => {
    seedJson([FULL_STORED_P, { id: 'm', title: 'Médio' }, { id: 'g' }]);
    const state = loadPlansServicesFromStorage();
    expect(state.billing).toEqual(DEFAULT_BILLING_SETTINGS);
    expect(state.plans).toMatchInlineSnapshot(`
      [
        {
          "active": false,
          "assentos": 3,
          "description": "Para começar",
          "id": "p",
          "monthlyPrice": 9.9,
          "storage": 123,
          "title": "Starter",
          "tokens": 42,
          "yearlyPrice": 99,
        },
        {
          "active": true,
          "assentos": 20,
          "description": undefined,
          "id": "m",
          "monthlyPrice": 149.9,
          "storage": 500,
          "title": "Médio",
          "tokens": 100,
          "yearlyPrice": 1499,
        },
        {
          "active": true,
          "assentos": 100,
          "description": undefined,
          "id": "g",
          "monthlyPrice": 499.9,
          "storage": 1500,
          "title": "G",
          "tokens": 500,
          "yearlyPrice": 4999,
        },
      ]
    `);
  });

  it('array de 3 sem nenhum id conhecido devolve os 3 planos base', () => {
    seedJson([{ id: 'x' }, { id: 'y' }, null]);
    expect(loadPlansServicesFromStorage().plans).toEqual(DEFAULT_PLANS);
  });
});

describe('loadPlansServicesFromStorage — shape novo { plans, billing }', () => {
  it('plans ausente cai nos planos default e billing é hidratado', () => {
    seedJson({ billing: { trialEnabled: false, trialDays: 30, trialPlanId: 'g' } });
    const state = loadPlansServicesFromStorage();
    expect(state.plans).toEqual(DEFAULT_PLANS);
    expect(state.billing).toEqual({
      trialEnabled: false,
      trialDays: 30,
      trialPlanId: 'g',
    });
  });

  it('billing ausente cai no billing default', () => {
    seedJson({ plans: DEFAULT_PLANS });
    expect(loadPlansServicesFromStorage().billing).toEqual(DEFAULT_BILLING_SETTINGS);
  });

  it('billing com tipos errados usa o default campo a campo', () => {
    seedJson({
      plans: [],
      billing: { trialEnabled: 'sim', trialDays: '30', trialPlanId: 'xpto' },
    });
    expect(loadPlansServicesFromStorage().billing).toEqual(DEFAULT_BILLING_SETTINGS);
  });

  it('billing primitivo (string) usa o default inteiro', () => {
    seedJson({ plans: [], billing: 'nada' });
    expect(loadPlansServicesFromStorage().billing).toEqual(DEFAULT_BILLING_SETTINGS);
  });

  it('trialPlanId aceita apenas p | m | g', () => {
    for (const id of ['p', 'm', 'g'] as const) {
      window.localStorage.clear();
      seedJson({ plans: [], billing: { trialPlanId: id } });
      expect(loadPlansServicesFromStorage().billing.trialPlanId).toBe(id);
    }
  });
});

describe('loadPlansServicesFromStorage — hidratação campo a campo do plano', () => {
  it('plano salvo com todos os campos válidos vence o default', () => {
    seedJson({ plans: [FULL_STORED_P, { id: 'm' }, { id: 'g' }] });
    expect(loadPlansServicesFromStorage().plans[0]).toMatchInlineSnapshot(`
      {
        "active": false,
        "assentos": 3,
        "description": "Para começar",
        "id": "p",
        "monthlyPrice": 9.9,
        "storage": 123,
        "title": "Starter",
        "tokens": 42,
        "yearlyPrice": 99,
      }
    `);
  });

  it('título vazio e descrição vazia caem no default do plano', () => {
    seedJson({ plans: [{ id: 'p', title: '', description: '' }, { id: 'm' }, { id: 'g' }] });
    const p = loadPlansServicesFromStorage().plans[0];
    expect(p.title).toBe('P');
    expect(p.description).toBeUndefined();
  });

  it('campos numéricos com tipo errado caem no default do plano', () => {
    seedJson({
      plans: [
        {
          id: 'p',
          title: 42,
          description: 7,
          assentos: '3',
          tokens: null,
          storage: [],
          monthlyPrice: 'grátis',
          yearlyPrice: {},
          active: 'sim',
        },
        { id: 'm' },
        { id: 'g' },
      ],
    });
    expect(loadPlansServicesFromStorage().plans[0]).toEqual(DEFAULT_PLANS[0]);
  });

  // O plano não tem ferramentas (spec `ferramentas-so-no-tenant`, FT-06): um
  // `tools` gravado no localStorage por uma versão antiga é descartado.
  it('tools gravado por versão antiga é descartado', () => {
    seedJson({
      plans: [
        { id: 'p', title: 'Com tools', tools: { personas_sinteticas: false, ai_squad: true } },
        { id: 'm' },
        { id: 'g' },
      ],
    });
    const plano = loadPlansServicesFromStorage().plans[0];
    expect(plano.title).toBe('Com tools');
    expect(plano).not.toHaveProperty('tools');
  });

  it('plano ausente na lista mantém o base (id não encontrado)', () => {
    seedJson({ plans: [{ id: 'p', title: 'Só o P' }, { id: 'zzz' }, { id: 'nada' }] });
    const plans = loadPlansServicesFromStorage().plans;
    expect(plans[0].title).toBe('Só o P');
    expect(plans[1]).toEqual(DEFAULT_PLANS[1]);
    expect(plans[2]).toEqual(DEFAULT_PLANS[2]);
  });

  it('item null no lugar do plano mantém o base', () => {
    seedJson({ plans: [null, { id: 'm' }, { id: 'g' }] });
    expect(loadPlansServicesFromStorage().plans[0]).toEqual(DEFAULT_PLANS[0]);
  });

  it('a ordem de saída é sempre p, m, g independente da ordem salva', () => {
    seedJson({ plans: [{ id: 'g' }, { id: 'p' }, { id: 'm' }] });
    expect(loadPlansServicesFromStorage().plans.map((p) => p.id)).toEqual(['p', 'm', 'g']);
  });

  it('golden master do estado completo hidratado', () => {
    seedJson({
      plans: [FULL_STORED_P, { id: 'm', title: 'Médio', tools: { workspaces: true } }, { id: 'g' }],
      billing: { trialEnabled: false, trialDays: 7, trialPlanId: 'm' },
    });
    expect(loadPlansServicesFromStorage()).toMatchInlineSnapshot(`
      {
        "billing": {
          "trialDays": 7,
          "trialEnabled": false,
          "trialPlanId": "m",
        },
        "plans": [
          {
            "active": false,
            "assentos": 3,
            "description": "Para começar",
            "id": "p",
            "monthlyPrice": 9.9,
            "storage": 123,
            "title": "Starter",
            "tokens": 42,
            "yearlyPrice": 99,
          },
          {
            "active": true,
            "assentos": 20,
            "description": undefined,
            "id": "m",
            "monthlyPrice": 149.9,
            "storage": 500,
            "title": "Médio",
            "tokens": 100,
            "yearlyPrice": 1499,
          },
          {
            "active": true,
            "assentos": 100,
            "description": undefined,
            "id": "g",
            "monthlyPrice": 499.9,
            "storage": 1500,
            "title": "G",
            "tokens": 500,
            "yearlyPrice": 4999,
          },
        ],
      }
    `);
  });
});
