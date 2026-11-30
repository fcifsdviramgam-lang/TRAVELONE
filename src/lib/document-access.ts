import { isElevatedRole, type SessionUser } from "@/lib/auth";

export function internalDocumentSharingEnabled(): boolean {
  return process.env.TRAVELONE_INTERNAL_DOCUMENT_SHARING === "true";
}

export function documentReadFilter(user: SessionUser) {
  if (isElevatedRole(user.role)) return {};
  if (!internalDocumentSharingEnabled()) return { ownerId: user.id };
  return { OR: [
    { ownerId: user.id },
    { accessScope: "organization" },
    { accessScope: "department", department: user.department },
  ] };
}
