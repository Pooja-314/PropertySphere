// Contracts shared by web and API docs: roles, enums and the lifecycle state machines' labels.
export const ROLES = ['OWNER', 'BROKER', 'PROSPECTIVE_TENANT', 'ACTIVE_TENANT', 'FACILITY_MANAGER', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Record<Role, string> = {
  OWNER: 'Property Owner', BROKER: 'Broker', PROSPECTIVE_TENANT: 'Prospective Tenant',
  ACTIVE_TENANT: 'Active Tenant', FACILITY_MANAGER: 'Facility Manager', ADMIN: 'Administrator',
};
export const PROPERTY_TYPES = ['APARTMENT', 'HOUSE', 'VILLA', 'COMMERCIAL', 'PG'] as const;
export const AMENITIES = ['parking', 'lift', 'power-backup', 'gym', 'garden', 'security', 'pool', 'wifi', 'meals', 'laundry'] as const;
export const MAINTENANCE_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'EMERGENCY'] as const;
export const DOCUMENT_CATEGORIES = ['ID_PROOF', 'INCOME_PROOF', 'LEASE_CONTRACT', 'PROPERTY_DEED', 'INVOICE', 'PHOTO', 'OTHER'] as const;
export interface Page<T> { data: T[]; meta: { page: number; pageSize: number; total: number; totalPages: number } }
export interface ApiErrorBody { error: { code: string; message: string; details?: unknown; requestId?: string } }
