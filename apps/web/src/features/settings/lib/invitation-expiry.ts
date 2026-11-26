const UMA_HORA_MS = 3_600_000;
const UM_DIA_MS = 86_400_000;

/**
 * Validade restante de um convite, a partir do instante ISO de expiração.
 *
 * O backend manda `expiresAt` cru justamente para o cálculo acontecer aqui:
 * texto pronto vindo do servidor fixaria fuso e idioma, e congelaria a contagem
 * no instante da resposta — uma aba aberta a tarde inteira continuaria dizendo
 * "expira em 7 dias".
 *
 * Arredonda para BAIXO em dias: com 6 dias e meio restantes, "6 dias" está
 * certo e "7 dias" promete um dia que não existe. Abaixo de 24h a conta muda
 * para horas, porque é aí que a diferença importa para quem vai agir.
 *
 * `now` é injetável para o teste não depender do relógio.
 */
export function formatarValidadeRestante(
  expiresAt: string,
  now: Date = new Date(),
): string {
  const restante = new Date(expiresAt).getTime() - now.getTime();

  if (Number.isNaN(restante)) return '—';
  // A listagem do backend só devolve convites usáveis, mas a aba pode estar
  // aberta desde antes do vencimento. Dizer "expira em 0 dias" seria pior.
  if (restante <= 0) return 'expirado';

  if (restante < UMA_HORA_MS) return 'expira em menos de 1 hora';

  if (restante < UM_DIA_MS) {
    const horas = Math.floor(restante / UMA_HORA_MS);
    return horas === 1 ? 'expira em 1 hora' : `expira em ${horas} horas`;
  }

  const dias = Math.floor(restante / UM_DIA_MS);
  return dias === 1 ? 'expira em 1 dia' : `expira em ${dias} dias`;
}
