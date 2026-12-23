-- Lápis do cartão de ponto: o gestor arruma o dia inteiro de uma vez.
-- p_batidas: [{ "id": uuid|null, "tipo": text, "hora": "HH:MM", "apagar": bool }]
-- Só mexe no que vier na lista (batida nova feita enquanto a tela está aberta
-- não é tocada). Nada é apagado de verdade: a tabela é append-only, e batida
-- tirada fica apontando para si mesma, fora de todas as leituras.
-- Tudo ou nada: se um item falhar, nenhum vale.
create or replace function public.ponto_editar_dia(
  p_funcionario_id uuid, p_dia date, p_batidas jsonb, p_motivo text default null
) returns jsonb
language plpgsql security definer set search_path to 'public', 'extensions'
as $function$
declare
  v_empresa uuid;
  b record;
  m public.ponto_marcacoes;
  v_quando timestamptz;
  r jsonb;
  v_n int := 0;
begin
  select empresa_id into v_empresa from staff_members where user_id = p_funcionario_id;

  if not public.is_equipe_gestor_ou_admin()
     or v_empresa is null or v_empresa not in (select equipe_empresas_visiveis()) then
    raise exception 'Só gestor ou admin edita o ponto.';
  end if;

  if exists (select 1 from equipe_fechamentos
             where empresa_id = v_empresa and competencia = date_trunc('month', p_dia)::date) then
    return jsonb_build_object('ok', false, 'mensagem', 'Esse mês já foi fechado.');
  end if;

  if public.ponto_exige_ciencia() and coalesce(btrim(p_motivo), '') = '' then
    return jsonb_build_object('ok', false, 'mensagem', 'Diga por que está mudando.');
  end if;

  begin
    -- 1º tira (e libera o tipo), 2º corrige e lança em ordem de horário.
    for b in
      select * from jsonb_to_recordset(p_batidas) as x(id uuid, tipo text, hora text, apagar boolean)
      order by (coalesce(apagar, false) or id is not null) desc, hora
    loop
      m := null;
      if b.id is not null then
        select * into m from ponto_marcacoes
        where id = b.id and funcionario_id = p_funcionario_id and substituida_por is null
          and (registrado_em at time zone 'America/Sao_Paulo')::date = p_dia;
        if m.id is null then
          raise exception 'As batidas mudaram enquanto você editava. Abra o dia de novo.';
        end if;
      end if;

      -- Sai de cena: apagada, ou mudou de tipo (entra de novo logo abaixo).
      if m.id is not null and (coalesce(b.apagar, false) or m.tipo::text <> b.tipo) then
        update equipe_atrasos set status = 'substituido'
        where colaborador_id = p_funcionario_id and data = p_dia
          and marcacao::text = m.tipo::text and status <> 'substituido';
        update ponto_marcacoes set substituida_por = m.id where id = m.id;
        v_n := v_n + 1;
      end if;
    end loop;

    for b in
      select * from jsonb_to_recordset(p_batidas) as x(id uuid, tipo text, hora text, apagar boolean)
      where not coalesce(apagar, false)
      order by hora
    loop
      v_quando := (p_dia + b.hora::time) at time zone 'America/Sao_Paulo';
      select * into m from ponto_marcacoes where id = b.id;

      if m.id is not null and m.substituida_por is null then
        continue when to_char(m.registrado_em at time zone 'America/Sao_Paulo', 'HH24:MI') = b.hora;
        r := public.ponto_corrigir_marcacao(m.id, v_quando, coalesce(p_motivo, ''));
      else
        r := public.ponto_lancar_marcacao(
          p_funcionario_id, b.tipo::public.ponto_marcacao_tipo, v_quando, coalesce(p_motivo, ''));
      end if;

      if not coalesce((r ->> 'ok')::boolean, false) then
        raise exception '%', r ->> 'mensagem';
      end if;
      v_n := v_n + 1;
    end loop;
  exception when others then
    return jsonb_build_object('ok', false, 'mensagem', sqlerrm);
  end;

  return jsonb_build_object('ok', true, 'mudancas', v_n);
end;
$function$;

revoke all on function public.ponto_editar_dia(uuid, date, jsonb, text) from public, anon;
grant execute on function public.ponto_editar_dia(uuid, date, jsonb, text) to authenticated;
