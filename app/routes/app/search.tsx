import { Link } from "react-router";
import { NotebookPen, PiggyBank, Search as SearchIcon, Wallet } from "lucide-react";
import type { Route } from "./+types/search";
import { getSupabase } from "~/lib/auth.server";
import { loaderError } from "~/lib/finance.server";
import { useAppData, useFormat } from "~/hooks/use-app-data";
import { PageHeader } from "~/components/ui/page-header";
import { Card, CardHeader } from "~/components/ui/card";
import { EmptyState } from "~/components/ui/empty-state";
import { Amount, TxTypeIcon } from "~/components/finance";

export const meta: Route.MetaFunction = () => [{ title: "Search — Ledgerly" }];

export async function loader({ request, context }: Route.LoaderArgs) {
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 100);
  const term = q.replace(/[,()*%\\:"]/g, " ").trim();
  if (!term) return { q, transactions: [], accounts: [], notes: [], goals: [] };
  const supabase = getSupabase(context);
  const like = `*${term}*`;
  const [tx, acc, notes, goals] = await Promise.all([
    supabase.from("transactions").select("*").or(`description.ilike.${like},merchant.ilike.${like},notes.ilike.${like}`).order("transaction_date", { ascending: false }).limit(20),
    supabase.from("accounts").select("*").or(`name.ilike.${like},institution.ilike.${like}`).limit(10),
    supabase.from("financial_notes").select("*").or(`title.ilike.${like},content.ilike.${like}`).limit(10),
    supabase.from("savings_goals").select("*").ilike("name", like).limit(10),
  ]);
  for (const r of [tx, acc, notes, goals]) if (r.error) loaderError(r.error, "search results");
  return { q, transactions: tx.data ?? [], accounts: acc.data ?? [], notes: notes.data ?? [], goals: goals.data ?? [] };
}

export default function SearchPage({ loaderData }: Route.ComponentProps) {
  const { q, transactions, accounts, notes, goals } = loaderData;
  const { money, date } = useFormat();
  const { accounts: allAccounts } = useAppData();
  const currencyOf = (id: string | null) => allAccounts.find((a) => a.id === id)?.currency;
  const total = transactions.length + accounts.length + notes.length + goals.length;
  return (
    <>
      <PageHeader title="Search" description={q ? `${total} result${total === 1 ? "" : "s"} for “${q}”` : "Search across transactions, accounts, goals and notes."} />
      {!q || total === 0 ? (
        <Card>
          <EmptyState icon={SearchIcon} title={q ? "No results" : "Type to search"} description={q ? "Try a different word or check the spelling." : "Use the search bar at the top of the page."} />
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
          {transactions.length > 0 && (
            <Card>
              <CardHeader title="Transactions" action={<Link to={`/transactions?q=${encodeURIComponent(q)}`} className="text-[13px] font-medium text-primary hover:underline">Open in transactions</Link>} />
              <ul className="divide-y divide-border px-5 pb-3 pt-2">
                {transactions.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 py-2.5">
                    <TxTypeIcon type={t.type} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium">{t.description}</p>
                      <p className="text-xs text-muted-foreground">
                        {date(t.transaction_date)}
                        {t.merchant && ` · ${t.merchant}`}
                      </p>
                    </div>
                    <Amount type={t.type}>{money(t.amount, currencyOf(t.account_id))}</Amount>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <div className="space-y-4">
            {accounts.length > 0 && (
              <Card>
                <CardHeader title="Accounts" />
                <ul className="px-5 pb-3 pt-2">
                  {accounts.map((a) => (
                    <li key={a.id}>
                      <Link to={`/accounts/${a.id}`} className="flex items-center gap-2 rounded-lg py-2 text-[13px] font-medium hover:text-primary">
                        <Wallet className="size-4 text-muted-foreground" /> {a.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            {goals.length > 0 && (
              <Card>
                <CardHeader title="Savings goals" />
                <ul className="px-5 pb-3 pt-2">
                  {goals.map((g) => (
                    <li key={g.id}>
                      <Link to="/savings" className="flex items-center gap-2 py-2 text-[13px] font-medium hover:text-primary">
                        <PiggyBank className="size-4 text-muted-foreground" /> {g.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            {notes.length > 0 && (
              <Card>
                <CardHeader title="Notes" />
                <ul className="px-5 pb-3 pt-2">
                  {notes.map((n) => (
                    <li key={n.id}>
                      <Link to={`/notes?q=${encodeURIComponent(q)}`} className="flex items-center gap-2 py-2 text-[13px] font-medium hover:text-primary">
                        <NotebookPen className="size-4 text-muted-foreground" /> {n.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        </div>
      )}
    </>
  );
}
