import { DomainError } from '../errors/domain-error';

/**
 * UMA mensagem para as QUATRO causas: token inexistente, expirado, revogado e já
 * consumido (RN-CLA-019). É decisão explícita de não revelar em qual delas o
 * convidado caiu — saber que "existe mas já foi usado" é informação sobre a
 * organização que ele ainda não integra.
 *
 * Nem o status HTTP pode diferenciá-las: os quatro caminhos respondem 410 com
 * este mesmo corpo. Por isso a mensagem compensa sendo ACIONÁVEL — ela diz o que
 * fazer em seguida, e não o que houve.
 *
 * 410 e não 404: o recurso existiu e deixou de valer. 404 sugeriria URL errada e
 * levaria a pessoa a conferir o link em vez de pedir outro convite.
 */
export class InvitationInvalidError extends DomainError {
  readonly code = 'INVITATION_INVALID';
  readonly httpStatus = 410;
  constructor() {
    super(
      'Este convite não é mais válido. Solicite um novo convite ao administrador da sua organização.',
    );
  }
}

/**
 * O assento foi revalidado NO ACEITE e não havia (D11).
 *
 * Distinguível de propósito do erro acima: aqui o convite é legítimo e a pessoa
 * não fez nada errado — a organização ficou sem licença entre o convite e o
 * aceite. Ocultar isso deixaria o convidado tentando de novo contra uma parede.
 * A mensagem aponta para quem consegue resolver.
 */
export class InvitationSeatUnavailableError extends DomainError {
  readonly code = 'INVITATION_NO_SEAT';
  readonly httpStatus = 409;
  constructor() {
    super(
      'A sua organização está sem licenças disponíveis. Fale com o administrador dela para liberar uma.',
    );
  }
}

/** Política de senha do servidor — espelha `domain/shared/password-policy`. */
export class WeakPasswordError extends DomainError {
  readonly code = 'WEAK_PASSWORD';
  readonly httpStatus = 422;
  constructor() {
    super('A senha precisa ter ao menos 8 caracteres, com 1 letra maiúscula e 1 número.');
  }
}

/**
 * Rotas AUTENTICADAS de reenvio e revogação. Aqui não há motivo para ocultar: o
 * admin é dono do dado, e esconder o motivo só atrapalharia o diagnóstico dele.
 */
export class InvitationNotFoundError extends DomainError {
  readonly code = 'INVITATION_NOT_FOUND';
  readonly httpStatus = 404;
  constructor() {
    super('Convite não encontrado');
  }
}
