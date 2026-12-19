import type { Role } from './types';

export const ROLE_ORDER: Record<Role, number> = {
  viewer: 1,
  commenter: 2,
  editor: 3,
  owner: 4,
};

export function roleRank(role: Role): number {
  return ROLE_ORDER[role] ?? 0;
}

export function isOwner(role: Role | null | undefined): boolean {
  return role === 'owner';
}

export function canView(role: Role | null | undefined): boolean {
  if (!role) return false;
  return roleRank(role) >= ROLE_ORDER.viewer;
}

export function canComment(role: Role | null | undefined): boolean {
  if (!role) return false;
  return roleRank(role) >= ROLE_ORDER.commenter;
}

export function canEdit(role: Role | null | undefined): boolean {
  if (!role) return false;
  return roleRank(role) >= ROLE_ORDER.editor;
}

export function canManagePermissions(role: Role | null | undefined): boolean {
  if (!role) return false;
  return roleRank(role) >= ROLE_ORDER.editor;
}

export function canShareDocument(role: Role | null | undefined): boolean {
  return role === 'owner';
}

export function canDeleteDocument(role: Role | null | undefined): boolean {
  return role === 'owner';
}

export function canRestoreSnapshot(role: Role | null | undefined): boolean {
  return canEdit(role);
}

export function canSendChat(role: Role | null | undefined): boolean {
  return canComment(role);
}

export function maxRole(a: Role | null | undefined, b: Role | null | undefined): Role | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return roleRank(a) >= roleRank(b) ? a : b;
}
