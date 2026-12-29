import { Body, Controller, Middleware, Post, Query } from '@danet/core'
import { RequestContextMiddleware } from '../common/request-context.middleware.ts'
import { UploadedDcResultsService } from './uploaded-dc-results.service.ts'

// Admin only, through the gateway's portal.dataset.update scope. Called by jobplugins and its flow.
@Middleware(RequestContextMiddleware)
@Controller('system-portal/uploaded-dc-results')
export class UploadedDcResultsController {
  constructor(private readonly uploadedDcResultsService: UploadedDcResultsService) {}

  @Post('prepare')
  async prepare(@Query('datasetId') datasetId: string) {
    return await this.uploadedDcResultsService.prepare(datasetId)
  }

  @Post('register')
  async register(@Query('datasetId') datasetId: string, @Body() body: { vocabSchemaName: string }) {
    return await this.uploadedDcResultsService.register(datasetId, body?.vocabSchemaName)
  }
}
