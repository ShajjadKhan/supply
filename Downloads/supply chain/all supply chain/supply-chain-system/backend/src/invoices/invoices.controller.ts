import { Controller, Post, Param, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/common/guards/jwt-auth.guard';
import { RolesGuard } from '@/common/guards/roles.guard';
import { Roles } from '@/common/decorators/roles.decorator';
import { CurrentCompanyId } from '@/common/decorators/company-id.decorator';
import { InvoicesService } from './invoices.service';
import { UserRole, Invoice } from '@/database/entities';

@Controller('v1/invoices')
@ApiTags('invoices')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class InvoicesController {
	constructor(private readonly invoicesService: InvoicesService) {}

	@Post('from-po/:poId')
	@Roles(UserRole.ADMIN, UserRole.STAFF)
	@ApiOperation({ summary: 'Generate invoice from confirmed PO (atomic)' })
	async generateFromPO(
		@CurrentCompanyId() companyId: string,
		@Param('poId') poId: string,
	): Promise<Invoice> {
		// Service enforces PO/company ownership and validations
		return this.invoicesService.generateFromPO(poId);
	}
}
