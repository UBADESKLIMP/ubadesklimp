import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { QrCode, Wifi, WifiOff, Clock, Smartphone } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import Teclado, { FUNDO_TELA } from '@/components/ponto/Teclado';
import Aviso from '@/components/ponto/Aviso';
import { usePontoInstalavel } from '@/hooks/usePontoInstalavel';
import { usePontoQr, type StatusDispositivo } from '@/hooks/usePontoQr';
import { TIPO_LABEL } from '@/hooks/usePontoQuiosque';

interface AvisoAtual {
  ok: boolean;
  nome?: string;
  destaque?: string;
  detalhe?: string;
  mensagem?: string;
  codigo?: string;
}

/**
 * Tela do QR impresso (PRD 4.2). Vive no celular da pessoa, aberta pela câmera
 * nativa. Igual ao balcão, só o PIN: um papel colado na parede não deve virar
 * a lista de quem trabalha na loja.
 */
const PontoQr = () => {
  usePontoInstalavel();
  const { token } = useParams<{ token: string }>();
  const {
    contexto,
    carregando,
    recarregar,
    verificarDispositivo,
    liberarDispositivo,
    baterPorPin,
    pedirBatida,
    abrirLoja,
  } = usePontoQr(token);

  const [pin, setPin] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<AvisoAtual | null>(null);
  const [liberar, setLiberar] = useState<{ nome: string; status: StatusDispositivo } | null>(null);
  const [apelido, setApelido] = useState('');
  // Só fora do Wi-Fi: abrir a loja marcando quem estava na porta.
  const [abrindo, setAbrindo] = useState(false);
  const [porta, setPorta] = useState<{
    pin: string;
    nome: string;
    pessoas: { funcionario_id: string; nome: string }[];
  } | null>(null);
  const [marcados, setMarcados] = useState<string[]>([]);

  const voltar = () => {
    setPin('');
    setAviso(null);
    setLiberar(null);
    setApelido('');
    setAbrindo(false);
    setPorta(null);
    setMarcados([]);
  };

  useEffect(() => {
    document.title = 'Bater ponto · Ubadesklimp';
  }, []);

  // Mesma regra do balcão: Esc desiste e volta pro começo.
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        voltar();
      }
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  });

  const horaDe = (iso?: string) =>
    iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';

  const recusar = (r: { motivo?: string; mensagem?: string }) => {
    // O Wi-Fi voltou no meio do caminho: a tela passa para o jeito normal.
    if (r.motivo === 'na_rede') recarregar();
    setAbrindo(false);
    setPorta(null);
    setAviso({ ok: false, mensagem: r.mensagem });
  };

  const verPorta = async () => {
    if (pin.length !== 4) return;
    setEnviando(true);
    const r = await abrirLoja(pin);
    setEnviando(false);
    setPin('');
    if (!r.ok) return recusar(r);
    setPorta({ pin, nome: r.nome ?? '', pessoas: r.pendentes ?? [] });
  };

  const enviarAbertura = async () => {
    if (!porta) return;
    setEnviando(true);
    const r = await abrirLoja(porta.pin, marcados);
    setEnviando(false);
    if (!r.ok) return recusar(r);
    setPorta(null);
    setAbrindo(false);
    setMarcados([]);
    setAviso(
      r.criados
        ? {
            ok: true,
            nome: r.nome,
            destaque: horaDe(r.registrado_em),
            detalhe: r.criados === 1 ? '1 entrada enviada' : `${r.criados} entradas enviadas`,
            mensagem: 'Aguardando o administrador autorizar.',
          }
        : { ok: false, mensagem: 'Nada para enviar: essas pessoas já têm entrada ou pedido hoje.' }
    );
  };

  const confirmar = async () => {
    if (pin.length !== 4) return;
    setEnviando(true);

    if (contexto && !contexto.rede_ok) {
      const r = await pedirBatida(pin);
      setEnviando(false);
      setPin('');
      if (!r.ok) return recusar(r);
      setAviso({
        ok: true,
        nome: r.nome,
        destaque: horaDe(r.registrado_em),
        detalhe: r.tipo ? TIPO_LABEL[r.tipo] : 'Pedido enviado',
        mensagem: r.mensagem,
      });
      return;
    }

    // Antes de tentar bater, conferir o aparelho: a mensagem fica mais útil
    // ("seu celular ainda não foi liberado") do que uma recusa seca.
    const d = await verificarDispositivo(pin);
    if (!d.ok) {
      setEnviando(false);
      setPin('');
      setAviso({ ok: false, mensagem: d.mensagem });
      return;
    }
    if (d.status !== 'aprovado') {
      setEnviando(false);
      setLiberar({ nome: d.nome ?? '', status: (d.status ?? 'novo') as StatusDispositivo });
      return;
    }

    const r = await baterPorPin(pin);
    setEnviando(false);
    setPin('');

    if (!r.ok) {
      setAviso({ ok: false, mensagem: r.mensagem });
      return;
    }

    setAviso({
      ok: true,
      nome: r.nome,
      destaque: horaDe(r.registrado_em),
      detalhe: r.tipo ? TIPO_LABEL[r.tipo] : 'Registrado',
      mensagem: r.ignorada ? r.mensagem : undefined,
      codigo: r.ignorada ? undefined : r.codigo,
    });
  };

  const pedirLiberacao = async () => {
    if (pin.length !== 4) return;
    setEnviando(true);
    const r = await liberarDispositivo(pin, apelido.trim() || undefined);
    setEnviando(false);
    setPin('');

    if (!r.ok) {
      setAviso({ ok: false, mensagem: r.mensagem });
      return;
    }
    setAviso({ ok: true, destaque: 'Pedido enviado', mensagem: r.mensagem });
    setLiberar(null);
  };

  if (carregando) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: FUNDO_TELA }}>
        <Clock className="h-8 w-8 animate-pulse text-white/60" />
      </div>
    );
  }

  if (!contexto?.ok) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center text-white p-6 gap-4 text-center" style={{ background: FUNDO_TELA }}>
        <QrCode className="h-12 w-12 text-white/60" />
        <h1 className="text-2xl font-heading">Este QR não vale mais</h1>
        <p className="text-white/75 max-w-xs">
          O código foi trocado. Peça o novo para o gestor e cole no lugar deste.
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen text-white flex flex-col" style={{ background: FUNDO_TELA }}>
      {aviso && <Aviso {...aviso} onFim={voltar} />}

      <header className="flex items-center justify-between px-5 py-3.5">
        <span className="text-xs text-white/60 flex items-center gap-1.5">
          <QrCode className="h-3.5 w-3.5" />
          {contexto.local}
        </span>
        <span
          className={cn(
            'flex items-center gap-1.5 text-xs',
            contexto.rede_ok ? 'text-emerald-300' : 'text-amber-300'
          )}
        >
          {contexto.rede_ok ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
          {contexto.rede_ok ? 'rede da loja' : 'fora da rede'}
        </span>
      </header>

      {!contexto.rede_ok && (
        <p className="bg-amber-500/20 text-amber-100 text-sm px-5 py-3 text-center">
          Fora do Wi-Fi da loja: a batida guarda a hora e só vale depois que o administrador
          autorizar.
        </p>
      )}

      {liberar ? (
        <main className="flex-1 flex flex-col items-center justify-center p-6 gap-6 text-center">
          <div className="h-12 w-12 rounded-full bg-white/10 flex items-center justify-center">
            <Smartphone className="h-6 w-6 text-amber-300" />
          </div>
          <div>
            <p className="text-xl font-heading">{liberar.nome}</p>
            <p className="text-sm text-white/75 mt-1.5 max-w-xs">
              {liberar.status === 'revogado'
                ? 'Este celular foi bloqueado. Fale com o gestor antes de tentar de novo.'
                : liberar.status === 'pendente'
                  ? 'Seu celular já está esperando o gestor liberar.'
                  : 'Este celular ainda não é o seu aparelho liberado. Confirme com seu PIN que ele é seu — depois o gestor libera.'}
            </p>
          </div>

          {liberar.status !== 'revogado' && (
            <>
              <Input
                value={apelido}
                onChange={(e) => setApelido(e.target.value)}
                placeholder="Apelido do aparelho (ex.: meu Moto G)"
                className="h-12 max-w-xs bg-white/10 border-white/25 text-white placeholder:text-white/50"
              />
              <Teclado
                valor={pin}
                onChange={setPin}
                onConfirmar={pedirLiberacao}
                confirmando={enviando}
                plano
              />
            </>
          )}

          <button
            type="button"
            onClick={voltar}
            className="text-sm text-white/75 hover:text-white py-2 px-4"
          >
            Voltar
          </button>
        </main>
      ) : porta ? (
        <main className="flex-1 flex flex-col items-center p-6 gap-4 w-full max-w-sm mx-auto">
          <div className="text-center">
            <p className="text-xl font-heading">{porta.nome}</p>
            <p className="text-sm text-white/75 mt-1">
              Marque quem estava na porta. A sua entrada vai junto.
            </p>
          </div>
          <ul className="w-full space-y-2">
            {porta.pessoas.map((p) => (
              <li key={p.funcionario_id}>
                <label className="flex items-center gap-3 rounded-lg bg-white/10 px-4 py-3.5">
                  <input
                    type="checkbox"
                    className="h-5 w-5"
                    checked={marcados.includes(p.funcionario_id)}
                    onChange={(e) => {
                      const marcou = e.target.checked;
                      setMarcados((m) =>
                        marcou ? [...m, p.funcionario_id] : m.filter((id) => id !== p.funcionario_id)
                      );
                    }}
                  />
                  <span>{p.nome}</span>
                </label>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={enviarAbertura}
            disabled={enviando}
            className="w-full rounded-lg bg-white text-[#0b1020] font-medium py-3.5 disabled:opacity-50"
          >
            {enviando ? 'Enviando…' : 'Enviar para autorização'}
          </button>
          <button type="button" onClick={voltar} className="text-sm text-white/75 py-2 px-4">
            Voltar
          </button>
        </main>
      ) : (
        <main className="flex-1 flex flex-col items-center justify-center p-6 gap-7">
          <p className="text-sm text-white/75">
            {abrindo ? 'PIN de quem está abrindo a loja' : 'Digite seu PIN para bater o ponto'}
          </p>
          <Teclado
            valor={pin}
            onChange={setPin}
            onConfirmar={abrindo ? verPorta : confirmar}
            confirmando={enviando}
            tom={abrindo ? 'loja' : 'ponto'}
            plano
          />
          {!contexto.rede_ok && (
            <button
              type="button"
              onClick={() => {
                setPin('');
                setAbrindo(!abrindo);
              }}
              className="rounded-lg border border-white/30 text-sm px-5 py-3"
            >
              {abrindo ? 'Voltar' : 'Abrir a loja'}
            </button>
          )}
        </main>
      )}
    </div>
  );
};

export default PontoQr;
