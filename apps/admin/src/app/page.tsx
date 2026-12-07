import { redirect } from "next/navigation";

/** The root routes to the dashboard; the app-group layout bounces to sign-in
 * when there is no session. */
export default function Home() {
  redirect("/dashboard");
}
