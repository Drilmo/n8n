import type {
	AddDataTableRowsDto,
	CreateDataTableDto,
	ListDataTableContentQueryDto,
	UpdateDataTableDto,
	UpdateDataTableRowDto,
} from '@n8n/api-types';
import { dataTableFilterSchema } from '@n8n/api-types/schemas/data-table-filter.schema';
import type { User } from '@n8n/db';
import { Container } from '@n8n/di';
import type { Response } from 'express';
import { jsonParse } from 'n8n-workflow';

import { DataTableAggregateService } from '@/modules/data-table/data-table-aggregate.service';
import { DataTableService } from '@/modules/data-table/data-table.service';
import { DataTableNotFoundError } from '@/modules/data-table/errors/data-table-not-found.error';
import { DataTableNameConflictError } from '@/modules/data-table/errors/data-table-name-conflict.error';
import { DataTableValidationError } from '@/modules/data-table/errors/data-table-validation.error';
import { ProjectService } from '@/services/project.service.ee';

import type { DataTableRequest } from '../../../types';
import {
	apiKeyHasScopeWithGlobalScopeFallback,
	validCursor,
} from '../../shared/middlewares/global.middleware';
import { encodeNextCursor } from '../../shared/services/pagination.service';

async function validateProjectAccess(projectId: string, res: Response): Promise<boolean> {
	try {
		await Container.get(ProjectService).getProject(projectId);
		return true;
	} catch {
		res.status(404).json({ message: 'Project not found' });
		return false;
	}
}

async function getProjectIdForDataTable(
	dataTableId: string,
	user: User,
	res: Response,
): Promise<string | null> {
	const dataTableAggregateService = Container.get(DataTableAggregateService);
	const result = await dataTableAggregateService.getManyAndCount(user, {
		filter: { id: dataTableId },
		skip: 0,
		take: 1,
	});

	if (result.count === 0) {
		res.status(404).json({ message: 'Data table not found' });
		return null;
	}

	return result.data[0].projectId;
}

export = {
	createDataTable: [
		apiKeyHasScopeWithGlobalScopeFallback({
			apiKeyScope: 'dataTable:create',
			globalScope: 'dataTable:create',
		}),
		async (req: DataTableRequest.Create, res: Response): Promise<Response> => {
			const { projectId } = req.query;

			if (!projectId) {
				return res.status(400).json({ message: 'projectId query parameter is required' });
			}

			if (!(await validateProjectAccess(projectId, res))) {
				return res;
			}

			const dto: CreateDataTableDto = req.body;

			try {
				const dataTable = await Container.get(DataTableService).createDataTable(projectId, dto);
				return res.status(201).json(dataTable);
			} catch (error) {
				if (error instanceof DataTableNameConflictError) {
					return res.status(409).json({ message: error.message });
				}
				if (error instanceof DataTableValidationError) {
					return res.status(400).json({ message: error.message });
				}
				throw error;
			}
		},
	],

	getDataTables: [
		apiKeyHasScopeWithGlobalScopeFallback({
			apiKeyScope: 'dataTable:list',
			globalScope: 'dataTable:list',
		}),
		validCursor,
		async (req: DataTableRequest.GetAll, res: Response): Promise<Response> => {
			const { offset = 0, limit = 100, projectId } = req.query;

			const filter: { projectId?: string } = {};
			if (projectId) {
				filter.projectId = projectId;
			}

			const result = await Container.get(DataTableAggregateService).getManyAndCount(req.user, {
				filter,
				skip: offset,
				take: limit,
			});

			return res.json({
				data: result.data,
				nextCursor: encodeNextCursor({
					offset,
					limit,
					numberOfTotalRecords: result.count,
				}),
			});
		},
	],

	getDataTable: [
		apiKeyHasScopeWithGlobalScopeFallback({
			apiKeyScope: 'dataTable:read',
			globalScope: 'dataTable:read',
		}),
		async (req: DataTableRequest.Get, res: Response): Promise<Response> => {
			const { id } = req.params;

			const projectId = await getProjectIdForDataTable(id, req.user, res);
			if (!projectId) {
				return res;
			}

			try {
				const columns = await Container.get(DataTableService).getColumns(id, projectId);

				// Get the data table info
				const result = await Container.get(DataTableAggregateService).getManyAndCount(req.user, {
					filter: { id },
					skip: 0,
					take: 1,
				});

				if (result.count === 0) {
					return res.status(404).json({ message: 'Data table not found' });
				}

				const dataTable = result.data[0];
				return res.json({
					...dataTable,
					columns,
				});
			} catch (error) {
				if (error instanceof DataTableNotFoundError) {
					return res.status(404).json({ message: error.message });
				}
				throw error;
			}
		},
	],

	updateDataTable: [
		apiKeyHasScopeWithGlobalScopeFallback({
			apiKeyScope: 'dataTable:update',
			globalScope: 'dataTable:update',
		}),
		async (req: DataTableRequest.Update, res: Response): Promise<Response> => {
			const { id } = req.params;
			const dto: UpdateDataTableDto = req.body;

			const projectId = await getProjectIdForDataTable(id, req.user, res);
			if (!projectId) {
				return res;
			}

			try {
				await Container.get(DataTableService).updateDataTable(id, projectId, dto);
				return res.json({ success: true });
			} catch (error) {
				if (error instanceof DataTableNotFoundError) {
					return res.status(404).json({ message: error.message });
				}
				if (error instanceof DataTableNameConflictError) {
					return res.status(409).json({ message: error.message });
				}
				throw error;
			}
		},
	],

	deleteDataTable: [
		apiKeyHasScopeWithGlobalScopeFallback({
			apiKeyScope: 'dataTable:delete',
			globalScope: 'dataTable:delete',
		}),
		async (req: DataTableRequest.Delete, res: Response): Promise<Response> => {
			const { id } = req.params;

			const projectId = await getProjectIdForDataTable(id, req.user, res);
			if (!projectId) {
				return res;
			}

			try {
				await Container.get(DataTableService).deleteDataTable(id, projectId);
				return res.json({ success: true });
			} catch (error) {
				if (error instanceof DataTableNotFoundError) {
					return res.status(404).json({ message: error.message });
				}
				throw error;
			}
		},
	],

	getDataTableRows: [
		apiKeyHasScopeWithGlobalScopeFallback({
			apiKeyScope: 'dataTable:read',
			globalScope: 'dataTable:read',
		}),
		async (req: DataTableRequest.GetRows, res: Response): Promise<Response> => {
			const { id } = req.params;
			const { skip = 0, take = 100, filter: filterStr, sortBy: sortByStr } = req.query;

			const projectId = await getProjectIdForDataTable(id, req.user, res);
			if (!projectId) {
				return res;
			}

			let filter;
			if (filterStr) {
				try {
					const parsed = jsonParse(filterStr);
					filter = dataTableFilterSchema.parse(parsed);
				} catch {
					return res.status(400).json({ message: 'Invalid filter format' });
				}
			}

			let sortBy: readonly [string, string] | undefined;
			if (sortByStr) {
				if (!sortByStr.includes(':')) {
					return res
						.status(400)
						.json({ message: 'Invalid sortBy format, expected columnName:asc or columnName:desc' });
				}
				const [column, direction] = sortByStr.split(':');
				const upperDirection = direction?.toUpperCase();
				if (upperDirection !== 'ASC' && upperDirection !== 'DESC') {
					return res.status(400).json({ message: 'Invalid sort direction' });
				}
				sortBy = [column, upperDirection] as const;
			}

			try {
				const dto: ListDataTableContentQueryDto = {
					skip: Number(skip),
					take: Number(take),
					filter,
					sortBy,
				};

				const result = await Container.get(DataTableService).getManyRowsAndCount(
					id,
					projectId,
					dto,
				);

				return res.json(result);
			} catch (error) {
				if (error instanceof DataTableNotFoundError) {
					return res.status(404).json({ message: error.message });
				}
				if (error instanceof DataTableValidationError) {
					return res.status(400).json({ message: error.message });
				}
				throw error;
			}
		},
	],

	insertDataTableRows: [
		apiKeyHasScopeWithGlobalScopeFallback({
			apiKeyScope: 'dataTable:update',
			globalScope: 'dataTable:update',
		}),
		async (req: DataTableRequest.InsertRows, res: Response): Promise<Response> => {
			const { id } = req.params;
			const dto: AddDataTableRowsDto = req.body;

			const projectId = await getProjectIdForDataTable(id, req.user, res);
			if (!projectId) {
				return res;
			}

			try {
				const result = await Container.get(DataTableService).insertRows(
					id,
					projectId,
					dto.data,
					dto.returnType,
				);

				return res.status(201).json(result);
			} catch (error) {
				if (error instanceof DataTableNotFoundError) {
					return res.status(404).json({ message: error.message });
				}
				if (error instanceof DataTableValidationError) {
					return res.status(400).json({ message: error.message });
				}
				throw error;
			}
		},
	],

	updateDataTableRows: [
		apiKeyHasScopeWithGlobalScopeFallback({
			apiKeyScope: 'dataTable:update',
			globalScope: 'dataTable:update',
		}),
		async (req: DataTableRequest.UpdateRows, res: Response): Promise<Response> => {
			const { id } = req.params;
			const dto: UpdateDataTableRowDto = req.body;

			const projectId = await getProjectIdForDataTable(id, req.user, res);
			if (!projectId) {
				return res;
			}

			try {
				const returnData = dto.returnData ?? false;
				const dryRun = dto.dryRun ?? false;

				if (dryRun) {
					const result = await Container.get(DataTableService).updateRows(
						id,
						projectId,
						dto,
						true,
						dryRun,
					);
					return res.json(result);
				}

				if (returnData) {
					const result = await Container.get(DataTableService).updateRows(
						id,
						projectId,
						dto,
						returnData,
						dryRun,
					);
					return res.json(result);
				}

				await Container.get(DataTableService).updateRows(id, projectId, dto, returnData, dryRun);
				return res.json({ success: true });
			} catch (error) {
				if (error instanceof DataTableNotFoundError) {
					return res.status(404).json({ message: error.message });
				}
				if (error instanceof DataTableValidationError) {
					return res.status(400).json({ message: error.message });
				}
				throw error;
			}
		},
	],

	deleteDataTableRows: [
		apiKeyHasScopeWithGlobalScopeFallback({
			apiKeyScope: 'dataTable:delete',
			globalScope: 'dataTable:delete',
		}),
		async (req: DataTableRequest.DeleteRows, res: Response): Promise<Response> => {
			const { id } = req.params;
			const { filter: filterStr, returnData: returnDataStr } = req.query;

			const projectId = await getProjectIdForDataTable(id, req.user, res);
			if (!projectId) {
				return res;
			}

			if (!filterStr) {
				return res.status(400).json({
					message: 'Filter is required for delete operations to prevent accidental deletion',
				});
			}

			let filter;
			try {
				const parsed = jsonParse(filterStr);
				filter = dataTableFilterSchema.parse(parsed);
			} catch {
				return res.status(400).json({ message: 'Invalid filter format' });
			}

			const returnData = returnDataStr === 'true';

			try {
				if (returnData) {
					const result = await Container.get(DataTableService).deleteRows(
						id,
						projectId,
						{ filter },
						returnData,
					);
					return res.json(result);
				}

				await Container.get(DataTableService).deleteRows(id, projectId, { filter }, returnData);
				return res.json({ success: true });
			} catch (error) {
				if (error instanceof DataTableNotFoundError) {
					return res.status(404).json({ message: error.message });
				}
				if (error instanceof DataTableValidationError) {
					return res.status(400).json({ message: error.message });
				}
				throw error;
			}
		},
	],
};
