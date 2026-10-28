import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth/dal";

export default async function SettingsPage() {
  await requireSession();
  redirect("/settings/categories");
}
