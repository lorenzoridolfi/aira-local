import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { RolesGuard, Roles } from '../../common/guards/roles.guard';
import { ValidationError } from '../../domain/errors';
import {
  ListScenariosUseCase,
  CreateScenarioUseCase,
  UpdateScenarioUseCase,
  DeleteScenarioUseCase,
  GetMessageUseCase,
  UpsertMessageUseCase,
  ResetMessageUseCase,
} from '../../application/email-template';
import { CreateScenarioSchema } from './dto/create-scenario.dto';
import { UpdateScenarioSchema } from './dto/update-scenario.dto';
import { UpsertMessageSchema } from './dto/upsert-message.dto';

@Controller('admin/email-scenarios')
@UseGuards(RolesGuard)
@Roles('mjv-admin')
export class EmailScenariosController {
  constructor(
    private readonly listScenarios: ListScenariosUseCase,
    private readonly createScenario: CreateScenarioUseCase,
    private readonly updateScenario: UpdateScenarioUseCase,
    private readonly deleteScenario: DeleteScenarioUseCase,
  ) {}

  @Get()
  @HttpCode(200)
  async list() {
    return this.listScenarios.execute();
  }

  @Post()
  @HttpCode(201)
  async create(@Req() req: Request) {
    const parsed = CreateScenarioSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }
    return this.createScenario.execute(parsed.data);
  }

  @Patch(':id')
  @HttpCode(200)
  async update(@Param('id') id: string, @Req() req: Request) {
    const parsed = UpdateScenarioSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }
    await this.updateScenario.execute({ id, paused: parsed.data.paused });
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id') id: string) {
    await this.deleteScenario.execute({ id });
  }
}

@Controller('admin/email-messages')
@UseGuards(RolesGuard)
@Roles('mjv-admin')
export class EmailMessagesController {
  constructor(
    private readonly getMessage: GetMessageUseCase,
    private readonly upsertMessage: UpsertMessageUseCase,
    private readonly resetMessage: ResetMessageUseCase,
  ) {}

  @Get()
  @HttpCode(200)
  async get(@Query('scenario') scenarioId: string, @Query('locale') locale: string) {
    if (!scenarioId) throw new ValidationError('query param "scenario" é obrigatório');
    if (!locale) throw new ValidationError('query param "locale" é obrigatório');
    return this.getMessage.execute({ scenarioId, locale });
  }

  @Put()
  @HttpCode(200)
  async upsert(
    @Query('scenario') scenarioId: string,
    @Query('locale') locale: string,
    @Req() req: Request,
  ) {
    if (!scenarioId) throw new ValidationError('query param "scenario" é obrigatório');
    if (!locale) throw new ValidationError('query param "locale" é obrigatório');
    const parsed = UpsertMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }
    await this.upsertMessage.execute({ scenarioId, locale, ...parsed.data });
  }

  @Delete(':scenario/:locale')
  @HttpCode(204)
  async reset(@Param('scenario') scenarioId: string, @Param('locale') locale: string) {
    await this.resetMessage.execute({ scenarioId, locale });
  }
}
