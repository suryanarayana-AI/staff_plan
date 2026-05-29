/**
 * Authorization helpers untuk route handlers (Node runtime).
 *
 * Pakai next-auth getServerSession + role di JWT (lihat lib/auth.ts).
 *
 * Konvensi role (sesuai default schema):
 *   - "ADMIN"   → semua aksi (gating paling longgar)
 *   - "EDITOR"  → write (create/update/delete) tapi BUKAN aksi admin-only
 *   - "STAFF"/"VIEWER" → read-only (default user, dibatasi)
 *
 * Bentuk respons 403 disamakan dengan webapp (lib/authz.ts) supaya interceptor
 * fetch global (components/ForbiddenToast.tsx) bisa memunculkan toast seragam.
 */

import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "./auth";

export type CurrentUser = { id: string; email: string; name: string; role: string };

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return null;
  const u = session.user as Partial<CurrentUser>;
  if (!u.id || !u.email) return null;
  return {
    id: u.id,
    email: u.email,
    name: u.name ?? "",
    role: u.role ?? "STAFF",
  };
}

/** Aksi tulis (create/update/delete data project): STAFF & VIEWER tidak boleh. */
export async function requireWriter(): Promise<NextResponse | null> {
  const u = await getCurrentUser();
  if (!u) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  if (u.role === "STAFF" || u.role === "VIEWER") {
    return NextResponse.json(
      {
        error: "forbidden",
        message: `Aksi ini butuh role "editor" atau "admin", kamu role "${u.role.toLowerCase()}"`,
      },
      { status: 403 }
    );
  }
  return null;
}

/** Aksi khusus admin: hanya ADMIN. */
export async function requireAdmin(): Promise<NextResponse | null> {
  const u = await getCurrentUser();
  if (!u) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  if (u.role !== "ADMIN") {
    return NextResponse.json(
      {
        error: "forbidden",
        message: `Aksi ini butuh role "admin", kamu role "${u.role.toLowerCase()}"`,
      },
      { status: 403 }
    );
  }
  return null;
}
