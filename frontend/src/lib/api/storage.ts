import { request } from './client';

export type StorageType = 'cabinet' | 'shelf' | 'bin' | 'drawer';

export interface StorageMetadata {
	capacity?: number;
	dimensions?: string;
	location?: string;
	custom?: Record<string, unknown>;
}

export interface Storage {
	id: string;
	name: string;
	description?: string;
	type: StorageType;
	parent_id?: string | null;
	path: string[];
	metadata?: StorageMetadata;
}

export interface StorageCreate {
	name: string;
	type: StorageType;
	description?: string;
	parent_id?: string;
	metadata?: StorageMetadata;
}

export interface StorageUpdate {
	name?: string;
	type?: StorageType;
	/** null clears it; leaving it out keeps the current one */
	description?: string | null;
	parent_id?: string;
	metadata?: StorageMetadata;
}

export interface StorageFilters {
	parent_id?: string;
	type?: StorageType;
	skip?: number;
	limit?: number;
}

export async function listStorage(filters: StorageFilters = {}): Promise<Storage[]> {
	const params = new URLSearchParams();
	if (filters.parent_id) params.set('parent_id', filters.parent_id);
	if (filters.type) params.set('type', filters.type);
	if (filters.skip != null) params.set('skip', String(filters.skip));
	if (filters.limit != null) params.set('limit', String(filters.limit));
	const qs = params.toString();
	return request<Storage[]>(`/api/storage${qs ? `?${qs}` : ''}`);
}

export async function getStorage(id: string): Promise<Storage> {
	return request<Storage>(`/api/storage/${id}`);
}

export async function createStorage(data: StorageCreate): Promise<Storage> {
	return request<Storage>('/api/storage', {
		method: 'POST',
		body: JSON.stringify(data)
	});
}

export async function updateStorage(id: string, data: StorageUpdate): Promise<Storage> {
	return request<Storage>(`/api/storage/${id}`, {
		method: 'PUT',
		body: JSON.stringify(data)
	});
}

export interface StorageCloneRequest {
	name: string;
	/** Number of copies, 1-50. Extra copies increment from `name`. */
	copies?: number;
	/** Also copy capacity / dimensions / location / custom. Default false. */
	copy_metadata?: boolean;
}

export interface CloneNames {
	names: string[];
	/** Names that already exist under the same parent. */
	conflicts: string[];
}

export const MAX_CLONE_COPIES = 50;

/** Clone a location as siblings. Movies are never copied. */
export async function cloneStorage(id: string, data: StorageCloneRequest): Promise<Storage[]> {
	return request<Storage[]>(`/api/storage/${id}/clone`, {
		method: 'POST',
		body: JSON.stringify(data)
	});
}

/** Names a clone would create. Omit `name` to get a suggested one. */
export async function previewCloneNames(
	id: string,
	opts: { name?: string; copies?: number } = {}
): Promise<CloneNames> {
	const params = new URLSearchParams();
	if (opts.name) params.set('name', opts.name);
	if (opts.copies != null) params.set('copies', String(opts.copies));
	const qs = params.toString();
	return request<CloneNames>(`/api/storage/${id}/clone-names${qs ? `?${qs}` : ''}`);
}

/** "Cabinet 1 > Shelf 2 > Bin A" — names are only unique per parent, so show the path. */
export function storagePathLabel(s: Storage, all: Storage[]): string {
	const byId = new Map(all.map((x) => [x.id, x]));
	const parts = s.path.map((id) => byId.get(id)?.name).filter((n): n is string => !!n);
	return [...parts, s.name].join(' > ');
}

export async function deleteStorage(id: string): Promise<void> {
	return request<void>(`/api/storage/${id}`, { method: 'DELETE' });
}

/** Build a nested tree from a flat list of storage nodes */
export interface StorageNode extends Storage {
	children: StorageNode[];
}

export function buildTree(flat: Storage[]): StorageNode[] {
	const map = new Map<string, StorageNode>();
	const roots: StorageNode[] = [];

	for (const s of flat) {
		map.set(s.id, { ...s, children: [] });
	}

	for (const node of map.values()) {
		if (node.parent_id && map.has(node.parent_id)) {
			map.get(node.parent_id)!.children.push(node);
		} else {
			roots.push(node);
		}
	}

	return roots;
}
