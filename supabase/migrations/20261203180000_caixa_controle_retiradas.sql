-- Controle de retiradas de dinheiro do caixa (limite mensal). É só registro:
-- as meninas lançam pelo quiosque do ponto (tela escondida, com PIN) e o
-- administrador vê o histórico no painel. Ninguém apaga: só o administrador
-- cancela, e o cancelamento fica registrado.

create table public.caixa_config (
  empresa_id uuid primary key references public.empresas(id),
  limite_mensal numeric(12,2) not null default 1000 check (limite_mensal >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.staff_members(user_id)
);

create table public.caixa_retiradas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id),
  valor numeric(12,2) not null check (valor > 0),
  observacao text,
  lancado_por uuid not null references public.staff_members(user_id),
  created_at timestamptz not null default now(),
  cancelada_em timestamptz,
  cancelada_por uuid references public.staff_members(user_id),
  motivo_cancelamento text,
  check ((cancelada_em is null) = (cancelada_por is null))
);
create index caixa_retiradas_mes_idx on public.caixa_retiradas (empresa_id, created_at);

alter table public.caixa_config enable row level security;
alter table public.caixa_retiradas enable row level security;
revoke all on public.caixa_config, public.caixa_retiradas from anon, authenticated;
grant select on public.caixa_config, public.caixa_retiradas to authenticated;

create policy "Admin lê config do caixa" on public.caixa_config
  for select to authenticated
  using (public.is_equipe_admin() and empresa_id in (select public.equipe_empresas_visiveis()));
create policy "Admin lê retiradas do caixa" on public.caixa_retiradas
  for select to authenticated
  using (public.is_equipe_admin() and empresa_id in (select public.equipe_empresas_visiveis()));

-- Quem está no quiosque: estação válida + PIN válido (mesma regra do pedido de chinelo).
create or replace function public.caixa_quem(p_pin text, p_estacao_token text)
returns jsonb
language plpgsql security definer set search_path to 'public', 'extensions'
as $f$
declare
  v_empresa uuid;
  v_func uuid;
  v_amb boolean;
  v_nome text;
begin
  select l.empresa_id into v_empresa
  from ponto_estacoes e join ponto_locais l on l.id = e.local_id
  where e.device_token_hash = encode(digest(p_estacao_token, 'sha256'), 'hex')
    and e.revogada_em is null and l.ativo;

  if v_empresa is null then
    return jsonb_build_object('ok', false, 'mensagem', 'Este computador não está registrado como estação.');
  end if;

  select funcionario_id, ambiguo into v_func, v_amb from public.ponto_quem_tem_o_pin(v_empresa, p_pin);
  if v_func is null or v_amb then
    perform public.ponto_registrar_tentativa(v_empresa, null, null, null, 'pin_invalido');
    return jsonb_build_object('ok', false, 'mensagem', 'PIN não encontrado.');
  end if;

  select display_name into v_nome from staff_members where user_id = v_func;
  return jsonb_build_object('ok', true, 'empresa', v_empresa, 'func', v_func, 'nome', v_nome);
end
$f$;
revoke all on function public.caixa_quem(text, text) from public, anon, authenticated;

-- Quanto saiu no mês corrente (hora de São Paulo; vira sozinho no dia 1).
create or replace function public.caixa_saldo(p_empresa uuid)
returns jsonb
language sql stable security definer set search_path to 'public'
as $f$
  with ini as (
    select (date_trunc('month', now() at time zone 'America/Sao_Paulo')) at time zone 'America/Sao_Paulo' as t
  ), v as (
    select coalesce((select limite_mensal from caixa_config where empresa_id = p_empresa), 1000) as limite,
           coalesce((select sum(valor) from caixa_retiradas r, ini
                     where r.empresa_id = p_empresa and r.cancelada_em is null and r.created_at >= ini.t), 0) as retirado
  )
  select jsonb_build_object(
    'limite', v.limite, 'retirado', v.retirado, 'restante', v.limite - v.retirado,
    'mes', to_char(now() at time zone 'America/Sao_Paulo', 'MM/YYYY')
  ) from v
$f$;
revoke all on function public.caixa_saldo(uuid) from public, anon, authenticated;

create or replace function public.ponto_caixa_consultar(p_pin text, p_estacao_token text)
returns jsonb
language plpgsql security definer set search_path to 'public', 'extensions'
as $f$
declare
  v_q jsonb := public.caixa_quem(p_pin, p_estacao_token);
  v_ultimas jsonb;
begin
  if not (v_q ->> 'ok')::boolean then return v_q; end if;

  select coalesce(jsonb_agg(jsonb_build_object('em', x.created_at, 'valor', x.valor, 'por', x.por) order by x.created_at desc), '[]')
  into v_ultimas
  from (
    select r.created_at, r.valor, split_part(coalesce(sm.display_name, ''), ' ', 1) as por
    from caixa_retiradas r left join staff_members sm on sm.user_id = r.lancado_por
    where r.empresa_id = (v_q ->> 'empresa')::uuid and r.cancelada_em is null
      and r.created_at >= (date_trunc('month', now() at time zone 'America/Sao_Paulo')) at time zone 'America/Sao_Paulo'
    order by r.created_at desc limit 5
  ) x;

  return jsonb_build_object('ok', true) || public.caixa_saldo((v_q ->> 'empresa')::uuid)
    || jsonb_build_object('ultimas', v_ultimas);
end
$f$;
revoke all on function public.ponto_caixa_consultar(text, text) from public;
grant execute on function public.ponto_caixa_consultar(text, text) to anon, authenticated;

create or replace function public.ponto_caixa_lancar(
  p_pin text, p_estacao_token text, p_valor numeric, p_observacao text default null
) returns jsonb
language plpgsql security definer set search_path to 'public', 'extensions'
as $f$
declare
  v_q jsonb := public.caixa_quem(p_pin, p_estacao_token);
  v_empresa uuid;
  v_func uuid;
  v_valor numeric(12,2);
  v_obs text := nullif(btrim(coalesce(p_observacao, '')), '');
  v_saldo jsonb;
begin
  if not (v_q ->> 'ok')::boolean then return v_q; end if;
  v_empresa := (v_q ->> 'empresa')::uuid;
  v_func := (v_q ->> 'func')::uuid;

  if p_valor is null or p_valor <= 0 or p_valor > 50000 then
    return jsonb_build_object('ok', false, 'mensagem', 'Digite um valor maior que zero.');
  end if;
  v_valor := round(p_valor, 2);

  -- Toque duplo: mesmo valor da mesma pessoa em 2 minutos não entra de novo.
  if exists (select 1 from caixa_retiradas
             where empresa_id = v_empresa and lancado_por = v_func and valor = v_valor
               and cancelada_em is null and created_at > now() - interval '2 minutes') then
    v_saldo := public.caixa_saldo(v_empresa);
    return jsonb_build_object('ok', true, 'ja_existia', true, 'valor', v_valor,
      'mensagem', 'Esse lançamento já estava registrado.') || v_saldo
      || jsonb_build_object('passou', (v_saldo ->> 'restante')::numeric < 0);
  end if;

  insert into caixa_retiradas (empresa_id, valor, observacao, lancado_por)
  values (v_empresa, v_valor, v_obs, v_func);

  v_saldo := public.caixa_saldo(v_empresa);
  return jsonb_build_object('ok', true, 'valor', v_valor) || v_saldo
    || jsonb_build_object('passou', (v_saldo ->> 'restante')::numeric < 0);
end
$f$;
revoke all on function public.ponto_caixa_lancar(text, text, numeric, text) from public;
grant execute on function public.ponto_caixa_lancar(text, text, numeric, text) to anon, authenticated;

-- Só o administrador: cancelar um lançamento errado (fica registrado quem e por quê).
create or replace function public.caixa_cancelar_retirada(p_id uuid, p_motivo text)
returns jsonb
language plpgsql security definer set search_path to 'public'
as $f$
declare
  v_quem uuid := auth.uid();
  v_n int;
begin
  if not public.is_equipe_admin() then
    return jsonb_build_object('ok', false, 'mensagem', 'Só o administrador cancela.');
  end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 3 then
    return jsonb_build_object('ok', false, 'mensagem', 'Escreva o motivo do cancelamento.');
  end if;
  update caixa_retiradas set cancelada_em = now(), cancelada_por = v_quem, motivo_cancelamento = btrim(p_motivo)
  where id = p_id and cancelada_em is null
    and empresa_id in (select public.equipe_empresas_visiveis());
  get diagnostics v_n = row_count;
  if v_n = 0 then
    return jsonb_build_object('ok', false, 'mensagem', 'Lançamento não encontrado ou já cancelado.');
  end if;
  return jsonb_build_object('ok', true);
end
$f$;
revoke all on function public.caixa_cancelar_retirada(uuid, text) from public, anon;
grant execute on function public.caixa_cancelar_retirada(uuid, text) to authenticated;

create or replace function public.caixa_definir_limite(p_empresa_id uuid, p_limite numeric)
returns jsonb
language plpgsql security definer set search_path to 'public'
as $f$
begin
  if not public.is_equipe_admin() or p_empresa_id not in (select public.equipe_empresas_visiveis()) then
    return jsonb_build_object('ok', false, 'mensagem', 'Só o administrador muda o limite.');
  end if;
  if p_limite is null or p_limite < 0 or p_limite > 1000000 then
    return jsonb_build_object('ok', false, 'mensagem', 'Limite inválido.');
  end if;
  insert into caixa_config (empresa_id, limite_mensal, updated_by)
  values (p_empresa_id, round(p_limite, 2), auth.uid())
  on conflict (empresa_id) do update
    set limite_mensal = excluded.limite_mensal, updated_at = now(), updated_by = excluded.updated_by;
  return jsonb_build_object('ok', true);
end
$f$;
revoke all on function public.caixa_definir_limite(uuid, numeric) from public, anon;
grant execute on function public.caixa_definir_limite(uuid, numeric) to authenticated;
