import { SetMetadata } from '@nestjs/common';

/**
 * Chave de metadado que marca uma rota como pública (sem autenticação).
 * O `JwtAuthGuard` consulta essa chave via `Reflector` e libera a rota.
 */
export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Marca um handler ou controller como público: o `JwtAuthGuard` ignora a
 * validação de token para rotas anotadas com `@Public()`.
 */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);
