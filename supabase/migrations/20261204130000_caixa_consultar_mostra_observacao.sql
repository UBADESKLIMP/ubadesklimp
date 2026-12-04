-- "Consultar" do caixa mostra a observação de cada retirada, não o nome de quem lançou.
create or replace function public.ponto_caixa_consultar(p_pin text, p_estacao_token text)
returns jsonb
language plpgsql security definer set search_path to 'public', 'extensions'
as $f$
declare
  v_q jsonb := public.caixa_quem(p_pin, p_estacao_token);
  v_ultimas jsonb;
begin
  if not (v_q ->> 'ok')::boolean then return v_q; end if;

  select coalesce(jsonb_agg(jsonb_build_object('em', x.created_at, 'valor', x.valor, 'obs', x.observacao) order by x.created_at desc), '[]')
  into v_ultimas
  from (
    select r.created_at, r.valor, r.observacao
    from caixa_retiradas r
    where r.empresa_id = (v_q ->> 'empresa')::uuid and r.cancelada_em is null
      and r.created_at >= (date_trunc('month', now() at time zone 'America/Sao_Paulo')) at time zone 'America/Sao_Paulo'
    order by r.created_at desc limit 8
  ) x;

  return jsonb_build_object('ok', true) || public.caixa_saldo((v_q ->> 'empresa')::uuid)
    || jsonb_build_object('ultimas', v_ultimas);
end
$f$;
