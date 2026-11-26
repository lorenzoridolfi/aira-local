import {
  CanActivate,
  Controller,
  ExecutionContext,
  HttpCode,
  Injectable,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { env } from '../../config/env';
import {
  BackfillTenantAdminsUseCase,
  type BackfillResult,
} from '../../application/customer/backfill-tenant-admins.usecase';

@Injectable()
class InternalTokenGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const token = req.header('x-internal-token');
    if (!token || token !== env.INTERNAL_UPLOAD_TOKEN) {
      throw new UnauthorizedException('token interno inválido');
    }
    return true;
  }
}

@Controller('internal/migrate')
@UseGuards(InternalTokenGuard)
export class InternalMigrateController {
  constructor(private readonly backfill: BackfillTenantAdminsUseCase) {}

  @Post('tenant-admins')
  @HttpCode(200)
  migrateTenantAdmins(): Promise<BackfillResult> {
    return this.backfill.execute();
  }
}
