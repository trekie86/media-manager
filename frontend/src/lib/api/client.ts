export const BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000';

export class ApiError extends Error {
	constructor(
		public status: number,
		message: string
	) {
		super(message);
		this.name = 'ApiError';
	}
}

interface ValidationIssue {
	loc?: (string | number)[];
	msg?: string;
}

const FIELD_LABELS: Record<string, string> = {
	username: 'Username',
	password: 'Password',
	email: 'Email'
};

/**
 * FastAPI returns `detail` as a string for HTTPException but as a list of
 * issues for request validation (422). Turn either into a readable message.
 */
export function formatDetail(detail: unknown): string {
	if (typeof detail === 'string') return detail;
	if (Array.isArray(detail)) {
		const messages = (detail as ValidationIssue[])
			.map((issue) => {
				if (!issue?.msg) return null;
				// pydantic prefixes custom validator errors with "Value error, "
				const msg = issue.msg.replace(/^Value error, /, '');
				const field = issue.loc?.[issue.loc.length - 1];
				const label = typeof field === 'string' ? FIELD_LABELS[field] : undefined;
				return label && !msg.toLowerCase().startsWith(label.toLowerCase())
					? `${label}: ${msg}`
					: msg;
			})
			.filter((m): m is string => Boolean(m));
		if (messages.length) return messages.join('. ');
	}
	return 'Request failed';
}

let tokenGetter: (() => string | null) | null = null;

export function setTokenGetter(fn: () => string | null) {
	tokenGetter = fn;
}

export async function request<T>(
	path: string,
	options: RequestInit = {},
	overrideToken?: string | null
): Promise<T> {
	const token = overrideToken !== undefined ? overrideToken : tokenGetter?.() ?? null;

	const headers: Record<string, string> = {
		'Content-Type': 'application/json',
		...(options.headers as Record<string, string>)
	};

	if (token) {
		headers['Authorization'] = `Bearer ${token}`;
	}

	const res = await fetch(`${BASE_URL}${path}`, { ...options, headers });

	if (!res.ok) {
		const body = await res.json().catch(() => ({ detail: res.statusText }));
		throw new ApiError(res.status, formatDetail(body.detail));
	}

	if (res.status === 204) return undefined as T;
	return res.json() as Promise<T>;
}
