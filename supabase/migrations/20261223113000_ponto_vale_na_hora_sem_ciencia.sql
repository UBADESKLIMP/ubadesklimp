-- Decisão do dono (23/12): o que o gestor/admin aprova ou edita é oficial na
-- hora, sem esperar ciência do funcionário (a equipe não entra no sistema).
-- Perde-se a concordância registrada da pessoa; quem mudou e quando continua
-- gravado. Para voltar atrás: restaurar ponto_exige_ciencia e tirar o gatilho.
create or replace function public.ponto_exige_ciencia()
returns boolean language sql stable security definer set search_path = public as $$
  select false
$$;

create or replace function public.equipe_trg_justificativa_sem_ciencia()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.status = 'aguardando_ciencia' then
    new.status := 'concluida';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_equipe_just_ponto_sem_ciencia on public.equipe_justificativas_ponto;
create trigger trg_equipe_just_ponto_sem_ciencia
  before insert or update on public.equipe_justificativas_ponto
  for each row execute function public.equipe_trg_justificativa_sem_ciencia();

-- O que já estava parado.
update public.equipe_justificativas_ponto set status = 'concluida'
where status = 'aguardando_ciencia';

update public.ponto_marcacoes set confirmacao = 'confirmada_por_prazo'
where confirmacao = 'pendente' and substituida_por is null;
