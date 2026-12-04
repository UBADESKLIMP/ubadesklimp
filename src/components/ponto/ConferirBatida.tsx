import { useEffect, useState } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import { TIPO_LABEL, type MarcacaoDeHoje, type MarcacaoTipo } from '@/hooks/usePontoQuiosque';

const SEGUNDOS = 15;
const CADEIA: MarcacaoTipo[] = ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'];

interface Props {
  nome?: string;
  marcacoes: MarcacaoDeHoje[];
  /** A pessoa disse "está certo" (toque, tecla ou tempo): o próximo pode bater. */
  onFim: () => void;
  /** "Algo errado": abre o pedido de ajuste já com o PIN conferido. */
  onErrado: () => void;
}

/** Batidas que ficaram para trás: tudo da cadeia antes da última que já existe. */
export const batidasQueFaltam = (marcacoes: MarcacaoDeHoje[]): MarcacaoTipo[] => {
  const tem = new Set(marcacoes.map((m) => m.tipo));
  const ultima = Math.max(-1, ...CADEIA.map((t, i) => (tem.has(t) ? i : -1)));
  return CADEIA.slice(0, Math.max(ultima, 0)).filter((t) => !tem.has(t));
};

/**
 * Depois de bater (menos na entrada): mostra as batidas de hoje e pergunta se
 * está tudo certo. Não mexer = está certo, e a tela passa para o próximo.
 */
const ConferirBatida = ({ nome, marcacoes, onFim, onErrado }: Props) => {
  const [restante, setRestante] = useState(SEGUNDOS);
  const faltam = batidasQueFaltam(marcacoes);

  useEffect(() => {
    if (restante <= 0) {
      onFim();
      return;
    }
    const t = setTimeout(() => setRestante((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [restante, onFim]);

  // Qualquer tecla (espaço, Enter...) = está certo. Pausa curta no começo para a
  // tecla que acabou de confirmar o PIN não fechar a tela na mesma hora.
  useEffect(() => {
    const abriuEm = Date.now();
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.repeat || Date.now() - abriuEm < 500) return;
      if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) return;
      e.preventDefault();
      onFim();
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [onFim]);

  return (
    <div
      className="aviso-revelar fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 overflow-y-auto bg-[#1F7A4C] p-8 text-center text-white"
      onClick={onFim}
    >
      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-white/15">
        <Check className="h-9 w-9" strokeWidth={2.75} />
      </div>
      {nome && <p className="font-heading text-2xl font-medium sm:text-3xl">{nome}</p>}

      <ul className="w-full max-w-md space-y-2.5">
        {marcacoes.map((m, i) => (
          <li key={i} className="flex items-center justify-between rounded-2xl bg-white/15 px-5 py-3.5">
            <span className="text-lg">{TIPO_LABEL[m.tipo] ?? m.tipo}</span>
            <span className="font-mono text-3xl font-bold tabular-nums">{m.hora}</span>
          </li>
        ))}
        {faltam.map((t) => (
          <li
            key={t}
            className="flex items-center gap-3 rounded-2xl border-2 border-dashed border-[#FFE08A] bg-[#FFE08A]/15 px-5 py-3.5 text-left text-[#FFE08A]"
          >
            <AlertTriangle className="h-6 w-6 shrink-0" />
            <span className="text-lg">Faltou: {TIPO_LABEL[t].toLowerCase()}</span>
          </li>
        ))}
      </ul>

      <div className="w-full max-w-md space-y-3">
        <p className="text-2xl font-heading">Está tudo certo?</p>
        <button
          type="button"
          onClick={onFim}
          className="flex h-16 w-full items-center justify-center rounded-2xl bg-white text-lg font-semibold text-[#14573a] transition active:scale-[0.98]"
        >
          Sim, está certo
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onErrado();
          }}
          className="flex h-14 w-full items-center justify-center rounded-2xl border border-white/50 bg-white/10 text-base font-medium transition active:scale-[0.98]"
        >
          Algo está errado
        </button>
      </div>

      <p className="text-sm opacity-65">Toque na tela ou aperte espaço para continuar · {restante}s</p>
    </div>
  );
};

export default ConferirBatida;
