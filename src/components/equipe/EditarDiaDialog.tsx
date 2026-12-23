import { useEffect, useState } from 'react';
import { Loader2, Plus, Trash2, Undo2 } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';
import { TIPO_LABEL, type MarcacaoTipo } from '@/hooks/usePonto';
import { cn } from '@/lib/utils';

export interface DiaParaEditar {
  funcionarioId: string;
  nome: string;
  data: string;
}

interface Linha {
  id: string | null;
  tipo: MarcacaoTipo;
  hora: string;
  apagar: boolean;
}

const PADRAO: MarcacaoTipo[] = ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'];
const CAMPO = 'bg-[#0c0c14] border border-blue-500/20 rounded-md h-11 text-white [color-scheme:dark]';

const horaLocal = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

/** O lápis do cartão de ponto: todas as batidas do dia numa tela só. */
const EditarDiaDialog = ({ dia, onFechar, onSalvo }: {
  dia: DiaParaEditar | null;
  onFechar: () => void;
  onSalvo: () => void;
}) => {
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [motivo, setMotivo] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    setLinhas(null);
    setMotivo('');
    setErro(null);
    if (!dia) return;
    let vivo = true;
    const fim = new Date(`${dia.data}T00:00:00-03:00`);
    fim.setDate(fim.getDate() + 1);
    supabase
      .from('ponto_marcacoes')
      .select('id, tipo, registrado_em')
      .eq('funcionario_id', dia.funcionarioId)
      .is('substituida_por', null)
      .gte('registrado_em', `${dia.data}T00:00:00-03:00`)
      .lt('registrado_em', fim.toISOString())
      .order('registrado_em')
      .then(({ data, error }) => {
        if (!vivo) return;
        if (error) return setErro(error.message);
        const batidas: Linha[] = (data ?? []).map((m) => ({
          id: m.id, tipo: m.tipo, hora: horaLocal(m.registrado_em), apagar: false,
        }));
        // As quatro de sempre aparecem mesmo vazias, para só digitar a que faltou.
        const faltando: Linha[] = PADRAO.filter((t) => !batidas.some((b) => b.tipo === t))
          .map((tipo) => ({ id: null, tipo, hora: '', apagar: false }));
        setLinhas([...batidas, ...faltando].sort((a, b) => PADRAO.indexOf(a.tipo) - PADRAO.indexOf(b.tipo)));
      });
    return () => { vivo = false; };
  }, [dia]);

  const mudar = (i: number, m: Partial<Linha>) =>
    setLinhas((ls) => ls && ls.map((l, j) => (j === i ? { ...l, ...m } : l)));

  const salvar = async () => {
    if (!dia || !linhas) return;
    setErro(null);
    setSalvando(true);
    const { data, error } = await supabase.rpc('ponto_editar_dia', {
      p_funcionario_id: dia.funcionarioId,
      p_dia: dia.data,
      // Linha nova em branco não é batida.
      p_batidas: linhas.filter((l) => l.id || (l.hora && !l.apagar)).map((l) => ({ ...l })),
      p_motivo: motivo,
    });
    setSalvando(false);
    const r = data as unknown as { ok: boolean; mensagem?: string } | null;
    if (error || !r?.ok) return setErro(error?.message ?? r?.mensagem ?? 'Não foi possível salvar.');
    onSalvo();
    onFechar();
  };

  // Batida que já existe não pode ficar sem hora: para tirar, é a lixeira.
  const incompleto = linhas?.some((l) => l.id && !l.apagar && !l.hora) ?? true;

  return (
    <Dialog open={Boolean(dia)} onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="bg-[#12121a] border-blue-500/20 text-white max-w-sm max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {dia?.nome} · {dia?.data.slice(8, 10)}/{dia?.data.slice(5, 7)}
          </DialogTitle>
        </DialogHeader>

        {!linhas && !erro && <Loader2 className="h-5 w-5 animate-spin text-blue-400" />}

        <div className="space-y-2">
          {linhas?.map((l, i) => (
            <div key={l.id ?? `nova-${i}`} className="flex items-center gap-2">
              <select
                aria-label="Tipo da batida"
                value={l.tipo}
                disabled={l.apagar}
                onChange={(e) => mudar(i, { tipo: e.target.value as MarcacaoTipo })}
                className={cn(CAMPO, 'flex-1 min-w-0 px-2 text-sm', l.apagar && 'opacity-40 line-through')}
              >
                {(Object.keys(TIPO_LABEL) as MarcacaoTipo[]).map((t) => (
                  <option key={t} value={t}>{TIPO_LABEL[t]}</option>
                ))}
              </select>
              <Input
                type="time"
                aria-label={`Hora: ${TIPO_LABEL[l.tipo]}`}
                value={l.hora}
                disabled={l.apagar}
                onChange={(e) => mudar(i, { hora: e.target.value })}
                className={cn(CAMPO, 'w-28 font-mono text-base', l.apagar && 'opacity-40 line-through')}
              />
              <Button
                variant="ghost"
                className="h-11 w-11 shrink-0 p-0 text-blue-300/60 hover:text-white hover:bg-blue-500/10"
                title={l.apagar ? 'Manter esta batida' : 'Tirar esta batida'}
                onClick={() => (l.id ? mudar(i, { apagar: !l.apagar }) : mudar(i, { hora: '' }))}
              >
                {l.apagar ? <Undo2 className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
              </Button>
            </div>
          ))}
        </div>

        {linhas && (
          <>
            <Button
              variant="ghost"
              className="h-10 justify-start text-blue-300/70 hover:text-white hover:bg-blue-500/10"
              onClick={() => setLinhas([...linhas, { id: null, tipo: 'entrada', hora: '', apagar: false }])}
            >
              <Plus className="h-4 w-4 mr-2" />
              Outra batida
            </Button>
            <Input
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Por quê (opcional para admin)"
              className={cn(CAMPO, 'placeholder:text-blue-300/40')}
            />
          </>
        )}

        {erro && <p className="text-sm text-[#ff8a7a]">{erro}</p>}

        <DialogFooter>
          <Button variant="ghost" className="text-blue-300/70 hover:text-white hover:bg-blue-500/10" onClick={onFechar}>
            Cancelar
          </Button>
          <Button className="bg-blue-600 hover:bg-blue-500" disabled={incompleto || salvando} onClick={salvar}>
            {salvando && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default EditarDiaDialog;
