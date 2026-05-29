"use client";

import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");

    const formData = new FormData(e.currentTarget);
    const res = await signIn("credentials", {
      email: formData.get("email"),
      password: formData.get("password"),
      redirect: false,
    });

    if (res?.error) {
      setError("Invalid email or password");
      setLoading(false);
    } else {
      router.push("/planning");
    }
  }

  return (
    <div
      className="flex min-h-screen items-center justify-center"
      style={{ background: "var(--bg-page)" }}
    >
      <div className="w-full max-w-sm">
        <div
          className="rounded-lg p-8 shadow-sm"
          style={{
            background: "var(--bg-sidebar)",
            border: "1px solid var(--border-sidebar)",
          }}
        >
          <h1
            className="mb-1 text-2xl font-bold"
            style={{ color: "var(--text-primary)" }}
          >
            Staff Plan
          </h1>
          <p className="mb-6 text-sm" style={{ color: "var(--text-muted)" }}>
            Sign in to manage staff planning
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                className="mb-1 block text-sm font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
                Email
              </label>
              <input
                name="email"
                type="email"
                required
                className="w-full rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                style={{
                  background: "var(--input-bg)",
                  border: "1px solid var(--input-border)",
                  color: "var(--text-primary)",
                }}
                placeholder="admin@staffplan.com"
              />
            </div>

            <div>
              <label
                className="mb-1 block text-sm font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
                Password
              </label>
              <input
                name="password"
                type="password"
                required
                className="w-full rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                style={{
                  background: "var(--input-bg)",
                  border: "1px solid var(--input-border)",
                  color: "var(--text-primary)",
                }}
                placeholder="Enter password"
              />
            </div>

            {error && (
              <p className="text-sm text-red-500">{error}</p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {loading ? "Signing in..." : "Sign In"}
            </button>
          </form>

          <div
            className="mt-4 rounded-md p-3 text-xs"
            style={{
              background: "var(--nav-hover-bg)",
              color: "var(--text-muted)",
            }}
          >
            <p className="font-medium" style={{ color: "var(--text-secondary)" }}>
              Demo accounts:
            </p>
            <p>Admin: admin@staffplan.com / admin123</p>
            <p>Manager: manager@staffplan.com / manager123</p>
          </div>
        </div>
      </div>
    </div>
  );
}
