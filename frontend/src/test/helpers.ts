import { auth } from '$lib/stores/auth';
import type { UserRole } from '$lib/api/auth';

/** Put the auth store into a logged-in state with the given role. */
export function loginAs(role: UserRole, username = `${role}-user`) {
	auth.login('test-token', { username, role });
}

export function makeUser(overrides: Partial<import('$lib/api/auth').UserResponse> = {}) {
	return {
		id: 'u1',
		username: 'someone',
		email: 'someone@example.com',
		role: 'read' as UserRole,
		is_approved: true,
		is_rejected: false,
		...overrides
	};
}
