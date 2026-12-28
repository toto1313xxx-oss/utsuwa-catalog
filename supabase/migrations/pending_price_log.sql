-- 未適用。値段の変更履歴（買値・売値を変えた時に自動で1行残す）
create table public.price_log (
  id bigint generated always as identity primary key,
  item_id uuid not null references public.items(id) on delete cascade,
  buy_from integer, buy_to integer, sell_from integer, sell_to integer,
  created_at timestamptz not null default now()
);
create index price_log_item on public.price_log (item_id, created_at desc);
alter table public.price_log enable row level security;
revoke all on public.price_log from anon, authenticated;
grant select on public.price_log to authenticated;
create policy price_log_read on public.price_log for select to authenticated using (public.is_staff());

create function public.log_price() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.price_log (item_id, buy_from, buy_to, sell_from, sell_to) values (new.id, old.buy, new.buy, old.sell, new.sell);
  return null;
end $$;
revoke execute on function public.log_price() from public, anon, authenticated;
create trigger items_price_log after update of buy, sell on public.items for each row
  when (old.buy is distinct from new.buy or old.sell is distinct from new.sell) execute function public.log_price();
