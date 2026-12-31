-- 在庫の±の二重防止と、空欄（未）への変更の記録。どれも足すだけで、前の版のアプリもそのまま動く
alter table public.stock_log add column req uuid;                      -- ±を1回押すごとの印。同じ印は1度しか数えない
create unique index stock_log_req_key on public.stock_log (req) where req is not null;
alter table public.stock_log alter column stock_after drop not null;   -- 在庫を空欄にした記録は null

create function public.adjust_stock_once(p_item uuid, p_delta integer, p_key uuid) returns integer
language plpgsql set search_path = '' as $$
declare v_old int; v int;
begin
  select stock into v_old from public.items where id = p_item for update;   -- 先に品目を押さえ、同じ印の押し直しを順番に通す
  if not found then raise exception 'item not found'; end if;
  if exists (select 1 from public.stock_log where req = p_key) then return v_old; end if;
  v := greatest(0, coalesce(v_old,0) + p_delta);
  if v_old is not distinct from v then return v; end if;
  update public.items set stock = v where id = p_item;
  insert into public.stock_log(item_id, delta, stock_after, req) values (p_item, v - coalesce(v_old,0), v, p_key);
  return v;
end $$;

-- 空欄にする・空欄から数を入れる。増減ではないので delta は 0（入荷・販売に数えない）
create function public.set_stock_blank(p_item uuid, p_from integer, p_to integer) returns integer
language plpgsql set search_path = '' as $$
declare v_old int;
begin
  if p_from is not null and p_to is not null then raise exception 'use adjust_stock_once'; end if;
  if p_to < 0 then raise exception 'negative stock'; end if;
  select stock into v_old from public.items where id = p_item for update;
  if not found then raise exception 'item not found'; end if;
  if v_old is not distinct from p_to then return v_old; end if;
  if v_old is distinct from p_from then raise exception 'stock changed'; end if;
  update public.items set stock = p_to where id = p_item;
  insert into public.stock_log(item_id, delta, stock_after) values (p_item, 0, p_to);
  return p_to;
end $$;

revoke execute on function public.adjust_stock_once(uuid,integer,uuid), public.set_stock_blank(uuid,integer,integer) from public, anon;
grant execute on function public.adjust_stock_once(uuid,integer,uuid), public.set_stock_blank(uuid,integer,integer) to authenticated;
