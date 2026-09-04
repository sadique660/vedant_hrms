import { redirect } from "next/navigation";

/**
 * The app has no marketing surface — the root sends you to the dashboard,
 * whose layout redirects to /login when there is no session.
 */
export default function Home() {
  redirect("/dashboard");
}
