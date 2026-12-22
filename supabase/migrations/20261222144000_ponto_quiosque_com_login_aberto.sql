-- Pedido de ajuste pelo quiosque falhava quando o computador do ponto estava com
-- o login de alguém aberto: o gatilho via auth.uid() diferente do dono do PIN e
-- recusava. origem='quiosque' só é gravada pelas funções que já conferiram
-- estação + PIN (a tabela não tem policy de insert/update para o cliente).
create or replace function public.equipe_trg_justificativa_identidade()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE'
     and new.atraso_id is not distinct from old.atraso_id
     and new.colaborador_id is not distinct from old.colaborador_id then
    return new;
  end if;

  if auth.uid() is not null
     and new.origem is distinct from 'quiosque'
     and not public.is_equipe_gestor_ou_admin()
     and new.colaborador_id is distinct from auth.uid() then
    raise exception 'Você só pode lançar justificativa em seu próprio nome.'
      using errcode = '42501';
  end if;

  if new.atraso_id is not null and not exists (
    select 1 from public.equipe_atrasos a
    where a.id = new.atraso_id and a.colaborador_id = new.colaborador_id
  ) then
    raise exception 'Esse atraso não pertence a este colaborador.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;
