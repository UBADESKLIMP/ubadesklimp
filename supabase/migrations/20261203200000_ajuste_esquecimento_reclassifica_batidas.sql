-- Esqueci de bater: aprovar agora conserta o dia mesmo quando as batidas
-- seguintes ficaram com o tipo "adiantado".
--
-- Caso real (Bianca, 01/12): esqueceu a saída do almoço (11:36). A volta (14:03)
-- foi gravada como "saída para o almoço" e a saída (18:02) como "retorno do
-- almoço". Ao aprovar, o ajuste via "já existe saída para o almoço no dia" e
-- não fazia nada. Agora, quando as batidas depois da hora esquecida ocupam
-- exatamente os tipos em sequência a partir do esquecido, cada uma passa para o
-- tipo seguinte (de trás para frente) e a esquecida entra. A batida antiga fica
-- guardada, marcada como substituída. Se a sequência não bate, não mexe em nada.

create or replace function public.ponto_aplicar_ajuste_na_marcacao(p_justificativa_id uuid)
returns void
language plpgsql security definer set search_path to 'public', 'extensions'
as $function$
declare
  j record;
  jm record;
  v_tipo public.ponto_marcacao_tipo;
  v_quando timestamptz;
  v_hash_anterior text;
  v_hash text;
  v_id uuid;
  v_antiga record;
  v_outra uuid;
  v_hora time;
  v_data date;
  v_quem uuid;
  v_cadeia text[] := array['entrada', 'saida_almoco', 'retorno_almoco', 'saida'];
  v_idx int;
  v_ids uuid[];
  v_n int;
  v_k int;
  v_ok boolean;
  v_m record;
  v_novo_tipo text;
  v_reclassificou boolean;
begin
  select * into j from equipe_justificativas_ponto where id = p_justificativa_id;
  if j.id is null then
    return;
  end if;

  v_quem := coalesce(auth.uid(), j.decidido_por, j.criado_por);

  -- ------------------------------------------------ esqueci de bater: lança a batida
  if j.tipo = 'esquecimento' then
    for jm in select * from equipe_justificativa_marcacoes where justificativa_id = j.id loop
      v_tipo := public.ponto_tipo_do_ajuste(jm.marcacao);
      v_quando := (j.data + jm.horario) at time zone 'America/Sao_Paulo';

      -- Hora que ainda não chegou não vira batida.
      if v_quando > now() + interval '1 minute' then
        continue;
      end if;

      -- Já existe essa batida no dia (aprovou duas vezes, ou a pessoa bateu depois).
      if exists (
        select 1 from ponto_marcacoes m
        where m.funcionario_id = j.colaborador_id and m.tipo = v_tipo
          and m.substituida_por is null
          and (m.registrado_em at time zone 'America/Sao_Paulo')::date = j.data
      ) then
        v_reclassificou := false;
        v_idx := array_position(v_cadeia, v_tipo::text);

        -- Só vale se a batida do mesmo tipo é POSTERIOR à esquecida: as seguintes
        -- ficaram deslocadas uma casa.
        if v_idx is not null and exists (
          select 1 from ponto_marcacoes m
          where m.funcionario_id = j.colaborador_id and m.tipo = v_tipo
            and m.substituida_por is null and m.registrado_em > v_quando
            and (m.registrado_em at time zone 'America/Sao_Paulo')::date = j.data
        ) then
          select array_agg(m.id order by m.registrado_em) into v_ids
          from ponto_marcacoes m
          where m.funcionario_id = j.colaborador_id and m.substituida_por is null
            and m.tipo::text = any (v_cadeia) and m.registrado_em > v_quando
            and (m.registrado_em at time zone 'America/Sao_Paulo')::date = j.data;

          v_n := coalesce(array_length(v_ids, 1), 0);
          v_ok := v_n > 0 and v_idx + v_n <= array_length(v_cadeia, 1);

          -- A k-ésima batida depois da esquecida tem de estar no tipo v_idx+k-1.
          if v_ok then
            for v_k in 1 .. v_n loop
              if (select m.tipo::text from ponto_marcacoes m where m.id = v_ids[v_k]) is distinct from v_cadeia[v_idx + v_k - 1] then
                v_ok := false;
              end if;
            end loop;
          end if;

          if v_ok then
            -- De trás para frente: cada uma ocupa o lugar que acabou de ficar livre.
            for v_k in reverse v_n .. 1 loop
              select * into v_m from ponto_marcacoes where id = v_ids[v_k];
              v_novo_tipo := v_cadeia[v_idx + v_k];

              v_hash_anterior := public.ponto_ultimo_hash(v_m.empresa_id);
              v_hash := public.ponto_calcular_hash(
                v_m.empresa_id, v_m.funcionario_id, v_novo_tipo, v_m.registrado_em, v_hash_anterior);

              insert into ponto_marcacoes (
                empresa_id, funcionario_id, tipo, registrado_em, local_id, estacao_id,
                origem, marcado_por, confirmacao, motivo_lancamento, estava_na_porta,
                ip, user_agent, hash, hash_anterior
              ) values (
                v_m.empresa_id, v_m.funcionario_id, v_novo_tipo::public.ponto_marcacao_tipo,
                v_m.registrado_em, v_m.local_id, v_m.estacao_id,
                'correcao', v_quem, 'confirmada',
                left('Ajuste aprovado (batida reclassificada): ' || j.motivo, 300),
                v_m.estava_na_porta,
                public.ponto_ip_origem(), public.ponto_user_agent(), v_hash, v_hash_anterior
              ) returning id into v_id;

              update ponto_marcacoes set substituida_por = v_id where id = v_m.id;
            end loop;
            v_reclassificou := true;
          end if;
        end if;

        if not v_reclassificou then
          continue;
        end if;
      end if;

      v_hash_anterior := public.ponto_ultimo_hash(j.empresa_id);
      v_hash := public.ponto_calcular_hash(j.empresa_id, j.colaborador_id, v_tipo::text, v_quando, v_hash_anterior);

      insert into ponto_marcacoes (
        empresa_id, funcionario_id, tipo, registrado_em, origem, marcado_por,
        confirmacao, motivo_lancamento, ip, user_agent, hash, hash_anterior
      ) values (
        j.empresa_id, j.colaborador_id, v_tipo, v_quando, 'lancamento_gestor', v_quem,
        'confirmada', left('Ajuste aprovado: ' || j.motivo, 300),
        public.ponto_ip_origem(), public.ponto_user_agent(), v_hash, v_hash_anterior
      );
    end loop;

  -- ----------------------------------------------- horário errado: substitui a batida
  elsif j.tipo = 'marcacao_incorreta' and j.marcacao_id is not null then
    select * into v_antiga from ponto_marcacoes where id = j.marcacao_id;
    select horario into v_hora from equipe_justificativa_marcacoes
      where justificativa_id = j.id order by horario limit 1;

    if v_antiga.id is not null and v_antiga.substituida_por is null and v_hora is not null then
      v_data := (v_antiga.registrado_em at time zone 'America/Sao_Paulo')::date;
      v_quando := (v_data + v_hora) at time zone 'America/Sao_Paulo';

      if v_quando <= now() + interval '1 minute' then
        -- O atraso do dia foi calculado pela hora antiga: sai da frente para ser
        -- refeito pela nova. Se já teve ciência, fica como está.
        if v_antiga.tipo = 'entrada' then
          begin
            update equipe_atrasos set status = 'substituido'
            where colaborador_id = v_antiga.funcionario_id and data = v_data and status <> 'substituido';
          exception when others then
            null;
          end;
        end if;

        v_hash_anterior := public.ponto_ultimo_hash(v_antiga.empresa_id);
        v_hash := public.ponto_calcular_hash(
          v_antiga.empresa_id, v_antiga.funcionario_id, v_antiga.tipo::text, v_quando, v_hash_anterior);

        insert into ponto_marcacoes (
          empresa_id, funcionario_id, tipo, registrado_em, local_id, estacao_id,
          origem, marcado_por, confirmacao, motivo_lancamento, estava_na_porta,
          ip, user_agent, hash, hash_anterior
        ) values (
          v_antiga.empresa_id, v_antiga.funcionario_id, v_antiga.tipo, v_quando,
          v_antiga.local_id, v_antiga.estacao_id,
          'correcao', v_quem, 'confirmada', left('Ajuste aprovado: ' || j.motivo, 300),
          v_antiga.estava_na_porta,
          public.ponto_ip_origem(), public.ponto_user_agent(), v_hash, v_hash_anterior
        ) returning id into v_id;

        update ponto_marcacoes set substituida_por = v_id where id = v_antiga.id;
      end if;
    end if;

  -- --------------------------------------------------- bati duas vezes: tira a repetida
  elsif j.tipo = 'marcacao_duplicada' and j.marcacao_id is not null then
    select * into v_antiga from ponto_marcacoes where id = j.marcacao_id;

    if v_antiga.id is not null and v_antiga.substituida_por is null then
      select m.id into v_outra
      from ponto_marcacoes m
      where m.funcionario_id = v_antiga.funcionario_id and m.id <> v_antiga.id
        and m.substituida_por is null
        and (m.registrado_em at time zone 'America/Sao_Paulo')::date
            = (v_antiga.registrado_em at time zone 'America/Sao_Paulo')::date
      order by abs(extract(epoch from (m.registrado_em - v_antiga.registrado_em))) limit 1;

      if v_outra is not null then
        update ponto_marcacoes set substituida_por = v_outra where id = v_antiga.id;
      end if;
    end if;
  end if;
end;
$function$;
