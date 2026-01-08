import { testDb } from '@n8n/backend-test-utils';
import type { User } from '@n8n/db';
import { Container } from '@n8n/di';

import { DataTableRepository } from '@/modules/data-table/data-table.repository';
import { DataTableService } from '@/modules/data-table/data-table.service';
import { ProjectRepository } from '@n8n/db';

import { createMemberWithApiKey, createOwnerWithApiKey } from '../shared/db/users';
import type { SuperAgentTest } from '../shared/types';
import * as utils from '../shared/utils/';

let owner: User;
let member: User;
let authOwnerAgent: SuperAgentTest;
let authMemberAgent: SuperAgentTest;
let ownerProject: { id: string };

const testServer = utils.setupTestServer({ endpointGroups: ['publicApi'] });

beforeAll(async () => {
	owner = await createOwnerWithApiKey();
	member = await createMemberWithApiKey();
});

beforeEach(async () => {
	await testDb.truncate(['DataTable', 'DataTableColumn']);

	authOwnerAgent = testServer.publicApiAgentFor(owner);
	authMemberAgent = testServer.publicApiAgentFor(member);

	// Get owner's personal project
	const projectRepository = Container.get(ProjectRepository);
	const personalProject = await projectRepository.findOne({
		where: { type: 'personal', projectRelations: { userId: owner.id } },
	});
	ownerProject = { id: personalProject?.id ?? '' };
});

const testWithAPIKey =
	(method: 'get' | 'post' | 'put' | 'delete', url: string, apiKey: string | null) => async () => {
		void authOwnerAgent.set({ 'X-N8N-API-KEY': apiKey });
		const response = await authOwnerAgent[method](url);
		expect(response.statusCode).toBe(401);
	};

describe('GET /data-tables', () => {
	test('should fail due to missing API Key', testWithAPIKey('get', '/data-tables', null));

	test('should fail due to invalid API Key', testWithAPIKey('get', '/data-tables', 'abcXYZ'));

	test('should return all data tables', async () => {
		// Create some data tables first
		const dataTableService = Container.get(DataTableService);
		await dataTableService.createDataTable(ownerProject.id, {
			name: 'test_table_1',
			columns: [{ name: 'col1', type: 'string' }],
		});
		await dataTableService.createDataTable(ownerProject.id, {
			name: 'test_table_2',
			columns: [{ name: 'col1', type: 'number' }],
		});

		const response = await authOwnerAgent.get('/data-tables');

		expect(response.statusCode).toBe(200);
		expect(response.body.data.length).toBe(2);
		expect(response.body.nextCursor).toBeNull();

		for (const dataTable of response.body.data) {
			const { id, name, projectId, createdAt, updatedAt } = dataTable;

			expect(id).toBeDefined();
			expect(name).toBeDefined();
			expect(projectId).toBeDefined();
			expect(createdAt).toBeDefined();
			expect(updatedAt).toBeDefined();
		}
	});

	test('should return data tables filtered by projectId', async () => {
		const dataTableService = Container.get(DataTableService);
		await dataTableService.createDataTable(ownerProject.id, {
			name: 'test_table',
			columns: [{ name: 'col1', type: 'string' }],
		});

		const response = await authOwnerAgent.get(`/data-tables?projectId=${ownerProject.id}`);

		expect(response.statusCode).toBe(200);
		expect(response.body.data.length).toBe(1);
		expect(response.body.data[0].projectId).toBe(ownerProject.id);
	});

	test('should return empty when filtering by non-existent projectId', async () => {
		const response = await authOwnerAgent.get('/data-tables?projectId=nonexistent');

		expect(response.statusCode).toBe(200);
		expect(response.body.data.length).toBe(0);
	});
});

describe('GET /data-tables/:id', () => {
	test(
		'should fail due to missing API Key',
		testWithAPIKey('get', '/data-tables/nonexistent', null),
	);

	test(
		'should fail due to invalid API Key',
		testWithAPIKey('get', '/data-tables/nonexistent', 'abcXYZ'),
	);

	test('should fail due to non-existing data table', async () => {
		const response = await authOwnerAgent.get('/data-tables/nonexistent');

		expect(response.statusCode).toBe(404);
	});

	test('should retrieve data table with columns', async () => {
		const dataTableService = Container.get(DataTableService);
		const dataTable = await dataTableService.createDataTable(ownerProject.id, {
			name: 'test_table',
			columns: [
				{ name: 'email', type: 'string' },
				{ name: 'age', type: 'number' },
			],
		});

		const response = await authOwnerAgent.get(`/data-tables/${dataTable.id}`);

		expect(response.statusCode).toBe(200);

		const { id, name, columns, projectId, createdAt, updatedAt } = response.body;

		expect(id).toEqual(dataTable.id);
		expect(name).toEqual('test_table');
		expect(projectId).toEqual(ownerProject.id);
		expect(columns).toHaveLength(2);
		expect(columns[0].name).toBe('email');
		expect(columns[0].type).toBe('string');
		expect(columns[1].name).toBe('age');
		expect(columns[1].type).toBe('number');
		expect(createdAt).toBeDefined();
		expect(updatedAt).toBeDefined();
	});
});

describe('POST /data-tables', () => {
	test('should fail due to missing API Key', testWithAPIKey('post', '/data-tables', null));

	test('should fail due to invalid API Key', testWithAPIKey('post', '/data-tables', 'abcXYZ'));

	test('should fail due to missing projectId', async () => {
		const payload = {
			name: 'test_table',
			columns: [{ name: 'col1', type: 'string' }],
		};

		const response = await authOwnerAgent.post('/data-tables').send(payload);

		expect(response.statusCode).toBe(400);
	});

	test('should fail due to invalid body', async () => {
		const response = await authOwnerAgent
			.post(`/data-tables?projectId=${ownerProject.id}`)
			.send({});

		expect(response.statusCode).toBe(400);
	});

	test('should create data table', async () => {
		const payload = {
			name: 'customers',
			columns: [
				{ name: 'email', type: 'string' },
				{ name: 'age', type: 'number' },
				{ name: 'active', type: 'boolean' },
			],
		};

		const response = await authOwnerAgent
			.post(`/data-tables?projectId=${ownerProject.id}`)
			.send(payload);

		expect(response.statusCode).toBe(201);

		const { id, name, columns, projectId, createdAt, updatedAt } = response.body;

		expect(id).toBeDefined();
		expect(name).toBe(payload.name);
		expect(projectId).toBe(ownerProject.id);
		expect(columns).toHaveLength(3);
		expect(createdAt).toBeDefined();
		expect(updatedAt).toBeDefined();

		// Verify in database
		const dataTableRepository = Container.get(DataTableRepository);
		const dbDataTable = await dataTableRepository.findOne({ where: { id } });

		expect(dbDataTable?.name).toBe(payload.name);
	});

	test('should not create data table if table with same name exists in project', async () => {
		const dataTableService = Container.get(DataTableService);
		await dataTableService.createDataTable(ownerProject.id, {
			name: 'duplicate_table',
			columns: [{ name: 'col1', type: 'string' }],
		});

		const payload = {
			name: 'duplicate_table',
			columns: [{ name: 'col2', type: 'number' }],
		};

		const response = await authOwnerAgent
			.post(`/data-tables?projectId=${ownerProject.id}`)
			.send(payload);

		expect(response.statusCode).toBe(409);
	});
});

describe('PUT /data-tables/:id', () => {
	test(
		'should fail due to missing API Key',
		testWithAPIKey('put', '/data-tables/nonexistent', null),
	);

	test(
		'should fail due to invalid API Key',
		testWithAPIKey('put', '/data-tables/nonexistent', 'abcXYZ'),
	);

	test('should fail due to non-existing data table', async () => {
		const response = await authOwnerAgent.put('/data-tables/nonexistent').send({
			name: 'updated_name',
		});

		expect(response.statusCode).toBe(404);
	});

	test('should update data table name', async () => {
		const dataTableService = Container.get(DataTableService);
		const dataTable = await dataTableService.createDataTable(ownerProject.id, {
			name: 'original_name',
			columns: [{ name: 'col1', type: 'string' }],
		});

		const payload = {
			name: 'updated_name',
		};

		const response = await authOwnerAgent.put(`/data-tables/${dataTable.id}`).send(payload);

		expect(response.statusCode).toBe(200);
		expect(response.body.success).toBe(true);

		// Verify in database
		const dataTableRepository = Container.get(DataTableRepository);
		const dbDataTable = await dataTableRepository.findOne({ where: { id: dataTable.id } });

		expect(dbDataTable?.name).toBe(payload.name);
	});
});

describe('DELETE /data-tables/:id', () => {
	test(
		'should fail due to missing API Key',
		testWithAPIKey('delete', '/data-tables/nonexistent', null),
	);

	test(
		'should fail due to invalid API Key',
		testWithAPIKey('delete', '/data-tables/nonexistent', 'abcXYZ'),
	);

	test('should fail due to non-existing data table', async () => {
		const response = await authOwnerAgent.delete('/data-tables/nonexistent');

		expect(response.statusCode).toBe(404);
	});

	test('should delete data table', async () => {
		const dataTableService = Container.get(DataTableService);
		const dataTable = await dataTableService.createDataTable(ownerProject.id, {
			name: 'to_delete',
			columns: [{ name: 'col1', type: 'string' }],
		});

		const response = await authOwnerAgent.delete(`/data-tables/${dataTable.id}`);

		expect(response.statusCode).toBe(200);
		expect(response.body.success).toBe(true);

		// Verify deletion in database
		const dataTableRepository = Container.get(DataTableRepository);
		const dbDataTable = await dataTableRepository.findOne({ where: { id: dataTable.id } });

		expect(dbDataTable).toBeNull();
	});
});

describe('GET /data-tables/:id/rows', () => {
	test('should fail due to non-existing data table', async () => {
		const response = await authOwnerAgent.get('/data-tables/nonexistent/rows');

		expect(response.statusCode).toBe(404);
	});

	test('should retrieve rows from data table', async () => {
		const dataTableService = Container.get(DataTableService);
		const dataTable = await dataTableService.createDataTable(ownerProject.id, {
			name: 'test_rows',
			columns: [
				{ name: 'email', type: 'string' },
				{ name: 'age', type: 'number' },
			],
		});

		// Insert some rows
		await dataTableService.insertRows(dataTable.id, ownerProject.id, [
			{ email: 'test1@example.com', age: 25 },
			{ email: 'test2@example.com', age: 30 },
		]);

		const response = await authOwnerAgent.get(`/data-tables/${dataTable.id}/rows`);

		expect(response.statusCode).toBe(200);
		expect(response.body.data).toHaveLength(2);
		expect(response.body.count).toBe(2);

		// Verify row data
		const rows = response.body.data;
		expect(rows[0]).toHaveProperty('id');
		expect(rows[0]).toHaveProperty('email');
		expect(rows[0]).toHaveProperty('age');
		expect(rows[0]).toHaveProperty('createdAt');
		expect(rows[0]).toHaveProperty('updatedAt');
	});

	test('should filter rows', async () => {
		const dataTableService = Container.get(DataTableService);
		const dataTable = await dataTableService.createDataTable(ownerProject.id, {
			name: 'filter_test',
			columns: [
				{ name: 'email', type: 'string' },
				{ name: 'age', type: 'number' },
			],
		});

		await dataTableService.insertRows(dataTable.id, ownerProject.id, [
			{ email: 'young@example.com', age: 20 },
			{ email: 'old@example.com', age: 50 },
		]);

		const filter = JSON.stringify({
			type: 'and',
			filters: [{ columnName: 'age', condition: 'gt', value: 30 }],
		});

		const response = await authOwnerAgent.get(
			`/data-tables/${dataTable.id}/rows?filter=${encodeURIComponent(filter)}`,
		);

		expect(response.statusCode).toBe(200);
		expect(response.body.data).toHaveLength(1);
		expect(response.body.data[0].age).toBe(50);
	});

	test('should paginate rows', async () => {
		const dataTableService = Container.get(DataTableService);
		const dataTable = await dataTableService.createDataTable(ownerProject.id, {
			name: 'paginate_test',
			columns: [{ name: 'email', type: 'string' }],
		});

		await dataTableService.insertRows(dataTable.id, ownerProject.id, [
			{ email: 'test1@example.com' },
			{ email: 'test2@example.com' },
			{ email: 'test3@example.com' },
		]);

		const response = await authOwnerAgent.get(`/data-tables/${dataTable.id}/rows?skip=0&take=2`);

		expect(response.statusCode).toBe(200);
		expect(response.body.data).toHaveLength(2);
		expect(response.body.count).toBe(3);
	});
});

describe('POST /data-tables/:id/rows', () => {
	test('should fail due to non-existing data table', async () => {
		const response = await authOwnerAgent.post('/data-tables/nonexistent/rows').send({
			data: [{ col1: 'value' }],
		});

		expect(response.statusCode).toBe(404);
	});

	test('should insert rows into data table', async () => {
		const dataTableService = Container.get(DataTableService);
		const dataTable = await dataTableService.createDataTable(ownerProject.id, {
			name: 'insert_test',
			columns: [
				{ name: 'email', type: 'string' },
				{ name: 'active', type: 'boolean' },
			],
		});

		const payload = {
			data: [
				{ email: 'new1@example.com', active: true },
				{ email: 'new2@example.com', active: false },
			],
			returnType: 'count',
		};

		const response = await authOwnerAgent.post(`/data-tables/${dataTable.id}/rows`).send(payload);

		expect(response.statusCode).toBe(201);
		expect(response.body.count).toBe(2);

		// Verify rows in database
		const result = await dataTableService.getManyRowsAndCount(dataTable.id, ownerProject.id, {
			skip: 0,
			take: 10,
		});

		expect(result.count).toBe(2);
	});
});

describe('PATCH /data-tables/:id/rows', () => {
	test('should fail due to non-existing data table', async () => {
		const response = await authOwnerAgent.patch('/data-tables/nonexistent/rows').send({
			filter: { type: 'and', filters: [{ columnName: 'id', condition: 'eq', value: 1 }] },
			data: { email: 'updated@example.com' },
		});

		expect(response.statusCode).toBe(404);
	});

	test('should update rows in data table', async () => {
		const dataTableService = Container.get(DataTableService);
		const dataTable = await dataTableService.createDataTable(ownerProject.id, {
			name: 'update_test',
			columns: [
				{ name: 'email', type: 'string' },
				{ name: 'status', type: 'string' },
			],
		});

		await dataTableService.insertRows(dataTable.id, ownerProject.id, [
			{ email: 'test@example.com', status: 'pending' },
		]);

		const payload = {
			filter: {
				type: 'and',
				filters: [{ columnName: 'email', condition: 'eq', value: 'test@example.com' }],
			},
			data: { status: 'active' },
		};

		const response = await authOwnerAgent.patch(`/data-tables/${dataTable.id}/rows`).send(payload);

		expect(response.statusCode).toBe(200);
		expect(response.body.success).toBe(true);

		// Verify update in database
		const result = await dataTableService.getManyRowsAndCount(dataTable.id, ownerProject.id, {
			skip: 0,
			take: 10,
		});

		expect(result.data[0].status).toBe('active');
	});
});

describe('DELETE /data-tables/:id/rows', () => {
	test('should fail due to non-existing data table', async () => {
		const filter = JSON.stringify({
			type: 'and',
			filters: [{ columnName: 'id', condition: 'eq', value: 1 }],
		});

		const response = await authOwnerAgent.delete(
			`/data-tables/nonexistent/rows?filter=${encodeURIComponent(filter)}`,
		);

		expect(response.statusCode).toBe(404);
	});

	test('should fail without filter (to prevent accidental deletion)', async () => {
		const dataTableService = Container.get(DataTableService);
		const dataTable = await dataTableService.createDataTable(ownerProject.id, {
			name: 'delete_test',
			columns: [{ name: 'email', type: 'string' }],
		});

		const response = await authOwnerAgent.delete(`/data-tables/${dataTable.id}/rows`);

		expect(response.statusCode).toBe(400);
		expect(response.body.message).toContain('Filter is required');
	});

	test('should delete rows from data table', async () => {
		const dataTableService = Container.get(DataTableService);
		const dataTable = await dataTableService.createDataTable(ownerProject.id, {
			name: 'delete_rows_test',
			columns: [
				{ name: 'email', type: 'string' },
				{ name: 'toDelete', type: 'boolean' },
			],
		});

		await dataTableService.insertRows(dataTable.id, ownerProject.id, [
			{ email: 'keep@example.com', toDelete: false },
			{ email: 'delete@example.com', toDelete: true },
		]);

		const filter = JSON.stringify({
			type: 'and',
			filters: [{ columnName: 'toDelete', condition: 'eq', value: true }],
		});

		const response = await authOwnerAgent.delete(
			`/data-tables/${dataTable.id}/rows?filter=${encodeURIComponent(filter)}`,
		);

		expect(response.statusCode).toBe(200);
		expect(response.body.success).toBe(true);

		// Verify only one row remains
		const result = await dataTableService.getManyRowsAndCount(dataTable.id, ownerProject.id, {
			skip: 0,
			take: 10,
		});

		expect(result.count).toBe(1);
		expect(result.data[0].email).toBe('keep@example.com');
	});
});
