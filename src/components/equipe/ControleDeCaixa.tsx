import { useCallback, useEffect, useState } from 'react';
import { Banknote } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';

interface Retirada {
  id: string;
  valor: number;
  observacao: string | null;
  created_at: string;
  cancelada_em: string | null;
  motivo_cancelamento: string | null;
  quem: { display_name: string } | null;
}

const reais = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const quando = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

// Início do mês de hoje em São Paulo (o banco usa a mesma regra).
const inicioDoMes = () => {
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }); // AAAA-MM-DD
  return new Date(`${hoje.slice(0, 7)}-01T00:00:00-03:00`);
};

/**
 * Retiradas de dinheiro do caixa lançadas no quiosque (tela escondida).
 * Só administrador. É registro: não impede ninguém de pegar sem lançar.
 */
const ControleDeCaixa = ({ empresaId }: { empresaId: string }) => {
  const { toast } = useToast();
  const [limite, setLimite] = useState(1000);
  const [limiteTexto, setLimiteTexto] = useState('1000');
  const [lista, setLista] = useState<Retirada[]>([]);
  const [cancelando, setCancelando] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    const desde = new Date(inicioDoMes().getTime() - 62 * 24 * 60 * 60 * 1000).toISOString();
    const [cfg, ret] = await Promise.all([
      supabase.from('caixa_config').select('limite_mensal').eq('empresa_id', empresaId).maybeSingle(),
      supabase
        .from('caixa_retiradas')
        .select(
          'id, valor, observacao, created_at, cancelada_em, motivo_cancelamento, quem:staff_members!caixa_retiradas_lancado_por_fkey(display_name)'
        )
        .eq('empresa_id', empresaId)
        .gte('created_at', desde)
        .order('created_at', { ascending: false }),
    ]);
    const l = Number(cfg.data?.limite_mensal ?? 1000);
    setLimite(l);
    setLimiteTexto(String(l));
    if (!ret.error) setLista((ret.data ?? []) as unknown as Retirada[]);
  }, [empresaId]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const inicio = inicioDoMes().getTime();
  const doMes = lista.filter((r) => !r.cancelada_em && new Date(r.created_at).getTime() >= inicio);
  const retirado = doMes.reduce((s, r) => s + Number(r.valor), 0);
  const restante = limite - retirado;

  const salvarLimite = async () => {
    const n = Number(limiteTexto.replace(',', '.'));
    if (!Number.isFinite(n) || n < 0) {
      toast({ title: 'Limite inválido', variant: 'destructive' });
      return;
    }
    setOcupado(true);
    const { data, error } = await supabase.rpc('caixa_definir_limite', { p_empresa_id: empresaId, p_limite: n });
    setOcupado(false);
    const r = data as unknown as { ok: boolean; mensagem?: string } | null;
    if (error || !r?.ok) {
      toast({ title: 'Não foi possível', description: r?.mensagem ?? error?.message, variant: 'destructive' });
      return;
    }
    toast({ title: 'Limite salvo' });
    carregar();
  };

  const cancelar = async (id: string) => {
    setOcupado(true);
    const { data, error } = await supabase.rpc('caixa_cancelar_retirada', { p_id: id, p_motivo: motivo });
    setOcupado(false);
    const r = data as unknown as { ok: boolean; mensagem?: string } | null;
    if (error || !r?.ok) {
      toast({ title: 'Não foi possível', description: r?.mensagem ?? error?.message, variant: 'destructive' });
      return;
    }
    toast({ title: 'Lançamento cancelado' });
    setCancelando(null);
    setMotivo('');
    carregar();
  };

  return (
    <Card className="bg-[#12121a] border-blue-500/20 text-white mb-6">
      <CardContent className="pt-6">
        <details>
          <summary className="flex cursor-pointer items-center gap-2 text-sm text-white">
            <Banknote className="h-4 w-4 text-blue-400" />
            Controle de caixa
            <span className={`ml-2 font-mono ${restante < 0 ? 'text-[#ff8a7a]' : 'text-blue-300'}`}>
              {restante < 0 ? `passou ${reais(-restante)}` : `restam ${reais(restante)}`}
            </span>
          </summary>

          <p className="mt-3 text-xs text-blue-300/50">
            Retirado neste mês: {reais(retirado)} de {reais(limite)}. Volta a zero no dia 1. É só registro:
            não impede ninguém de pegar sem lançar.
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-xs text-blue-300/70">Limite do mês (R$):</span>
            <Input
              value={limiteTexto}
              onChange={(e) => setLimiteTexto(e.target.value)}
              inputMode="decimal"
              aria-label="Limite mensal"
              className="h-9 w-28 bg-[#0c0c14] border-blue-500/20 text-white"
            />
            <Button size="sm" className="h-9 bg-blue-600 hover:bg-blue-500" disabled={ocupado} onClick={salvarLimite}>
              Salvar limite
            </Button>
          </div>

          {lista.length === 0 ? (
            <p className="mt-4 text-sm text-blue-300/60">Nenhuma retirada lançada ainda.</p>
          ) : (
            <ul className="mt-4 divide-y divide-blue-500/10">
              {lista.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
                  <span className="font-mono text-xs text-blue-300/70">{quando(r.created_at)}</span>
                  <span className={`font-mono tabular-nums ${r.cancelada_em ? 'text-blue-300/40 line-through' : ''}`}>
                    {reais(Number(r.valor))}
                  </span>
                  <span className="min-w-0 flex-1 text-blue-300/70">
                    {r.quem?.display_name ?? '—'}
                    {r.observacao && ` · ${r.observacao}`}
                    {r.cancelada_em && ` · cancelado (${r.motivo_cancelamento})`}
                  </span>
                  {!r.cancelada_em &&
                    (cancelando === r.id ? (
                      <>
                        <Input
                          value={motivo}
                          onChange={(e) => setMotivo(e.target.value)}
                          placeholder="Motivo do cancelamento"
                          aria-label="Motivo do cancelamento"
                          className="h-9 w-52 bg-[#0c0c14] border-blue-500/20 text-white"
                        />
                        <Button
                          size="sm"
                          className="h-9 bg-[#C0392B] hover:bg-[#C0392B]/80"
                          disabled={ocupado}
                          onClick={() => cancelar(r.id)}
                        >
                          Confirmar
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-9 text-blue-300/70 hover:text-white hover:bg-blue-500/10"
                          onClick={() => setCancelando(null)}
                        >
                          Voltar
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-9 border-[#C0392B]/40 text-[#ff8a7a] hover:bg-[#C0392B]/10 hover:text-white"
                        onClick={() => {
                          setCancelando(r.id);
                          setMotivo('');
                        }}
                      >
                        Cancelar
                      </Button>
                    ))}
                </li>
              ))}
            </ul>
          )}
        </details>
      </CardContent>
    </Card>
  );
};

export default ControleDeCaixa;
