import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { diaDaSemana, diaDoMes, mesPorExtenso, type PessoaDoEspelho } from '@/hooks/usePontoEspelho';
import type { MarcacaoTipo } from '@/hooks/usePonto';
import { cn } from '@/lib/utils';

const COLUNAS: { tipo: MarcacaoTipo; titulo: string }[] = [
  { tipo: 'entrada', titulo: 'Entrada' },
  { tipo: 'saida_almoco', titulo: 'Saída almoço' },
  { tipo: 'retorno_almoco', titulo: 'Volta almoço' },
  { tipo: 'saida', titulo: 'Saída' },
  { tipo: 'hora_extra_inicio', titulo: 'Extra entrada' },
  { tipo: 'hora_extra_saida', titulo: 'Extra saída' },
];

const FUSO = 'America/Sao_Paulo';
type Batida = { id: string; hora: string };

/** O mês inteiro de uma pessoa em tabela: digita por cima e salva de uma vez. */
const EditarMesDialog = ({ pessoa, mes, onFechar, onSalvo }: {
  pessoa: PessoaDoEspelho | null;
  mes: string;
  onFechar: () => void;
  onSalvo: () => void;
}) => {
  // Chave "2026-12-05|entrada". `antes` é o banco; `agora` é o que foi digitado.
  const [antes, setAntes] = useState<Record<string, Batida> | null>(null);
  const [agora, setAgora] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const id = pessoa?.funcionario_id;

  const carregar = useCallback(async () => {
    if (!id) return;
    const [ano, m] = mes.split('-').map(Number);
    const proximo = m === 12 ? `${ano + 1}-01` : `${ano}-${String(m + 1).padStart(2, '0')}`;
    const { data, error } = await supabase
      .from('ponto_marcacoes')
      .select('id, tipo, registrado_em')
      .eq('funcionario_id', id)
      .is('substituida_por', null)
      .gte('registrado_em', `${mes}-01T00:00:00-03:00`)
      .lt('registrado_em', `${proximo}-01T00:00:00-03:00`)
      .order('registrado_em');
    if (error) return setErro(error.message);
    const achadas: Record<string, Batida> = {};
    for (const b of data ?? []) {
      const quando = new Date(b.registrado_em);
      const chave = `${quando.toLocaleDateString('sv-SE', { timeZone: FUSO })}|${b.tipo}`;
      // Repetida do mesmo tipo: a tabela mostra a primeira; o lápis do dia mostra todas.
      achadas[chave] ??= {
        id: b.id,
        hora: quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: FUSO }),
      };
    }
    setAntes(achadas);
    setAgora(Object.fromEntries(Object.entries(achadas).map(([k, v]) => [k, v.hora])));
  }, [id, mes]);

  useEffect(() => {
    setAntes(null);
    setAgora({});
    setErro(null);
    carregar();
  }, [carregar]);

  const mudou = (chave: string) => (agora[chave] ?? '') !== (antes?.[chave]?.hora ?? '');
  const diasMudados = (pessoa?.dias ?? []).filter((d) => COLUNAS.some((c) => mudou(`${d.data}|${c.tipo}`)));

  const salvar = async () => {
    if (!id || !antes) return;
    setErro(null);
    setSalvando(true);
    const falhas: string[] = [];
    // Um dia por chamada: cada dia vale inteiro ou não vale.
    for (const d of diasMudados) {
      const batidas = COLUNAS.filter((c) => mudou(`${d.data}|${c.tipo}`)).map((c) => {
        const chave = `${d.data}|${c.tipo}`;
        const hora = agora[chave] || antes[chave]?.hora;
        return { id: antes[chave]?.id ?? null, tipo: c.tipo, hora, apagar: !agora[chave] };
      });
      const { data, error } = await supabase.rpc('ponto_editar_dia', {
        p_funcionario_id: id, p_dia: d.data, p_batidas: batidas,
      });
      const r = data as unknown as { ok: boolean; mensagem?: string } | null;
      if (error || !r?.ok) falhas.push(`${diaDoMes(d.data)}: ${error?.message ?? r?.mensagem ?? 'não salvou'}`);
    }
    setSalvando(false);
    onSalvo();
    if (falhas.length === 0) return onFechar();
    await carregar();
    setErro(`Não salvou o dia ${falhas.join(' · ')}`);
  };

  return (
    <Dialog open={Boolean(pessoa)} onOpenChange={(o) => !o && !salvando && onFechar()}>
      <DialogContent className="bg-[#12121a] border-blue-500/20 text-white max-w-3xl max-h-[92vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{pessoa?.nome} · {mesPorExtenso(mes)}</DialogTitle>
        </DialogHeader>

        {!antes && !erro && <Loader2 className="h-5 w-5 animate-spin text-blue-400" />}

        {antes && (
          <div className="min-h-0 flex-1 overflow-auto [scrollbar-width:thin] [scrollbar-color:#1573D6_transparent]">
            <table className="w-full font-mono text-sm tabular-nums">
              <thead className="sticky top-0 bg-[#12121a]">
                <tr className="text-[11px] text-blue-300/60">
                  <th className="text-left font-normal py-2">Dia</th>
                  {COLUNAS.map((c) => <th key={c.tipo} className="font-normal px-1">{c.titulo}</th>)}
                </tr>
              </thead>
              <tbody>
                {pessoa?.dias.filter((d) => !d.futuro).map((d) => (
                  <tr key={d.data} className="border-t border-blue-500/10">
                    <td className="whitespace-nowrap text-blue-300/70">
                      {diaDaSemana(d.data)} {diaDoMes(d.data)}
                    </td>
                    {COLUNAS.map((c) => {
                      const chave = `${d.data}|${c.tipo}`;
                      return (
                        <td key={c.tipo} className="p-0.5">
                          <input
                            type="time"
                            aria-label={`${c.titulo}, dia ${diaDoMes(d.data)}`}
                            value={agora[chave] ?? ''}
                            onChange={(e) => setAgora((a) => ({ ...a, [chave]: e.target.value }))}
                            className={cn(
                              'h-9 w-full min-w-[5.5rem] rounded border bg-[#0c0c14] px-1 text-center text-white [color-scheme:dark]',
                              mudou(chave) ? 'border-[#f0b429]' : 'border-blue-500/15'
                            )}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {erro && <p className="text-sm text-[#ff8a7a]">{erro}</p>}

        <DialogFooter>
          <Button variant="ghost" className="text-blue-300/70 hover:text-white hover:bg-blue-500/10" onClick={onFechar} disabled={salvando}>
            Cancelar
          </Button>
          <Button className="bg-blue-600 hover:bg-blue-500" disabled={salvando || diasMudados.length === 0} onClick={salvar}>
            {salvando && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            Salvar {diasMudados.length > 0 && `(${diasMudados.length} ${diasMudados.length === 1 ? 'dia' : 'dias'})`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default EditarMesDialog;
