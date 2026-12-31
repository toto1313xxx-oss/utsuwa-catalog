-- 編集画面の「数から数」の在庫変更。確認と更新を1回で行う（足すだけ。前の版のアプリもそのまま動く）
-- p_from と今の数が違えば止め、今の数を detail で返す（空欄は ''）。同じ印（p_key）の送り直しは1度しか反映しない
create function public.set_stock_checked(p_item uuid, p_from integer, p_to integer, p_key uuid) returns integer
language plpgsql set search_path = '' as $$
declare v_old int;
begin
  if p_key is null then raise exception 'key required'; end if;
  if p_to < 0 then raise exception 'negative stock'; end if;
  select stock into v_old from public.items where id = p_item for update;   -- 先に品目を押さえ、同時の変更を順番に通す
  if not found then raise exception 'item not found'; end if;
  if exists (select 1 from public.stock_log where req = p_key) then return p_to; end if;
  if v_old is distinct from p_from then raise exception 'stock changed' using detail = coalesce(v_old::text, ''); end if;   -- 行き先が今の数と同じでも止める（2台が同じ 5→4 をした時）
  if p_from is not distinct from p_to then return p_to; end if;
  update public.items set stock = p_to where id = p_item;
  insert into public.stock_log(item_id, delta, stock_after, req)
    values (p_item, case when p_from is null or p_to is null then 0 else p_to - p_from end, p_to, p_key);   -- 空欄との行き来は増減に数えない
  return p_to;
end $$;

revoke execute on function public.set_stock_checked(uuid,integer,integer,uuid) from public, anon;
grant execute on function public.set_stock_checked(uuid,integer,integer,uuid) to authenticated;
