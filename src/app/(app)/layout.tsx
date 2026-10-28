import { BottomNav, SideNav } from "@/components/app-nav";
import { FlashMessage } from "@/components/flash-message";
import { requireSession } from "@/lib/auth/dal";
import { readFlash } from "@/lib/flash";

/** Shell for every signed-in page. Pages still call requireSession() themselves. */
export default async function AppLayout({ children }: LayoutProps<"/">) {
  await requireSession();
  const flash = await readFlash();

  return (
    <div className="flex min-h-dvh flex-1">
      <SideNav />
      <div className="flex min-w-0 flex-1 flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
        {children}
      </div>
      <BottomNav />
      {flash ? <FlashMessage key={flash.at} message={flash.message} /> : null}
    </div>
  );
}
