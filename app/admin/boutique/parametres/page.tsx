import type { Metadata } from "next";

import { AdminPage } from "@/components/admin/boutique/AdminPage";
import { SettingsForm } from "@/components/admin/boutique/SettingsForm";

export const metadata: Metadata = {
  title: "Précommandes : paramètres",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default function StoreSettingsPage() {
  return (
    <AdminPage title="Paramètres">
      {async (settings) => <SettingsForm settings={settings} />}
    </AdminPage>
  );
}
