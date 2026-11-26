import { Injectable, Logger, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env';
import { UploadUnauthorizedError } from '../../domain/errors';

@Injectable()
export class InternalAuthMiddleware implements NestMiddleware {
  private readonly logger = new Logger(InternalAuthMiddleware.name);

  use(req: Request, _res: Response, next: NextFunction): void {
    const token = req.header('x-internal-token');
    if (!token || token !== env.INTERNAL_UPLOAD_TOKEN) {
      this.logger.warn(
        `Security: invalid internal token on ${req.method} ${req.originalUrl} from ${req.ip}`,
      );
      throw new UploadUnauthorizedError('token interno inválido');
    }
    next();
  }
}
