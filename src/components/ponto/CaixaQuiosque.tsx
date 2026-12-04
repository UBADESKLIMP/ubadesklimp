import { useEffect, useState } from 'react';
import { Banknote, Loader2, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import Teclado from './Teclado';
import type { ResultadoCaixa } from '@/hooks/usePontoQuiosque';

interface Props {
  consultar: (pin: string) => Promise<ResultadoCaixa>;
  lancar: (pin: string, valor: number, observacao?: string) => Promise<ResultadoCaixa>;
  onVoltar: () => void;
}

const CAMPO = 'h-14 rounded-2xl border-white/25 bg-white/10 px-5 text-base text-white placeholder:text-white/50';

const reais = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// Aceita "200", "200,50" e "1.000,00".
const lerValor = (texto: string): number => {
  const limpo = texto.trim().replace(/[^\d.,]/g, '');
  const n = limpo.includes(',') ? Number(limpo.replace(/\./g, '').replace(',', '.')) : Number(limpo);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};

const quando = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

const Botao = ({ onClick, children, forte }: { onClick: () => void; children: React.ReactNode; forte?: boolean }) => (
  <button
    type="button"
    onClick={onClick}
    className={cn(
      'flex min-h-16 w-full items-center justify-center gap-3 rounded-2xl border px-6 text-lg font-medium transition active:scale-[0.98]',
      forte ? 'border-white bg-white text-[#0b1020]' : 'border-white/25 bg-white/10 text-white hover:bg-white/15'
    )}
  >
    {children}
  </button>
);

const Saldo = ({ s }: { s: ResultadoCaixa }) => {
  const restante = s.restante ?? 0;
  const passou = restante < 0;
  return (
    <div className={cn('rounded-2xl border p-5 text-center', passou ? 'border-[#FFB4AA] bg-[#B5362A]/40' : 'border-white/25 bg-white/10')}>
      <p className="text-sm text-white/75">{passou ? 'Passou do limite em' : 'Ainda restam este mês'}</p>
      <p className="mt-1 font-mono text-5xl font-semibold tabular-nums">{reais(Math.abs(restante))}</p>
      <p className="mt-2 text-sm text-white/75">
        Retirado {reais(s.retirado ?? 0)} de {reais(s.limite ?? 0)} · {s.mes}
      </p>
    </div>
  );
};

type Passo = 'pin' | 'menu' | 'lancar' | 'confirmar' | 'consulta' | 'feito';

/**
 * Tela escondida (segura-se o relógio): controle de retiradas de dinheiro do
 * caixa. O PIN identifica quem lançou e fica no histórico do administrador.
 */
const CaixaQuiosque = ({ consultar, lancar, onVoltar }: Props) => {
  const [passo, setPasso] = useState<Passo>('pin');
  const [pin, setPin] = useState('');
  const [erroPin, setErroPin] = useState<string | null>(null);
  const [verificando, setVerificando] = useState(false);
  const [saldo, setSaldo] = useState<ResultadoCaixa | null>(null);

  const [valorTexto, setValorTexto] = useState('');
  const [observacao, setObservacao] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const valor = lerValor(valorTexto);

  // Resultado na tela não fica aberto para quem passar: volta sozinho.
  useEffect(() => {
    if (passo !== 'feito' && passo !== 'consulta') return;
    const t = setTimeout(onVoltar, 20000);
    return () => clearTimeout(t);
  }, [passo, onVoltar]);

  const entrar = async () => {
    if (pin.length !== 4 || verificando) return;
    setVerificando(true);
    const r = await consultar(pin);
    setVerificando(false);
    if (!r.ok) {
      setPin('');
      setErroPin(r.mensagem ?? 'PIN não encontrado.');
      return;
    }
    setSaldo(r);
    setPasso('menu');
  };

  const registrar = async () => {
    if (enviando) return;
    setEnviando(true);
    setErro(null);
    const r = await lancar(pin, valor, observacao.trim() || undefined);
    setEnviando(false);
    if (!r.ok) {
      setErro(r.mensagem ?? 'Não deu para registrar. Tente de novo.');
      setPasso('lancar');
      return;
    }
    setSaldo(r);
    setPasso('feito');
  };

  const sair = () => {
    setPin('');
    onVoltar();
  };

  if (passo === 'pin') {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-7 p-6 text-white">
        <div className="text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-white/10">
            <Banknote className="h-6 w-6" />
          </div>
          <p className="text-xl font-heading">Controle de caixa</p>
          <p className="mt-1.5 text-sm text-white/75">Digite seu PIN.</p>
        </div>
        <Teclado
          valor={pin}
          onChange={(v) => {
            setPin(v);
            setErroPin(null);
          }}
          onConfirmar={entrar}
          confirmando={verificando}
          erro={erroPin}
          plano
        />
        <p className="min-h-5 text-center text-sm font-medium text-[#FFB4AA]">{erroPin}</p>
      </main>
    );
  }

  return (
    <main className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 overflow-y-auto px-5 pb-4 text-white">
      <div className="w-full max-w-md space-y-4">
        {passo === 'menu' && (
          <>
            <p className="text-center text-xl font-heading">Controle de caixa</p>
            <Botao forte onClick={() => setPasso('lancar')}>
              <Banknote className="h-5 w-5" />
              Lançar retirada
            </Botao>
            <Botao onClick={() => setPasso('consulta')}>
              <Search className="h-5 w-5" />
              Consultar
            </Botao>
          </>
        )}

        {passo === 'consulta' && saldo && (
          <>
            <p className="text-center text-xl font-heading">Consultar</p>
            <Saldo s={saldo} />
            {saldo.ultimas && saldo.ultimas.length > 0 && (
              <ul className="space-y-1.5 text-sm text-white/80">
                {saldo.ultimas.map((u, i) => (
                  <li key={i} className="flex justify-between border-b border-white/10 pb-1.5">
                    <span>
                      {quando(u.em)} · {u.obs || 'sem observação'}
                    </span>
                    <span className="font-mono tabular-nums">{reais(u.valor)}</span>
                  </li>
                ))}
              </ul>
            )}
            <Botao onClick={sair}>Pronto</Botao>
          </>
        )}

        {passo === 'lancar' && (
          <>
            <div className="text-center">
              <p className="text-xl font-heading">Lançar retirada</p>
              <p className="mt-1 text-sm text-white/70">Quanto foi retirado do caixa agora?</p>
            </div>
            <Input
              value={valorTexto}
              onChange={(e) => {
                setValorTexto(e.target.value);
                setErro(null);
              }}
              placeholder="Valor em R$ (ex.: 200)"
              inputMode="decimal"
              autoComplete="off"
              autoFocus
              maxLength={12}
              className={CAMPO}
            />
            <Input
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
              placeholder="Observação (se quiser)"
              autoComplete="off"
              maxLength={120}
              className={CAMPO}
            />
            {erro && <p className="text-center text-sm font-medium text-[#FFB4AA]">{erro}</p>}
            <Botao
              forte
              onClick={() => {
                if (valor <= 0) {
                  setErro('Digite um valor maior que zero.');
                  return;
                }
                setPasso('confirmar');
              }}
            >
              Continuar
            </Botao>
            <Botao onClick={sair}>Cancelar</Botao>
          </>
        )}

        {passo === 'confirmar' && (
          <>
            <div className="rounded-2xl border border-white/25 bg-white/10 p-5 text-center">
              <p className="text-sm text-white/75">Registrar retirada de</p>
              <p className="mt-1 font-mono text-5xl font-semibold tabular-nums">{reais(valor)}</p>
              {observacao.trim() && <p className="mt-2 text-sm text-white/75">{observacao.trim()}</p>}
              <p className="mt-3 text-xs text-white/60">Depois de registrado, só o administrador consegue corrigir.</p>
            </div>
            <Botao forte onClick={registrar}>
              {enviando ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Confirmar'}
            </Botao>
            <Botao onClick={() => setPasso('lancar')}>Corrigir o valor</Botao>
          </>
        )}

        {passo === 'feito' && saldo && (
          <>
            <p className="text-center text-xl font-heading">
              {saldo.ja_existia ? 'Já estava registrado' : `Registrado: ${reais(saldo.valor ?? valor)}`}
            </p>
            <Saldo s={saldo} />
            <Botao forte onClick={sair}>
              Pronto
            </Botao>
          </>
        )}
      </div>
    </main>
  );
};

export default CaixaQuiosque;
