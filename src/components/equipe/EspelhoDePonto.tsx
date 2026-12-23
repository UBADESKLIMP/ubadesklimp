import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronsDownUp, ChevronsUpDown, Loader2, Pencil, Printer } from 'lucide-react';
import EditarDiaDialog, { type DiaParaEditar } from './EditarDiaDialog';
import EditarMesDialog from './EditarMesDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import {
  usePontoEspelho, hhmm, saldoHhmm, diaDaSemana, diaDoMes,
  mesPorExtenso, PROBLEMA_LABEL, mesAtual,
  type DiaDoEspelho, type PessoaDoEspelho,
} from '@/hooks/usePontoEspelho';

interface Props {
  empresaId: string | null;
  /** Abre a correção do dia furado sem o gestor ter que procurar a batida. */
  onArrumar: (funcionarioId: string, data: string, problema: string) => void;
}

/**
 * Cartão de ponto do mês — o documento que vai para a contabilidade.
 *
 * O relatório do sistema antigo é uma parede de 26 linhas iguais: para achar o
 * dia furado é preciso ler todas. Aqui a grade inteira é monoespaçada, então as
 * colunas alinham e a célula que falta vira um buraco visível. Dia certo recua
 * para cinza; só o dia furado fica branco e leva carimbo. O que sobra em tinta
 * é exatamente o que precisa de ação.
 */
const EspelhoDePonto = ({ empresaId, onArrumar }: Props) => {
  // Abre no mês em andamento. Para o fechamento, é só escolher o mês anterior.
  const [mes, setMes] = useState(mesAtual());
  const [pessoa, setPessoa] = useState<string>('todos');
  const [editando, setEditando] = useState<DiaParaEditar | null>(null);
  const [editandoMes, setEditandoMes] = useState<PessoaDoEspelho | null>(null);
  const { espelho, carregando, erro, recarregar } = usePontoEspelho(
    empresaId, mes, pessoa === 'todos' ? null : pessoa
  );

  // A lista do seletor não pode encolher quando o filtro já está aplicado.
  const [nomes, setNomes] = useState<{ id: string; nome: string }[]>([]);
  useEffect(() => {
    if (espelho && pessoa === 'todos') {
      setNomes(espelho.pessoas.map((p) => ({ id: p.funcionario_id, nome: p.nome })));
    }
  }, [espelho, pessoa]);

  const totalAvisos = espelho?.pessoas.reduce((s, p) => s + p.totais.avisos, 0) ?? 0;

  // Cada pessoa vem fechada (só o resumo). Quem abre guarda a escolha; se a lista
  // tem uma pessoa só (filtro por nome), ela já vem aberta.
  const [abertos, setAbertos] = useState<Record<string, boolean>>({});
  const pessoas = espelho?.pessoas ?? [];
  const estaAberto = (id: string) => abertos[id] ?? pessoas.length === 1;
  const alternar = (id: string) => setAbertos((a) => ({ ...a, [id]: !estaAberto(id) }));
  const abrirOuFecharTodos = (abrir: boolean) =>
    setAbertos(Object.fromEntries(pessoas.map((p) => [p.funcionario_id, abrir])));
  const todosAbertos = pessoas.length > 0 && pessoas.every((p) => estaAberto(p.funcionario_id));

  return (
    <div>
      <style>{`
        @media print {
          body { background: #fff; }
          body > *:not(#espelho-impresso-raiz) { display: none !important; }
          #espelho-impresso-raiz { display: block !important; }
          .folha { break-after: page; }
          .folha:last-child { break-after: auto; }
          .folha table th, .folha table td { padding: 0.7mm 2.4mm; white-space: nowrap; }
          .folha table th:first-child, .folha table td:first-child { padding-left: 0; }
          .folha table td:last-child, .folha table th:last-child { white-space: normal; }
          .folha tbody tr { border-bottom: 0.2mm solid #ddd; }
          @page { size: A4 portrait; margin: 14mm 12mm; }
        }
        #espelho-impresso-raiz { display: none; }
      `}</style>

      {/* ---------------------------------------------------------- comandos */}
      <div className="flex flex-wrap items-end gap-3 mb-5">
        <div className="space-y-1.5">
          <label className="text-xs text-blue-300/70 block">Mês</label>
          <Input
            type="month"
            value={mes}
            onChange={(e) => setMes(e.target.value)}
            className="bg-[#0c0c14] border-blue-500/20 h-11 font-mono w-[10.5rem] text-white [color-scheme:dark]"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs text-blue-300/70 block">Quem</label>
          <Select value={pessoa} onValueChange={setPessoa}>
            <SelectTrigger className="bg-[#0c0c14] border-blue-500/20 h-11 w-[13rem] text-white">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todo mundo</SelectItem>
              {nomes.map((n) => (
                <SelectItem key={n.id} value={n.id}>{n.nome}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <Button
          variant="outline"
          className="h-11 border-blue-500/20 text-blue-200 hover:bg-blue-500/10 hover:text-white"
          onClick={() => window.print()}
          disabled={!espelho || espelho.pessoas.length === 0}
        >
          <Printer className="h-4 w-4 mr-2" />
          Imprimir
        </Button>

        {pessoas.length > 1 && (
          <Button
            variant="outline"
            className="h-11 border-blue-500/20 text-blue-200 hover:bg-blue-500/10 hover:text-white"
            onClick={() => abrirOuFecharTodos(!todosAbertos)}
          >
            {todosAbertos ? <ChevronsDownUp className="h-4 w-4 mr-2" /> : <ChevronsUpDown className="h-4 w-4 mr-2" />}
            {todosAbertos ? 'Fechar todos' : 'Abrir todos'}
          </Button>
        )}
      </div>

      {carregando && <Loader2 className="h-5 w-5 animate-spin text-blue-400" />}
      {erro && <p className="text-sm text-[#ff8a7a]">{erro}</p>}

      {espelho && espelho.pessoas.length === 0 && !carregando && (
        <p className="text-sm text-blue-300/60 py-6">
          Ninguém bateu ponto em {mesPorExtenso(espelho.mes)}.
        </p>
      )}

      {totalAvisos > 0 && (
        <p className="text-sm text-blue-300/60 mb-6">
          {totalAvisos} {totalAvisos === 1 ? 'dia passou' : 'dias passaram'} de 6 horas sem ninguém bater o
          almoço. O intervalo fica sem registro.
        </p>
      )}

      {/* --------------------------------------------------------- na tela */}
      <div className="space-y-2.5">
        {pessoas.map((p) => (
          <CartaoDaPessoa
            key={p.funcionario_id}
            pessoa={p}
            aberto={estaAberto(p.funcionario_id)}
            onAlternar={() => alternar(p.funcionario_id)}
            onArrumar={onArrumar}
            onEditar={(data) => setEditando({ funcionarioId: p.funcionario_id, nome: p.nome, data })}
            onEditarMes={() => setEditandoMes(p)}
          />
        ))}
      </div>

      <EditarDiaDialog dia={editando} onFechar={() => setEditando(null)} onSalvo={recarregar} />
      <EditarMesDialog pessoa={editandoMes} mes={mes} onFechar={() => setEditandoMes(null)} onSalvo={recarregar} />

      {/* ---------------------------------------------------- para o papel */}
      {espelho &&
        createPortal(
          <div id="espelho-impresso-raiz">
            {espelho.pessoas.map((p, i) => (
              <FolhaImpressa
                key={p.funcionario_id}
                pessoa={p}
                empresa={espelho.empresa?.razao_social ?? ''}
                mes={espelho.mes}
                pagina={i + 1}
                de={espelho.pessoas.length}
              />
            ))}
          </div>,
          document.body
        )}
    </div>
  );
};

/* ------------------------------------------------------------------ tela */

const Carimbo = ({ texto, grau }: { texto: string; grau: 'furo' | 'aviso' }) => (
  <span
    className={cn(
      'inline-block -rotate-1 rounded-sm px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider',
      grau === 'furo'
        ? 'border border-blue-500/30 text-blue-300/70'
        : 'border border-[#f0b429]/40 text-[#f0b429]'
    )}
  >
    {texto}
  </span>
);

export const CartaoDaPessoa = ({
  pessoa,
  aberto,
  onAlternar,
  onArrumar,
  onEditar,
  onEditarMes,
}: {
  pessoa: PessoaDoEspelho;
  aberto: boolean;
  onAlternar: () => void;
  onArrumar: Props['onArrumar'];
  onEditar?: (data: string) => void;
  onEditarMes?: () => void;
}) => (
  <section className="rounded-xl border border-blue-500/20 bg-[#12121a]">
    {/* Fechado, a pessoa é uma linha só com o que importa; o clique abre os horários. */}
    <button
      type="button"
      onClick={onAlternar}
      aria-expanded={aberto}
      className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left"
    >
      <ChevronDown
        className={cn('h-5 w-5 shrink-0 text-blue-300/60 transition-transform', aberto ? 'rotate-180' : '-rotate-90')}
      />
      <span className="min-w-0 flex-1 text-white">
        <span className="font-semibold">{pessoa.nome}</span>
        {pessoa.cargo && <span className="text-blue-300/60 font-normal"> — {pessoa.cargo}</span>}
        {pessoa.matricula && <span className="text-blue-300/40 font-mono text-sm ml-2">#{pessoa.matricula}</span>}
      </span>

      {pessoa.totais.furos > 0 && (
        <span className="rounded-sm border border-[#C0392B]/50 bg-[#C0392B]/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[#ff8a7a]">
          {pessoa.totais.furos} {pessoa.totais.furos === 1 ? 'dia para arrumar' : 'dias para arrumar'}
        </span>
      )}
      <span className="font-mono text-sm tabular-nums text-blue-300/70">
        {hhmm(pessoa.totais.trabalhado_min)}
      </span>
      <span
        className={cn(
          'w-16 text-right font-mono text-sm tabular-nums',
          pessoa.totais.saldo_min < 0 ? 'text-[#ff8a7a]' : 'text-[#4ade80]'
        )}
      >
        {saldoHhmm(pessoa.totais.saldo_min)}
      </span>
    </button>

    {aberto && (
    <div className="border-t border-blue-500/15 px-4 pb-3 pt-2">
    <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-blue-300/50 font-mono">
        jornada {pessoa.jornada ?? '—'} · {hhmm(pessoa.jornada_min)} por dia
      </p>
      {onEditarMes && (
        <button
          type="button"
          onClick={onEditarMes}
          className="flex items-center gap-2 rounded-md border border-blue-500/30 px-3 py-2 text-xs text-blue-200 hover:bg-blue-500/10 hover:text-white"
        >
          <Pencil className="h-3.5 w-3.5" />
          Editar horários do mês
        </button>
      )}
    </div>

    <table className="w-full text-sm font-mono tabular-nums [&_td]:px-3 [&_td]:py-2.5 [&_th]:px-3">
      <thead>
        <tr className="text-[11px] text-blue-300/40">
          <th className="text-left font-normal py-1.5 w-[4.5rem]">Dia</th>
          <th className="text-right font-normal">Entrada</th>
          <th className="text-right font-normal">Almoço</th>
          <th className="text-right font-normal">Volta</th>
          <th className="text-right font-normal">Saída</th>
          <th className="text-right font-normal pl-4">Horas</th>
          <th className="text-right font-normal">Saldo</th>
          <th className="w-0" />
        </tr>
      </thead>
      <tbody>
        {pessoa.dias.map((d) => (
          <LinhaDoDia key={d.data} dia={d} onArrumar={() => onArrumar(pessoa.funcionario_id, d.data, d.problema ?? '')} onEditar={onEditar && !d.futuro ? () => onEditar(d.data) : undefined} />
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t border-blue-500/20 text-white">
          <td colSpan={5} className="py-2.5 text-xs font-sans text-blue-300/60">
            {pessoa.totais.dias_trabalhados} dias trabalhados, previsto{' '}
            {hhmm(pessoa.totais.previsto_min)}
            {pessoa.totais.faltas > 0 &&
              `, ${pessoa.totais.faltas} ${pessoa.totais.faltas === 1 ? 'falta' : 'faltas'}`}
            {pessoa.totais.atrasos > 0 &&
              `, ${pessoa.totais.atrasos} ${pessoa.totais.atrasos === 1 ? 'atraso' : 'atrasos'}`}
          </td>
          <td className="text-right py-2.5 pl-4">{hhmm(pessoa.totais.trabalhado_min)}</td>
          <td
            className={cn(
              'text-right py-2.5',
              pessoa.totais.saldo_min < 0 ? 'text-[#ff8a7a]' : 'text-[#4ade80]'
            )}
          >
            {saldoHhmm(pessoa.totais.saldo_min)}
          </td>
          <td />
        </tr>
      </tfoot>
    </table>
    </div>
    )}
  </section>
);

const LinhaDoDia = ({ dia, onArrumar, onEditar }: { dia: DiaDoEspelho; onArrumar: () => void; onEditar?: () => void }) => {
  const furo = dia.grau === 'furo';
  const aviso = dia.grau === 'aviso';
  const atrasado = (dia.atraso_min ?? 0) > 0;
  const vazio = !dia.entrada && (!dia.previsto || dia.futuro);

  // Dia certo não precisa de atenção: recua. Quem fica em branco é o problema.
  const tom = furo ? 'text-white' : vazio ? 'text-blue-300/20' : 'text-blue-300/55';

  return (
    <tr
      className={cn(
        'border-b border-blue-500/5',
        (aviso || atrasado) && !furo && 'bg-[#f0b429]/[0.04]'
      )}
    >
      <td className={cn('py-1.5', tom)}>
        <span className="text-blue-300/35 mr-1.5">{diaDaSemana(dia.data)}</span>
        {diaDoMes(dia.data)}
      </td>
      <td className={cn('text-right', atrasado ? 'text-[#f0b429]' : tom)}>
        {dia.entrada ?? (dia.previsto && !dia.futuro ? '——' : '')}
      </td>
      <td className={cn('text-right', tom)}>{dia.saida_almoco ?? ''}</td>
      <td className={cn('text-right', tom)}>
        {dia.retorno_almoco ?? (dia.saida_almoco ? '——' : '')}
      </td>
      <td className={cn('text-right', tom)}>{dia.saida ?? (dia.entrada ? '——' : '')}</td>
      <td className={cn('text-right pl-4', tom)}>
        {dia.total_min === null ? '' : hhmm(dia.total_min)}
      </td>
      <td
        className={cn(
          'text-right',
          dia.saldo_min === null || dia.fora_da_escala
            ? tom
            : dia.saldo_min < 0
              ? 'text-[#ff8a7a]/80'
              : 'text-[#4ade80]/80'
        )}
      >
        {dia.saldo_min === null ? '' : saldoHhmm(dia.saldo_min)}
      </td>
      <td className="pl-3 text-right whitespace-nowrap">
        {dia.problema && (
          <button
            onClick={onArrumar}
            className="focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff8a7a]"
            title="Arrumar este dia"
          >
            <Carimbo texto={PROBLEMA_LABEL[dia.problema]} grau={furo ? 'furo' : 'aviso'} />
          </button>
        )}
        {!dia.problema && atrasado && (
          <span className="text-[11px] text-[#f0b429] font-sans">{dia.atraso_min} min</span>
        )}
        {onEditar && (
          <button
            type="button"
            onClick={onEditar}
            title="Editar o ponto deste dia"
            aria-label={`Editar o ponto do dia ${diaDoMes(dia.data)}`}
            className="ml-2 inline-flex h-8 w-8 items-center justify-center rounded align-middle text-blue-300/60 hover:bg-blue-500/10 hover:text-white"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
        )}
      </td>
    </tr>
  );
};

/* ----------------------------------------------------------------- papel */

/**
 * A folha que o contador recebe. Tinta preta em papel branco, as colunas na
 * ordem que ele já conhece e a assinatura no pé — é um documento, não uma tela.
 */
export const FolhaImpressa = ({
  pessoa, empresa, mes, pagina, de,
}: {
  pessoa: PessoaDoEspelho;
  empresa: string;
  mes: string;
  pagina: number;
  de: number;
}) => (
  <div className="folha text-black" style={{ fontSize: '9pt', lineHeight: 1.35 }}>
    <div className="flex justify-between items-baseline border-b border-black pb-1 mb-2">
      <strong>{empresa}</strong>
      <span>Cartão de ponto — {mesPorExtenso(mes)}</span>
    </div>

    <div className="mb-2">
      <strong style={{ fontSize: '11pt' }}>
        {pessoa.matricula ? `${pessoa.matricula} ` : ''}{pessoa.nome.toUpperCase()}
      </strong>
      <div>CPF: {pessoa.cpf ?? ''} &nbsp; PIS/PASEP: {pessoa.pis ?? ''}</div>
      {pessoa.endereco && <div>{pessoa.endereco}</div>}
      <div>{pessoa.cargo ?? ''} &nbsp;&nbsp; Jornada: {pessoa.jornada ?? '—'}</div>
    </div>

    <table className="w-full" style={{ borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums' }}>
      <thead>
        <tr style={{ borderBottom: '1px solid #000' }}>
          <th align="left">Data</th>
          <th align="right">Entrada</th>
          <th align="right">Saída Almoço</th>
          <th align="right">Entr. Almoço</th>
          <th align="right">Saída</th>
          <th align="right">Extra Entrada</th>
          <th align="right">Extra Saída</th>
          <th align="right">Total Horas</th>
          <th align="right">Saldo</th>
          <th align="left" style={{ paddingLeft: '6px' }}>Ocorrência</th>
        </tr>
      </thead>
      <tbody>
        {pessoa.dias
          .filter((d) => d.entrada || d.previsto)
          .map((d) => (
            <tr key={d.data}>
              <td>{diaDoMes(d.data)}/{d.data.slice(5, 7)}/{d.data.slice(2, 4)} {diaDaSemana(d.data)}</td>
              <td align="right">{d.entrada ?? ''}</td>
              <td align="right">{d.saida_almoco ?? ''}</td>
              <td align="right">{d.retorno_almoco ?? ''}</td>
              <td align="right">{d.saida ?? ''}</td>
              <td align="right">{d.extra_entrada ?? ''}</td>
              <td align="right">{d.extra_saida ?? ''}</td>
              <td align="right">{d.total_min === null ? '' : hhmm(d.total_min)}</td>
              <td align="right">{d.saldo_min === null ? '' : saldoHhmm(d.saldo_min)}</td>
              <td style={{ paddingLeft: '6px' }}>
                {d.problema ? PROBLEMA_LABEL[d.problema] : d.atraso_min ? `Atraso ${d.atraso_min} min` : ''}
              </td>
            </tr>
          ))}
      </tbody>
      <tfoot>
        <tr style={{ borderTop: '1px solid #000' }}>
          <td colSpan={7} align="right"><strong>Totais do mês</strong></td>
          <td align="right"><strong>{hhmm(pessoa.totais.trabalhado_min)}</strong></td>
          <td align="right"><strong>{saldoHhmm(pessoa.totais.saldo_min)}</strong></td>
          <td />
        </tr>
      </tfoot>
    </table>

    <div style={{ marginTop: '5mm' }}>
      Dias trabalhados: {pessoa.totais.dias_trabalhados} &nbsp;&nbsp;
      Faltas: {pessoa.totais.faltas} &nbsp;&nbsp;
      Atrasos: {pessoa.totais.atrasos} &nbsp;&nbsp;
      Jornada prevista no mês: {hhmm(pessoa.totais.previsto_min)}
      {pessoa.totais.dias_fora_da_escala > 0 && (
        <div style={{ marginTop: '2mm' }}>
          Inclui {hhmm(pessoa.totais.min_fora_da_escala)} em{' '}
          {pessoa.totais.dias_fora_da_escala} dias fora da escala contratada, somados
          integralmente ao saldo.
        </div>
      )}
    </div>

    <div className="flex justify-between" style={{ marginTop: '12mm' }}>
      <div style={{ borderTop: '1px solid #000', width: '68mm', textAlign: 'center', paddingTop: '2px' }}>
        {pessoa.nome}
      </div>
      <div style={{ borderTop: '1px solid #000', width: '68mm', textAlign: 'center', paddingTop: '2px' }}>
        {empresa}
      </div>
    </div>

    <div style={{ textAlign: 'right', marginTop: '4mm', fontSize: '8pt' }}>
      Página {pagina} de {de}
    </div>
  </div>
);

export default EspelhoDePonto;
