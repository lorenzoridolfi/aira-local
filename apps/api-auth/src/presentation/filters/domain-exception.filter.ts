import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';
import { DomainError } from '../../domain/errors';

interface HttpResponse {
  status: (code: number) => { json: (body: unknown) => void };
}

@Catch(DomainError)
export class DomainExceptionFilter implements ExceptionFilter {
  catch(exception: DomainError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<HttpResponse>();
    response.status(exception.httpStatus).json({
      code: exception.code,
      message: exception.message,
    });
  }
}
