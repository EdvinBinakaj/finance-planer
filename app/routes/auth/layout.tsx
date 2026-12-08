import { Outlet, redirect } from "react-router";
import type { Route } from "./+types/layout";
import { getSupabase } from "~/lib/auth.server";

/** Signed-in users never see login/register/forgot-password. */
export async function loader({ context }: Route.LoaderArgs) {
  const { data } = await getSupabase(context).auth.getUser();
  if (data.user) throw redirect("/");
  return null;
}

export default function AuthLayout() {
  return <Outlet />;
}
