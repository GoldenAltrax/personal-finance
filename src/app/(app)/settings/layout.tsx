import { SettingsNav } from "./settings-nav";

export default function SettingsLayout({ children }: LayoutProps<"/settings">) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 p-4 sm:p-6">
      <SettingsNav />
      {children}
    </main>
  );
}
