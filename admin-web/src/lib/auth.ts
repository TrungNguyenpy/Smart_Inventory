export type Role = "OWNER" | "MANAGER" | "STAFF";

export type CurrentUser = { id: number; username: string; fullName: string; role: Role };

export const ROLE_LABELS: Record<Role, string> = {
  OWNER: "Chủ sở hữu",
  MANAGER: "Quản lý",
  STAFF: "Nhân viên",
};
