import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { safeNextPath } from "@/lib/security/request";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in · Finance" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next } = await searchParams;
  const safeNext = safeNextPath(typeof next === "string" ? next : undefined);

  return (
    <main className="flex flex-1 items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-xl">Finance</CardTitle>
          <CardDescription>Sign in to continue.</CardDescription>
        </CardHeader>
        <CardContent>
          <LoginForm next={safeNext === "/" ? undefined : safeNext} />
        </CardContent>
      </Card>
    </main>
  );
}
