import { Body, Controller, Middleware, Post, Query } from '@danet/core'
import { RequestContextMiddleware } from '../common/request-context.middleware.ts'
import { NoCdmResultsService } from './no-cdm-results.service.ts'

// Admin only, through the gateway's portal.dataset.update scope. Called by jobplugins and its flow.
@Middleware(RequestContextMiddleware)
@Controller('system-portal/no-cdm-results')
export class NoCdmResultsController {
  constructor(private readonly noCdmResultsService: NoCdmResultsService) {}

  @Post('prepare')
  async prepare(@Query('datasetId') datasetId: string) {
    return await this.noCdmResultsService.prepare(datasetId)
  }

  @Post('register')
  async register(@Query('datasetId') datasetId: string, @Body() body: { vocabSchemaName: string }) {
    return await this.noCdmResultsService.register(datasetId, body?.vocabSchemaName)
  }
}
