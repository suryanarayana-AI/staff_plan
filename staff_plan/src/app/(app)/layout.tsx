import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import Sidebar from "@/components/layout/Sidebar";
import Breadcrumb from "@/components/layout/Breadcrumb";
import ForbiddenToast from "@/components/ForbiddenToast";
import RealtimeProvider from "@/components/auftraege/RealtimeProvider";
import RealtimeToastStack from "@/components/auftraege/RealtimeToast";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getServerSession(authOptions);

  if (!session) {
    redirect("/login");
  }

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar />
      <main className="flex flex-1 flex-col overflow-hidden pt-14 md:pt-0">
        <Breadcrumb />
        <div className="flex-1 overflow-auto">{children}</div>
      </main>
      {/* Realtime: SSE listen ke /api/events → router.refresh saat user lain
          edit + toast attribution. Toast stack bottom-left supaya tidak bentrok
          dengan ForbiddenToast (bottom-right). */}
      <RealtimeProvider />
      <RealtimeToastStack />
      {/* Tangkap respons 403 (role tidak diizinkan) → toast peringatan seragam. */}
      <ForbiddenToast />
    </div>
  );
}
