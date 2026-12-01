import { useCallback, useEffect, useState } from 'react';
import { Smartphone } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { TIPO_LABEL, type MarcacaoTipo } from '@/hooks/usePonto';

interface Pedido {
  id: string;
  funcionario_id: string;
  pedido_por: string;
  tipo: MarcacaoTipo;
  pedido_em: string;
  origem: string;
  status: string;
  aparelho_hash: string | null;
  decidido_em: string | null;
  motivo_recusa: string | null;
  pessoa: { display_name: string } | null;
  quemPediu: { display_name: string } | null;
  quemDecidiu: { display_name: string } | null;
}

const quando = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

const diaDe = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

/**
 * Batidas feitas pelo QR fora do Wi-Fi da loja. Nada disso está no ponto até o
 * administrador autorizar; aí entra com a hora do pedido.
 */
const PedidosDeBatida = ({ empresaId, onDecidido }: { empresaId: string; onDecidido: () => void }) => {
  const { toast } = useToast();
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [recusando, setRecusando] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);

  const carregar = useCallback(async () => {
    const semana = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data, error } = await supabase
      .from('ponto_pedidos_batida')
      .select(
        `id, funcionario_id, pedido_por, tipo, pedido_em, origem, status, aparelho_hash, decidido_em, motivo_recusa,
         pessoa:staff_members!ponto_pedidos_batida_funcionario_id_fkey(display_name),
         quemPediu:staff_members!ponto_pedidos_batida_pedido_por_fkey(display_name),
         quemDecidiu:staff_members!ponto_pedidos_batida_decidido_por_fkey(display_name)`
      )
      .eq('empresa_id', empresaId)
      .or(`status.eq.pendente,pedido_em.gte.${semana}`)
      .order('pedido_em');
    if (!error) setPedidos((data ?? []) as unknown as Pedido[]);
  }, [empresaId]);

  useEffect(() => {
    carregar();
    const t = setInterval(carregar, 60_000);
    return () => clearInterval(t);
  }, [carregar]);

  const decidir = async (id: string, autorizar: boolean) => {
    setEnviando(true);
    const { data, error } = await supabase.rpc('ponto_decidir_pedido', {
      p_pedido_id: id,
      p_autorizar: autorizar,
      p_motivo: autorizar ? undefined : motivo,
    });
    setEnviando(false);
    const r = data as unknown as { ok: boolean; mensagem?: string } | null;
    if (error || !r?.ok) {
      toast({
        title: 'Não foi possível',
        description: r?.mensagem ?? error?.message,
        variant: 'destructive',
      });
    } else {
      toast({ title: autorizar ? 'Batida autorizada' : 'Pedido recusado' });
      setRecusando(null);
      setMotivo('');
      onDecidido();
    }
    await carregar();
  };

  if (pedidos.length === 0) return null;

  const pendentes = pedidos.filter((p) => p.status === 'pendente');
  const decididos = pedidos.filter((p) => p.status !== 'pendente').reverse();

  // O mesmo celular batendo por duas pessoas no mesmo dia merece uma olhada.
  // A abertura não entra: nela um celular só marca todo mundo.
  const celularRepetido = (p: Pedido) =>
    p.origem === 'proprio' &&
    pedidos.some(
      (o) =>
        o.origem === 'proprio' &&
        o.funcionario_id !== p.funcionario_id &&
        o.aparelho_hash === p.aparelho_hash &&
        diaDe(o.pedido_em) === diaDe(p.pedido_em)
    );

  return (
    <Card className="bg-[#12121a] border-[#f0b429]/40 text-white mb-6">
      <CardContent className="pt-6">
        <div className="flex items-center gap-2 mb-1">
          <Smartphone className="h-4 w-4 text-[#f0b429]" />
          <p className="text-sm text-white">
            Batidas fora do Wi-Fi esperando você
            <span className="ml-2 font-mono text-[#f0b429]">{pendentes.length}</span>
          </p>
        </div>
        <p className="text-xs text-blue-300/50 mb-2">
          Só entram no ponto se você autorizar, com a hora em que foram pedidas. Na dúvida, confira a
          câmera.
        </p>

        <div className="divide-y divide-blue-500/10">
          {pendentes.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
              <span className="font-mono text-sm tabular-nums">{quando(p.pedido_em)}</span>
              <span className="text-sm min-w-0 flex-1">
                {p.pessoa?.display_name ?? 'Colaborador'}
                <span className="text-blue-300/70"> · {TIPO_LABEL[p.tipo]}</span>
                {p.pedido_por !== p.funcionario_id && (
                  <span className="block text-xs text-blue-300/50">
                    marcada na porta por {p.quemPediu?.display_name}
                  </span>
                )}
                {celularRepetido(p) && (
                  <span className="block text-xs text-[#ff8a7a]">
                    Esse celular também bateu por outra pessoa no mesmo dia.
                  </span>
                )}
              </span>
              {recusando === p.id ? (
                <>
                  <Input
                    value={motivo}
                    onChange={(e) => setMotivo(e.target.value)}
                    placeholder="Motivo (opcional)"
                    aria-label="Motivo da recusa"
                    className="h-10 w-48 bg-[#0c0c14] border-blue-500/20 text-white"
                  />
                  <Button
                    size="sm"
                    className="h-10 bg-[#C0392B] hover:bg-[#C0392B]/80"
                    disabled={enviando}
                    onClick={() => decidir(p.id, false)}
                  >
                    Confirmar recusa
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-10 text-blue-300/70 hover:text-white hover:bg-blue-500/10"
                    onClick={() => setRecusando(null)}
                  >
                    Cancelar
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    size="sm"
                    className="h-10 bg-[#2F9E44] hover:bg-[#2F9E44]/80"
                    disabled={enviando}
                    onClick={() => decidir(p.id, true)}
                  >
                    Autorizar
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-10 border-[#C0392B]/40 text-[#ff8a7a] hover:bg-[#C0392B]/10 hover:text-white"
                    onClick={() => {
                      setRecusando(p.id);
                      setMotivo('');
                    }}
                  >
                    Recusar
                  </Button>
                </>
              )}
            </div>
          ))}
        </div>

        {decididos.length > 0 && (
          <details className="mt-3">
            <summary className="text-xs text-blue-300/70 cursor-pointer py-2">
              Decididos nos últimos 7 dias ({decididos.length})
            </summary>
            <ul className="space-y-1.5 mt-1">
              {decididos.map((p) => (
                <li key={p.id} className="text-xs text-blue-300/60">
                  <span className="font-mono">{quando(p.pedido_em)}</span> {p.pessoa?.display_name} ·{' '}
                  {TIPO_LABEL[p.tipo]} · {p.status} por {p.quemDecidiu?.display_name}
                  {p.decidido_em && ` em ${quando(p.decidido_em)}`}
                  {p.motivo_recusa && ` (${p.motivo_recusa})`}
                </li>
              ))}
            </ul>
          </details>
        )}
      </CardContent>
    </Card>
  );
};

export default PedidosDeBatida;
