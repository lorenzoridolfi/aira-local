import { describe, it, expect } from 'vitest';
import { ApiError } from '@/lib/api';
import { lerLimiteCapacidade } from './limite-capacidade';

const corpo = (detail: unknown) => JSON.stringify({ detail });

describe('lerLimiteCapacidade', () => {
  it('devolve a mensagem do 422 de limite de capacidade', () => {
    const err = new ApiError(422, corpo({
      code: 'limite_capacidade',
      message: 'Este cliente atingiu o limite de 2 grupos de persona.',
      recurso: 'personas_grupos',
      limite: 2,
      em_uso: 2,
    }));
    expect(lerLimiteCapacidade(err)).toBe('Este cliente atingiu o limite de 2 grupos de persona.');
  });

  it.each([
    ['outro status', new ApiError(400, corpo({ code: 'limite_capacidade', message: 'x' }))],
    ['422 de outra regra', new ApiError(422, corpo('RegraDominio: tipo inválido'))],
    ['422 sem code', new ApiError(422, corpo({ message: 'x' }))],
    ['corpo que não é JSON', new ApiError(422, 'Unprocessable Entity')],
    ['mensagem vazia', new ApiError(422, corpo({ code: 'limite_capacidade', message: '' }))],
    ['erro que não é ApiError', new Error(corpo({ code: 'limite_capacidade', message: 'x' }))],
    ['valor qualquer', 'boom'],
  ])('%s devolve null', (_caso, err) => {
    expect(lerLimiteCapacidade(err)).toBeNull();
  });
});
