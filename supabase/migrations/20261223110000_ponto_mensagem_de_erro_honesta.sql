-- Qualquer erro aparecia como "o mês pode estar fechado". Agora só o mês fechado
-- diz isso, e o erro verdadeiro vai para o log do banco.
do $do$
declare
  f regprocedure;
  d text;
  msg constant text := $m$case when sqlerrm like 'A competência de%' then 'Esse mês já foi fechado. Fale com o gestor.' else 'Não foi possível enviar agora. Tente de novo; se repetir, fale com o gestor.' end$m$;
begin
  foreach f in array array[
    'public.ponto_contestar_por_pin(text,text,date,text,uuid,text,text,text)',
    'public.ponto_saida_almoco_sem_entrada(text,text,text)']::regprocedure[]
  loop
    d := pg_get_functiondef(f);
    d := replace(d, $a$'Não foi possível pedir esse ajuste (o mês desse dia pode já estar fechado). Fale com o gestor.'$a$, msg);
    d := replace(d, $a$'Não foi possível registrar agora (o mês pode estar fechado). Fale com o gestor.'$a$, msg);
    if position(msg in d) = 0 then raise exception 'texto antigo não encontrado em %', f; end if;
    d := replace(d, 'exception when others then', $a$exception when others then
    raise warning 'ponto: % %', sqlstate, sqlerrm;$a$);
    execute d;
  end loop;
end
$do$;
