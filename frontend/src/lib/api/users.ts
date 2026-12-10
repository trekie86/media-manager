import { request } from './client';
import type { UserResponse, UserRole } from './auth';

export async function listUsers(pending?: boolean): Promise<UserResponse[]> {
	return request<UserResponse[]>(`/api/users${pending ? '?pending=true' : ''}`);
}

export async function approveUser(id: string): Promise<UserResponse> {
	return request<UserResponse>(`/api/users/${id}/approve`, { method: 'POST' });
}

export async function rejectUser(id: string): Promise<UserResponse> {
	return request<UserResponse>(`/api/users/${id}/reject`, { method: 'POST' });
}

export async function setUserRole(id: string, role: UserRole): Promise<UserResponse> {
	return request<UserResponse>(`/api/users/${id}/role`, {
		method: 'PUT',
		body: JSON.stringify({ role })
	});
}

export async function deleteUser(id: string): Promise<void> {
	return request<void>(`/api/users/${id}`, { method: 'DELETE' });
}
