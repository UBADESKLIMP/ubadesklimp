-- Ponto pelo QR fora do Wi-Fi da loja (4G): a batida não entra no ponto, vira um
-- pedido com a hora do servidor. Só o administrador autoriza (aí a marcação é
-- criada com a hora do pedido) ou recusa. Nada de fora da rede vale sozinho.

create table public.ponto_pedidos_batida (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id),
  funcionario_id uuid not null references public.staff_members(user_id),
  tipo public.ponto_marcacao_tipo not null,
  pedido_em timestamptz not null default now(),
  -- 'proprio': a pessoa bateu; 'abertura': quem abriu a loja marcou quem estava na porta
  origem text not null check (origem in ('proprio', 'abertura')),
  pedido_por uuid not null references public.staff_members(user_id),
  local_id uuid references public.ponto_locais(id),
  aparelho_hash text,
  ip inet,
  user_agent text,
  status text not null default 'pendente' check (status in ('pendente', 'autorizada', 'recusada')),
  decidido_por uuid references public.staff_members(user_id),
  decidido_em timestamptz,
  motivo_recusa text,
  marcacao_id uuid references public.ponto_marcacoes(id)
);

create index ponto_pedidos_batida_empresa_idx on public.ponto_pedidos_batida (empresa_id, status, pedido_em);
create index ponto_pedidos_batida_pessoa_idx on public.ponto_pedidos_batida (funcionario_id, pedido_em);

alter table public.ponto_pedidos_batida enable row level security;
-- Gravar é só pelas funções abaixo.
revoke all on public.ponto_pedidos_batida from anon, authenticated;
grant select on public.ponto_pedidos_batida to authenticated;
create policy "Admin lê pedidos de batida" on public.ponto_pedidos_batida
  for select to authenticated
  using (public.is_equipe_admin() and empresa_id in (select public.equipe_empresas_visiveis()));

-- Para decidir a próxima batida, o pedido pendente conta como batida feita.
create or replace function public.ponto_tipos_do_dia(p_funcionario_id uuid, p_data date)
returns table (tipo public.ponto_marcacao_tipo)
language sql stable security definer set search_path to 'public'
as $$
  select m.tipo from ponto_marcacoes m
  where m.funcionario_id = p_funcionario_id and m.substituida_por is null
    and (m.registrado_em at time zone 'America/Sao_Paulo')::date = p_data
  union all
  select p.tipo from ponto_pedidos_batida p
  where p.funcionario_id = p_funcionario_id and p.status = 'pendente'
    and (p.pedido_em at time zone 'America/Sao_Paulo')::date = p_data
$$;
revoke all on function public.ponto_tipos_do_dia(uuid, date) from public, anon, authenticated;

do $migracao$
declare
  v_funcao text;
  v_def text;
  v_novo text;
begin
  foreach v_funcao in array array[
    'public.ponto_proxima_marcacao(uuid)',
    'public.ponto_sequencia_valida(uuid,public.ponto_marcacao_tipo)'
  ] loop
    v_def := replace(pg_get_functiondef(v_funcao::regprocedure), E'\r', '');
    v_novo := regexp_replace(v_def,
      'from ponto_marcacoes\s+where funcionario_id = p_funcionario_id\s+and substituida_por is null\s+and \(registrado_em at time zone ''America/Sao_Paulo''\)::date = v_hoje;',
      'from public.ponto_tipos_do_dia(p_funcionario_id, v_hoje);');
    if v_novo = v_def then raise exception 'trecho não encontrado em %', v_funcao; end if;
    execute v_novo;
  end loop;
end
$migracao$;

-- Freio de PIN para quem chega pelo QR (um PIN tem só 10 mil combinações):
-- 5 erros em 15 min por conexão, e 20 por hora / 50 por dia na loja toda.
-- A trava de transação impede furar o limite com tentativas ao mesmo tempo.
create or replace function public.ponto_qr_pin_travado(p_empresa_id uuid)
returns boolean
language plpgsql security definer set search_path to 'public'
as $$
begin
  perform pg_advisory_xact_lock(hashtext('ponto_qr_pin:' || p_empresa_id::text));
  return (
    select count(*) filter (where ip = public.ponto_ip_origem() and created_at > now() - interval '15 minutes') >= 5
        or count(*) filter (where created_at > now() - interval '1 hour') >= 20
        or count(*) >= 50
    from ponto_tentativas
    where empresa_id = p_empresa_id and motivo = 'pin_invalido' and detalhe like 'qr%'
      and created_at > now() - interval '1 day'
  );
end
$$;
revoke all on function public.ponto_qr_pin_travado(uuid) from public, anon, authenticated;

-- O mesmo freio nas duas funções do QR que já existiam.
do $migracao$
declare
  v_def text;
  v_novo text;
  v_freio text := $t$return jsonb_build_object('ok', false, 'motivo', 'rate_limit',
      'mensagem', 'Muitas tentativas com PIN errado. Espere um pouco e tente de novo.');
  end if;
$t$;
begin
  v_def := replace(pg_get_functiondef('public.ponto_dispositivo_por_pin(text,text,text,text,boolean)'::regprocedure), E'\r', '');
  v_novo := regexp_replace(v_def, '(\n\s*select funcionario_id, ambiguo into v_func, v_amb)',
    E'\n  if public.ponto_qr_pin_travado(v_empresa) then\n    ' || v_freio || '\1');
  if v_novo = v_def then raise exception 'ponto_dispositivo_por_pin: busca do PIN não encontrada'; end if;
  v_def := v_novo;
  v_novo := replace(v_def,
    $t$perform public.ponto_registrar_tentativa(v_empresa, null, null, null, 'pin_invalido');$t$,
    $t$perform public.ponto_registrar_tentativa(v_empresa, null, null, null, 'pin_invalido', 'qr');$t$);
  if v_novo = v_def then raise exception 'ponto_dispositivo_por_pin: registro de tentativa não encontrado'; end if;
  execute v_novo;

  v_def := replace(pg_get_functiondef('public.ponto_registrar_por_pin(text,text,text,text,public.ponto_marcacao_tipo)'::regprocedure), E'\r', '');
  v_novo := regexp_replace(v_def, '(\n\s*select funcionario_id, ambiguo into v_func, v_amb)',
    E'\n  if p_estacao_token is null and public.ponto_qr_pin_travado(v_empresa) then\n    ' || v_freio || '\1');
  if v_novo = v_def then raise exception 'ponto_registrar_por_pin: busca do PIN não encontrada'; end if;
  v_def := v_novo;
  v_novo := replace(v_def,
    $t$perform public.ponto_registrar_tentativa(v_empresa, null, null, p_tipo, 'pin_invalido');$t$,
    $t$perform public.ponto_registrar_tentativa(v_empresa, null, null, p_tipo, 'pin_invalido',
      case when p_estacao_token is null then 'qr' end);$t$);
  if v_novo = v_def then raise exception 'ponto_registrar_por_pin: registro de tentativa não encontrado'; end if;
  execute v_novo;
end
$migracao$;

-- O contexto do QR deixa de devolver a lista de nomes (a tela nunca usou).
create or replace function public.ponto_qr_contexto(p_qr_token text)
returns jsonb
language plpgsql security definer set search_path to 'public', 'extensions'
as $function$
declare
  v_local record;
begin
  select l.id, l.nome, l.empresa_id, l.marcacoes_permitidas
  into v_local
  from ponto_locais l
  where l.qr_token_hash = encode(digest(p_qr_token, 'sha256'), 'hex')
    and l.tipo = 'qr' and l.ativo;

  if v_local is null then
    return jsonb_build_object('ok', false, 'motivo', 'token_qr_invalido',
      'mensagem', 'Este QR não vale mais. Peça o novo pro gestor.');
  end if;

  return jsonb_build_object(
    'ok', true,
    'local_id', v_local.id,
    'local', v_local.nome,
    'empresa_id', v_local.empresa_id,
    'marcacoes', to_jsonb(v_local.marcacoes_permitidas),
    'rede_ok', exists (select 1 from ponto_redes
                       where empresa_id = v_local.empresa_id and ativo and ip = public.ponto_ip_origem())
  );
end;
$function$;

-- Confere QR, freio, PIN, conta e rede. Serve para pedir batida e abrir a loja.
create or replace function public.ponto_qr_quem_pede(p_pin text, p_qr_token text)
returns jsonb
language plpgsql security definer set search_path to 'public', 'extensions'
as $function$
declare
  v_local record;
  v_func uuid;
  v_amb boolean;
  v_pessoa record;
begin
  select id, empresa_id into v_local from ponto_locais
  where qr_token_hash = encode(digest(p_qr_token, 'sha256'), 'hex') and tipo = 'qr' and ativo;

  if v_local.id is null then
    return jsonb_build_object('ok', false, 'motivo', 'token_qr_invalido',
      'mensagem', 'Este QR não vale mais. Peça o novo pro gestor.');
  end if;

  if public.ponto_qr_pin_travado(v_local.empresa_id) then
    return jsonb_build_object('ok', false, 'motivo', 'rate_limit',
      'mensagem', 'Muitas tentativas com PIN errado. Espere um pouco e tente de novo.');
  end if;

  select funcionario_id, ambiguo into v_func, v_amb
  from public.ponto_quem_tem_o_pin(v_local.empresa_id, p_pin);

  if v_func is null or v_amb then
    perform public.ponto_registrar_tentativa(v_local.empresa_id, null, v_local.id, null, 'pin_invalido',
      case when v_amb then 'qr, PIN repetido' else 'qr' end);
    return jsonb_build_object('ok', false, 'motivo', 'pin_invalido',
      'mensagem', case when v_amb then 'Esse PIN está com mais de uma pessoa. Peça pro gestor trocar o seu.'
                  else 'PIN não encontrado.' end);
  end if;

  select display_name, bloqueado_em into v_pessoa from staff_members where user_id = v_func;

  if v_pessoa.bloqueado_em is not null then
    return jsonb_build_object('ok', false, 'motivo', 'conta_bloqueada',
      'mensagem', 'Sua conta está bloqueada. Peça pro gestor liberar.');
  end if;

  -- Na rede da loja vale o fluxo normal, sem pedido.
  if exists (select 1 from ponto_redes
             where empresa_id = v_local.empresa_id and ativo and ip = public.ponto_ip_origem()) then
    return jsonb_build_object('ok', false, 'motivo', 'na_rede',
      'mensagem', 'Você está no Wi-Fi da loja. Abra o QR de novo e bata normalmente.');
  end if;

  return jsonb_build_object('ok', true, 'funcionario_id', v_func, 'nome', v_pessoa.display_name,
    'empresa_id', v_local.empresa_id, 'local_id', v_local.id);
end;
$function$;
revoke all on function public.ponto_qr_quem_pede(text, text) from public, anon, authenticated;

create or replace function public.ponto_qr_pedir_batida(p_pin text, p_qr_token text, p_device_id text)
returns jsonb
language plpgsql security definer set search_path to 'public', 'extensions'
as $function$
declare
  v_quem jsonb := public.ponto_qr_quem_pede(p_pin, p_qr_token);
  v_func uuid;
  v_empresa uuid;
  v_tipo public.ponto_marcacao_tipo;
  v_recente record;
begin
  if not (v_quem ->> 'ok')::boolean then return v_quem; end if;
  v_func := (v_quem ->> 'funcionario_id')::uuid;
  v_empresa := (v_quem ->> 'empresa_id')::uuid;

  -- Escanear duas vezes seguidas não pode virar entrada e saída do almoço.
  select tipo, pedido_em into v_recente from ponto_pedidos_batida
  where funcionario_id = v_func and status = 'pendente'
    and pedido_em > now() - make_interval(mins => public.ponto_config_int(v_empresa, 'ignorar_repetida_min', 2))
  order by pedido_em desc limit 1;

  if v_recente.tipo is not null then
    return jsonb_build_object('ok', true, 'ignorada', true, 'nome', v_quem ->> 'nome',
      'tipo', v_recente.tipo, 'registrado_em', v_recente.pedido_em,
      'mensagem', 'Seu pedido já foi enviado. Não precisa mandar de novo.');
  end if;

  v_tipo := public.ponto_proxima_marcacao(v_func);

  if not public.ponto_sequencia_valida(v_func, v_tipo) then
    return jsonb_build_object('ok', false, 'motivo', 'sequencia_invalida',
      'mensagem', 'Não há outra batida para hoje. Confira com o administrador.');
  end if;

  insert into ponto_pedidos_batida (
    empresa_id, funcionario_id, tipo, origem, pedido_por, local_id, aparelho_hash, ip, user_agent
  ) values (
    v_empresa, v_func, v_tipo, 'proprio', v_func, (v_quem ->> 'local_id')::uuid,
    encode(digest(coalesce(p_device_id, ''), 'sha256'), 'hex'),
    public.ponto_ip_origem(), public.ponto_user_agent()
  );

  return jsonb_build_object('ok', true, 'nome', v_quem ->> 'nome', 'tipo', v_tipo, 'registrado_em', now(),
    'mensagem', 'Aguardando o administrador autorizar.');
end;
$function$;

-- Sem p_funcionarios devolve a lista de quem ainda não tem entrada; com a lista,
-- cria os pedidos (o de quem abre entra junto), todos com a mesma hora.
create or replace function public.ponto_qr_abrir_loja(
  p_pin text, p_qr_token text, p_device_id text, p_funcionarios uuid[] default null
) returns jsonb
language plpgsql security definer set search_path to 'public', 'extensions'
as $function$
declare
  v_quem jsonb := public.ponto_qr_quem_pede(p_pin, p_qr_token);
  v_resp uuid;
  v_empresa uuid;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_limite timestamptz;
  v_pessoas jsonb;
  v_criados int;
begin
  if not (v_quem ->> 'ok')::boolean then return v_quem; end if;
  v_resp := (v_quem ->> 'funcionario_id')::uuid;
  v_empresa := (v_quem ->> 'empresa_id')::uuid;

  if not public.ponto_tem_permissao(v_resp, 'abertura_coletiva') then
    perform public.ponto_registrar_tentativa(v_empresa, v_resp, null, null, 'sem_permissao');
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao', 'mensagem', 'Este PIN não abre a loja.');
  end if;

  v_limite := now() - make_interval(mins => public.ponto_config_int(v_empresa, 'janela_abertura_coletiva_min', 10));
  if exists (select 1 from equipe_aberturas a
             where a.empresa_id = v_empresa and a.data = v_hoje and a.created_at < v_limite)
     or exists (select 1 from ponto_pedidos_batida p
                where p.empresa_id = v_empresa and p.origem = 'abertura' and p.status <> 'recusada'
                  and (p.pedido_em at time zone 'America/Sao_Paulo')::date = v_hoje and p.pedido_em < v_limite) then
    return jsonb_build_object('ok', false, 'motivo', 'fora_da_janela',
      'mensagem', 'A loja já foi aberta hoje. Quem ainda não bateu a entrada usa o próprio PIN.');
  end if;

  if p_funcionarios is null then
    select coalesce(jsonb_agg(jsonb_build_object('funcionario_id', sm.user_id, 'nome', sm.display_name)
                              order by sm.display_name), '[]'::jsonb)
    into v_pessoas
    from staff_members sm
    where sm.empresa_id = v_empresa and sm.user_id <> v_resp
      and sm.desligado_em is null and not sm.fora_do_ponto
      and public.ponto_sequencia_valida(sm.user_id, 'entrada');
    return jsonb_build_object('ok', true, 'nome', v_quem ->> 'nome', 'pendentes', v_pessoas);
  end if;

  insert into ponto_pedidos_batida (
    empresa_id, funcionario_id, tipo, origem, pedido_por, local_id, aparelho_hash, ip, user_agent
  )
  select v_empresa, sm.user_id, 'entrada', 'abertura', v_resp, (v_quem ->> 'local_id')::uuid,
         encode(digest(coalesce(p_device_id, ''), 'sha256'), 'hex'),
         public.ponto_ip_origem(), public.ponto_user_agent()
  from staff_members sm
  where sm.empresa_id = v_empresa
    and (sm.user_id = v_resp or sm.user_id = any (p_funcionarios))
    and sm.desligado_em is null and not sm.fora_do_ponto
    and public.ponto_sequencia_valida(sm.user_id, 'entrada');
  get diagnostics v_criados = row_count;

  return jsonb_build_object('ok', true, 'nome', v_quem ->> 'nome', 'criados', v_criados, 'registrado_em', now());
end;
$function$;

create or replace function public.ponto_decidir_pedido(p_pedido_id uuid, p_autorizar boolean, p_motivo text default null)
returns jsonb
language plpgsql security definer set search_path to 'public', 'extensions'
as $function$
declare
  v_p public.ponto_pedidos_batida;
  v_dia date;
  v_anterior timestamptz;
  v_abertura boolean;
  v_por_outro boolean;
  v_hash_anterior text;
  v_hash text;
  v_id uuid;
begin
  if not public.is_equipe_admin() then
    raise exception 'Só o administrador autoriza batida feita fora do Wi-Fi.';
  end if;

  select * into v_p from ponto_pedidos_batida where id = p_pedido_id for update;

  if v_p.id is null or v_p.empresa_id not in (select equipe_empresas_visiveis()) then
    return jsonb_build_object('ok', false, 'mensagem', 'Pedido não encontrado.');
  end if;
  if v_p.status <> 'pendente' then
    return jsonb_build_object('ok', false, 'mensagem', 'Esse pedido já foi decidido.');
  end if;

  if not p_autorizar then
    update ponto_pedidos_batida
    set status = 'recusada', decidido_por = auth.uid(), decidido_em = now(),
        motivo_recusa = nullif(trim(p_motivo), '')
    where id = v_p.id;
    return jsonb_build_object('ok', true);
  end if;

  v_dia := (v_p.pedido_em at time zone 'America/Sao_Paulo')::date;

  -- Na ordem do dia: o atraso da volta é medido contra a saída já autorizada.
  select min(pedido_em) into v_anterior from ponto_pedidos_batida
  where funcionario_id = v_p.funcionario_id and status = 'pendente' and pedido_em < v_p.pedido_em
    and (pedido_em at time zone 'America/Sao_Paulo')::date = v_dia;
  if v_anterior is not null then
    return jsonb_build_object('ok', false, 'mensagem', format('Decida antes o pedido das %s dessa pessoa.',
      to_char(v_anterior at time zone 'America/Sao_Paulo', 'HH24:MI')));
  end if;

  if v_p.tipo not in ('saida_pausa', 'retorno_pausa') and exists (
    select 1 from ponto_marcacoes
    where funcionario_id = v_p.funcionario_id and tipo = v_p.tipo and substituida_por is null
      and (registrado_em at time zone 'America/Sao_Paulo')::date = v_dia
  ) then
    return jsonb_build_object('ok', false, 'mensagem',
      'Essa batida já existe no dia (feita no balcão ou lançada). Recuse este pedido.');
  end if;

  v_abertura := v_p.origem = 'abertura';
  v_por_outro := v_p.pedido_por <> v_p.funcionario_id;

  -- A abertura precisa existir antes da marcação: o cálculo de atraso usa.
  if v_abertura then
    insert into equipe_aberturas (empresa_id, data, hora_abertura, motivo, registrado_por)
    values (v_p.empresa_id, v_dia, (v_p.pedido_em at time zone 'America/Sao_Paulo')::time,
            'Aberta pelo QR, fora do Wi-Fi', v_p.pedido_por)
    on conflict (empresa_id, data) do nothing;

    if v_por_outro then
      insert into equipe_abertura_presentes (empresa_id, data, colaborador_id, hora_chegada_porta, registrado_por)
      values (v_p.empresa_id, v_dia, v_p.funcionario_id,
              (v_p.pedido_em at time zone 'America/Sao_Paulo')::time, v_p.pedido_por)
      on conflict (empresa_id, data, colaborador_id) do nothing;
    end if;
  end if;

  v_hash_anterior := public.ponto_ultimo_hash(v_p.empresa_id);
  v_hash := public.ponto_calcular_hash(v_p.empresa_id, v_p.funcionario_id, v_p.tipo::text, v_p.pedido_em, v_hash_anterior);

  insert into ponto_marcacoes (
    empresa_id, funcionario_id, tipo, registrado_em, local_id, origem, marcado_por, confirmacao,
    estava_na_porta, motivo_lancamento, ip, user_agent, hash, hash_anterior
  ) values (
    v_p.empresa_id, v_p.funcionario_id, v_p.tipo, v_p.pedido_em, v_p.local_id,
    case when v_por_outro then 'abertura_coletiva' else 'individual' end::public.ponto_origem,
    case when v_por_outro then v_p.pedido_por end,
    case when v_por_outro then 'pendente' else 'na' end::public.ponto_confirmacao,
    v_por_outro, 'Pelo QR fora do Wi-Fi, autorizada pelo administrador',
    v_p.ip, v_p.user_agent, v_hash, v_hash_anterior
  ) returning id into v_id;

  update ponto_pedidos_batida
  set status = 'autorizada', decidido_por = auth.uid(), decidido_em = now(), marcacao_id = v_id
  where id = v_p.id;

  return jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.ponto_qr_pedir_batida(text, text, text) from public;
revoke all on function public.ponto_qr_abrir_loja(text, text, text, uuid[]) from public;
revoke all on function public.ponto_decidir_pedido(uuid, boolean, text) from public, anon;
grant execute on function public.ponto_qr_pedir_batida(text, text, text) to anon, authenticated;
grant execute on function public.ponto_qr_abrir_loja(text, text, text, uuid[]) to anon, authenticated;
grant execute on function public.ponto_decidir_pedido(uuid, boolean, text) to authenticated;
