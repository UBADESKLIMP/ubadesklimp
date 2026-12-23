import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Wifi, WifiOff, Clock, DoorOpen, PackagePlus, Unlock, Loader2, ArrowLeft, ClipboardCheck, Footprints } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { supabase } from '@/integrations/supabase/client';
import Teclado, { FUNDO_TELA } from '@/components/ponto/Teclado';
import AjustaNaTela from '@/components/ponto/AjustaNaTela';
import Aviso from '@/components/ponto/Aviso';
import Bastidor from '@/components/ponto/Bastidor';
import AbrirLoja from '@/components/ponto/AbrirLoja';
import MeuPontoQuiosque from '@/components/ponto/MeuPontoQuiosque';
import ConferirBatida from '@/components/ponto/ConferirBatida';
import EntradaEsquecida from '@/components/ponto/EntradaEsquecida';
import PedirChinelo from '@/components/ponto/PedirChinelo';
import ConfirmarChinelos from '@/components/ponto/ConfirmarChinelos';
import ReportarFaltante from '@/components/ponto/ReportarFaltante';
import CaixaQuiosque from '@/components/ponto/CaixaQuiosque';
import { usePontoInstalavel } from '@/hooks/usePontoInstalavel';
import {
  usePontoQuiosque,
  usePontoPainel,
  TIPO_LABEL,
  type Atalho,
  type FichaDaEstacao,
  type MarcacaoDeHoje,
  type ResultadoBatida,
} from '@/hooks/usePontoQuiosque';

/** Volta sozinho pra tela inicial depois disso sem ninguém tocar (PRD 4.6). */
const SEGUNDOS_ATE_LIMPAR = 30;

/** A partir desta hora o botão "Abrir loja" vira "Fechar loja" (o banco confere a mesma hora). */
const HORA_DE_FECHAR = 18;

/**
 * O horário é o herói do quiosque: enorme, em branco sobre o degradê da tela
 * (que é escuro por desenho, então o branco vale em qualquer tema).
 */
const RelogioQuiosque = ({ local, aoSegurar }: { local?: string | null; aoSegurar?: () => void }) => {
  const [agora, setAgora] = useState(new Date());
  // Segurar o relógio por 3 segundos abre a tela escondida do caixa.
  const segurando = useRef<ReturnType<typeof setTimeout> | null>(null);
  const soltar = () => {
    if (segurando.current) clearTimeout(segurando.current);
    segurando.current = null;
  };
  useEffect(() => soltar, []);
  useEffect(() => {
    const t = setInterval(() => setAgora(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const hora = agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  return (
    <div className="text-center text-white lg:text-left">
      {local && (
        <p className="mb-3 text-sm font-bold uppercase tracking-[0.14em] text-white/70 lg:mb-6 lg:text-base">
          Ponto · {local}
        </p>
      )}
      <p
        onPointerDown={() => {
          if (!aoSegurar) return;
          soltar();
          segurando.current = setTimeout(aoSegurar, 3000);
        }}
        onPointerUp={soltar}
        onPointerLeave={soltar}
        onPointerCancel={soltar}
        onContextMenu={(e) => aoSegurar && e.preventDefault()}
        className="select-none font-mono text-[clamp(3.6rem,17vw,6.5rem)] font-medium leading-none tracking-tight tabular-nums text-white lg:text-[clamp(5.5rem,12.5vw,13rem)]"
      >
        {hora}
      </p>
      <p className="mt-3 text-base font-semibold text-white/85 first-letter:uppercase lg:mt-6 lg:text-2xl">
        {agora.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}
      </p>
    </div>
  );
};

interface AvisoAtual {
  ok: boolean;
  nome?: string;
  destaque?: string;
  detalhe?: string;
  mensagem?: string;
  codigo?: string;
}

type Tela = 'ponto' | 'abrir-loja' | 'faltante' | 'checar' | 'chinelo' | 'chinelos-confirmar' | 'entrada-duvida' | 'manutencao' | 'bastidor' | 'caixa';

const Ponto = () => {
  usePontoInstalavel();
  const {
    token,
    contexto,
    carregando,
    registrarEstacao,
    ativarComCodigo,
    baterPontoPorPin,
    minhasMarcacoesPorPin,
    saidaAlmocoSemEntradaPorPin,
    abrirLojaPorPin,
    marcarPresentesPorPin,
    fecharLojaPorPin,
    marcarSaidasPorPin,
    meuPontoPorPin,
    contestarPorPin,
    anotarChineloPorPin,
    caixaConsultarPorPin,
    caixaLancarPorPin,
    chinelosAConfirmarQtd,
    chinelosAConfirmarPorPin,
    decidirChineloPorPin,
    buscarProduto,
    reportarFaltantesPorPin,
    abrirBastidor,
    salvarAtalhos,
    voltarAoModoFacil,
  } = usePontoQuiosque();

  // Modo demonstração: serve pra mostrar o quiosque a alguém, de qualquer
  // aparelho, sem precisar que ele seja uma estação. Não escreve nada — toda
  // ação devolve um aviso dizendo que foi demonstração.
  const [params] = useSearchParams();
  const demo = params.get('demo') === '1';
  // Ponto de verdade aberto pelo painel: sem estação, com a regra da rede
  // valendo por pessoa.
  const painel = params.get('painel') === '1';
  const doPainel = usePontoPainel(painel);

  // Quiosque fixo não fica com login de ninguém: voltou para o ponto, o painel sai.
  // Só quando há sessão nesta janela, para não derrubar outra aberta.
  const eQuiosqueFixo = !demo && !painel && Boolean(token) && contexto?.ok === true;
  useEffect(() => {
    if (!eQuiosqueFixo) return;
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) supabase.auth.signOut({ scope: 'local' });
    });
  }, [eQuiosqueFixo]);

  const [tela, setTela] = useState<Tela>('ponto');
  // Primeira batida do dia fora de hora: guarda o PIN só até a pessoa responder.
  const [duvida, setDuvida] = useState<{ pin: string; nome?: string; escalaEntrada?: string; agora?: string } | null>(null);
  const [pin, setPin] = useState('');
  const [aviso, setAviso] = useState<AvisoAtual | null>(null);
  // Depois da batida: o dia da pessoa e a pergunta "está certo?".
  const [conferir, setConferir] = useState<{ nome?: string; marcacoes: MarcacaoDeHoje[]; pin: string } | null>(null);
  const [pinChecar, setPinChecar] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [nomeEstacao, setNomeEstacao] = useState('PC da frente');
  const [codigoEstacao, setCodigoEstacao] = useState('');
  const [ativando, setAtivando] = useState(false);
  const [erroRegistro, setErroRegistro] = useState<string | null>(null);
  const [ficha, setFicha] = useState<FichaDaEstacao | null>(null);
  const [pinBastidor, setPinBastidor] = useState('');

  // Pedidos de chinelo que o cliente fez pelo QR e esperam um funcionário aceitar.
  const [chinelosPendentes, setChinelosPendentes] = useState(0);

  // O quiosque fica aberto o dia inteiro: confere a hora para o botão virar sozinho.
  const [fechando, setFechando] = useState(() => new Date().getHours() >= HORA_DE_FECHAR);
  useEffect(() => {
    const t = setInterval(() => setFechando(new Date().getHours() >= HORA_DE_FECHAR), 15000);
    return () => clearInterval(t);
  }, []);

  const voltarAoInicio = useCallback(() => {
    setTela('ponto');
    setPin('');
    setAviso(null);
    setConferir(null);
    setPinChecar('');
    setDuvida(null);
  }, []);

  const mostrarAviso = useCallback((a: AvisoAtual) => setAviso(a), []);

  // Na tela inicial, confere de tempos em tempos se chegou pedido de chinelo de cliente.
  useEffect(() => {
    if (demo || painel || !token || tela !== 'ponto') return;
    let vivo = true;
    const conferir = async () => {
      const n = await chinelosAConfirmarQtd();
      if (vivo) setChinelosPendentes(n);
    };
    conferir();
    const t = setInterval(conferir, 30000);
    return () => {
      vivo = false;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, painel, token, tela]);

  // Esc volta pro ponto de qualquer canto do quiosque. Quem está no balcão
  // desiste no teclado, não procurando o botão de voltar.
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      voltarAoInicio();
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [voltarAoInicio]);

  // Ninguém pode deixar meio PIN digitado na tela: sem toque, limpa.
  useEffect(() => {
    if (tela === 'ponto' && !pin && !aviso && !conferir) return;
    const t = setTimeout(voltarAoInicio, SEGUNDOS_ATE_LIMPAR * 1000);
    const resetar = () => clearTimeout(t);
    window.addEventListener('pointerdown', resetar, { once: true });
    window.addEventListener('keydown', resetar, { once: true });
    return () => {
      clearTimeout(t);
      window.removeEventListener('pointerdown', resetar);
      window.removeEventListener('keydown', resetar);
    };
  }, [tela, pin, aviso, voltarAoInicio]);

  const baterPonto = async () => {
    if (pin.length !== 4) return;

    if (painel) {
      setEnviando(true);
      const r = await doPainel.bater(pin);
      setEnviando(false);
      setPin('');
      if (!r.ok) {
        mostrarAviso({ ok: false, mensagem: r.mensagem });
        return;
      }
      const h = r.registrado_em
        ? new Date(r.registrado_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
        : '';
      mostrarAviso({
        ok: true,
        nome: r.nome,
        destaque: h,
        detalhe: r.tipo ? TIPO_LABEL[r.tipo] : 'Registrado',
        mensagem: r.ignorada ? r.mensagem : undefined,
        codigo: r.ignorada ? undefined : r.codigo,
      });
      return;
    }

    if (demo) {
      setPin('');
      avisoDeDemo();
      return;
    }
    setEnviando(true);
    const pinUsado = pin;
    const r = await baterPontoPorPin(pin);
    setEnviando(false);
    setPin('');

    // Pode ser a saída do almoço de quem esqueceu a entrada: pergunta antes de gravar.
    if (!r.ok && r.motivo === 'confirmar_entrada') {
      setDuvida({ pin: pinUsado, nome: r.nome, escalaEntrada: r.escala_entrada, agora: r.agora });
      setTela('entrada-duvida');
      return;
    }

    mostrarBatida(r, undefined, pinUsado);
  };

  /** O aviso depois de uma batida (igual para a batida normal e para a que veio da pergunta). */
  const mostrarBatida = async (r: ResultadoBatida, complemento?: string, pinDaBatida?: string) => {
    if (!r.ok) {
      mostrarAviso({ ok: false, mensagem: r.mensagem });
      return;
    }
    // Depois de qualquer batida que não seja a entrada: mostra o dia e pergunta "está certo?".
    if (pinDaBatida && !r.ignorada && r.tipo && r.tipo !== 'entrada') {
      const dia = await minhasMarcacoesPorPin(pinDaBatida);
      if (dia.ok && dia.marcacoes?.length) {
        setConferir({ nome: r.nome ?? dia.nome, marcacoes: dia.marcacoes, pin: pinDaBatida });
        return;
      }
    }
    const hora = r.registrado_em
      ? new Date(r.registrado_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      : '';
    mostrarAviso({
      ok: true,
      nome: r.nome,
      destaque: hora,
      detalhe: r.tipo ? TIPO_LABEL[r.tipo] : 'Registrado',
      mensagem: complemento ?? (r.ignorada ? r.mensagem : undefined),
      codigo: r.ignorada ? undefined : r.codigo,
    });
  };

  // "Estou chegando agora": grava a entrada de verdade, já respondida a pergunta.
  const confirmarChegando = async () => {
    if (!duvida) return;
    const r = await baterPontoPorPin(duvida.pin, 'entrada');
    setDuvida(null);
    mostrarBatida(r, undefined, duvida.pin);
  };

  // "Estou saindo para o almoço": grava a saída e abre o pedido da entrada com a hora que ele disse.
  const confirmarAlmoco = async (horaChegada: string): Promise<string | null> => {
    if (!duvida) return null;
    const r = await saidaAlmocoSemEntradaPorPin(duvida.pin, horaChegada);
    if (!r.ok) return r.mensagem ?? 'Não deu para registrar. Tente de novo.';
    setDuvida(null);
    mostrarBatida(r, `Pedido da entrada (chegou às ${r.chegada ?? horaChegada}) enviado ao gestor.`, duvida.pin);
    return null;
  };

  const confirmarManutencao = async () => {
    if (demo) {
      setPin('');
      avisoDeDemo();
      return;
    }
    setEnviando(true);
    const r = await abrirBastidor(pin);
    setEnviando(false);
    if (r.ok) {
      setFicha(r);
      setPinBastidor(pin);
      setPin('');
      setTela('bastidor');
      return;
    }
    setPin('');
    mostrarAviso({ ok: false, mensagem: r.mensagem });
  };

  const avisoDeDemo = () =>
    mostrarAviso({
      ok: true,
      destaque: 'Demonstração',
      mensagem: 'Nada foi registrado. No computador da loja isto grava a batida de verdade.',
    });

  if ((carregando && !demo && !painel) || (painel && doPainel.carregando)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F5F6F3]">
        <Clock className="h-8 w-8 animate-pulse text-[#55605F]" />
      </div>
    );
  }

  // PC ainda não registrado. O caminho principal é o código gerado no painel:
  // assim ninguém precisa logar a conta de admin neste computador.
  if (!demo && !painel && (!token || contexto?.ok === false)) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F5F6F3] text-[#141B1E] p-6 gap-5 text-center">
        <Clock className="h-12 w-12 text-[#55605F]" />
        <div>
          <h1 className="text-2xl font-heading">Este computador ainda não bate ponto</h1>
          <p className="text-[#55605F] max-w-md mt-2">
            No painel, em <span className="text-[#141B1E]">Ponto → Preparar um computador</span>,
            saem seis números. Digite eles aqui.
          </p>
        </div>

        <div className="w-full max-w-xs">
          <Input
            value={codigoEstacao}
            onChange={(e) => setCodigoEstacao(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            autoFocus
            placeholder="000000"
            className="h-16 text-center font-mono text-3xl tracking-[0.3em] bg-white border-[#DCDFD8]"
          />
          <Button
            className="h-14 text-lg w-full mt-3 bg-primary hover:bg-primary/90"
            disabled={codigoEstacao.length !== 6 || ativando}
            onClick={async () => {
              setErroRegistro(null);
              setAtivando(true);
              const r = await ativarComCodigo(codigoEstacao);
              setAtivando(false);
              if (r.ok) setCodigoEstacao('');
              else setErroRegistro(r.mensagem ?? 'Não foi possível ativar.');
            }}
          >
            {ativando && <Loader2 className="h-5 w-5 animate-spin mr-2" />}
            Ativar este computador
          </Button>
        </div>

        {erroRegistro && <p className="text-sm text-[#C0392B] max-w-sm">{erroRegistro}</p>}

        <details className="max-w-sm w-full text-left">
          <summary className="text-sm text-[#55605F] cursor-pointer text-center">
            Estou logado como administrador neste PC
          </summary>
          <div className="flex flex-col sm:flex-row gap-2 mt-3">
            <Input
              value={nomeEstacao}
              onChange={(e) => setNomeEstacao(e.target.value)}
              placeholder="Nome deste computador"
              className="h-12 bg-white border-[#DCDFD8]"
            />
            <Button
              variant="outline"
              className="h-12"
              onClick={async () => {
                setErroRegistro(null);
                const r = await registrarEstacao(nomeEstacao.trim() || 'Estação');
                if (!r.ok) setErroRegistro(r.mensagem ?? 'Não foi possível registrar.');
              }}
            >
              Registrar
            </Button>
          </div>
        </details>
      </div>
    );
  }

  // Ponto do painel sem poder bater: mostrar o teclado aqui é prometer uma
  // batida que a gravação vai recusar depois. Diz o que falta antes.
  if (painel && doPainel.contexto?.ok === false) {
    const semSessao = doPainel.contexto.motivo === 'sem_sessao';
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F5F6F3] text-[#141B1E] p-6 gap-5 text-center">
        <Clock className="h-12 w-12 text-[#55605F]" />
        <div>
          <h1 className="text-2xl font-heading">
            {semSessao ? 'Entre no painel para usar esta tela' : 'Esta tela não é para o seu acesso'}
          </h1>
          <p className="text-[#55605F] max-w-md mt-2">
            {doPainel.contexto.mensagem ?? 'Não conseguimos identificar o seu acesso.'}
          </p>
        </div>
        <Button className="h-14 text-lg px-8 bg-primary hover:bg-primary/90" asChild>
          <Link to={semSessao ? '/auth' : '/admin'}>{semSessao ? 'Entrar' : 'Voltar ao painel'}</Link>
        </Button>
      </div>
    );
  }

  const atalhos = (contexto?.atalhos ?? ['bater_ponto', 'abrir_loja', 'reportar_faltante']) as Atalho[];
  const temQuemAbra = demo || (contexto?.funcionarios ?? []).some((f) => f.pode_abrir_loja);
  // Abrir loja e reportar faltante escrevem de verdade e precisam da estação.
  // Mostrar meio funcionando numa demonstração é pior que não mostrar.
  const mostraAbrirLoja = !demo && !painel && atalhos.includes('abrir_loja') && temQuemAbra;
  const mostraFaltante = !demo && !painel && atalhos.includes('reportar_faltante');
  // Consulta só de leitura, útil para todo mundo: não depende de atalho configurado.
  const mostraChecar = !demo && !painel;
  // Anotar pedido de chinelo grava de verdade e precisa da estação, como o faltante.
  const mostraChinelo = !demo && !painel;
  const secundaria = tela !== 'ponto';

  // Tela principal do quiosque: o fundo é o degradê inteiro, sem cartão em volta.
  const emPonto = tela === 'ponto' || tela === 'abrir-loja' || tela === 'faltante' || tela === 'checar' || tela === 'chinelo' || tela === 'chinelos-confirmar' || tela === 'entrada-duvida' || tela === 'manutencao' || tela === 'caixa';

  return (
    <div
      className={cn(
        'h-[100dvh] overflow-hidden flex flex-col',
        emPonto ? 'text-white' : 'bg-[#F5F6F3] text-[#141B1E]'
      )}
      style={emPonto ? { background: FUNDO_TELA } : undefined}
    >
      {aviso && <Aviso {...aviso} onFim={voltarAoInicio} />}
      {conferir && (
        <ConferirBatida
          nome={conferir.nome}
          marcacoes={conferir.marcacoes}
          onFim={voltarAoInicio}
          onErrado={() => {
            setPinChecar(conferir.pin);
            setConferir(null);
            setTela('checar');
          }}
        />
      )}

      <header className="flex items-center justify-between px-5 py-3.5">
        <span className={cn('text-xs tracking-wide', emPonto ? 'text-white/60' : 'text-[#8A9290]')}>
          {demo
            ? 'Demonstração · como a equipe vê'
            : painel
              ? `${doPainel.contexto?.local ?? 'Ponto'} · pelo painel`
              : `${contexto?.local} · ${contexto?.estacao}`}
        </span>
        <div className="flex items-center gap-4">
          {demo ? (
            <span className="text-[10px] uppercase tracking-wider font-semibold bg-[#B8860B] text-white rounded px-2 py-0.5 -rotate-1">
              demonstração
            </span>
          ) : painel ? (
            <span
              className={cn(
                'flex items-center gap-1.5 text-xs',
                doPainel.contexto?.rede_ok ? (emPonto ? 'text-emerald-300' : 'text-[#2F9E44]') : (emPonto ? 'text-white/60' : 'text-[#8A9290]')
              )}
            >
              {doPainel.contexto?.rede_ok ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              {doPainel.contexto?.rede_ok ? 'rede da loja' : 'fora da loja'}
            </span>
          ) : (
            <span
              className={cn(
                'flex items-center gap-1.5 text-xs',
                contexto?.rede_ok ? (emPonto ? 'text-emerald-300' : 'text-[#2F9E44]') : (emPonto ? 'text-red-300' : 'text-[#C0392B]')
              )}
            >
              {contexto?.rede_ok ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              {contexto?.rede_ok ? 'rede da loja' : 'fora da rede'}
            </span>
          )}
          {!demo && !painel && (
            <button
              type="button"
              onClick={() => {
                setPin('');
                setTela('manutencao');
              }}
              className={cn('p-1', emPonto ? 'text-white/30 hover:text-white/70' : 'text-[#8A9290]/50 hover:text-[#55605F]')}
              aria-label="Sair do modo quiosque"
            >
              <Unlock className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* ---------------------------------------------- bater ponto: o centro */}
      <AjustaNaTela>
        {tela === 'ponto' && (
          <main className="flex flex-1 flex-col items-center justify-center gap-5 px-6 pb-4 lg:gap-6 lg:grid lg:grid-cols-[1.35fr_1fr] lg:gap-6 lg:px-14 lg:pb-10">
            <RelogioQuiosque
              local={demo ? undefined : painel ? doPainel.contexto?.local : contexto?.local}
              aoSegurar={
                demo || painel
                  ? undefined
                  : () => {
                      setPin('');
                      setTela('caixa');
                    }
              }
            />

            <div className="w-full lg:flex lg:flex-col lg:items-center lg:justify-center">
              <p className="mb-4 text-center text-base font-medium text-white/85 lg:mb-6 lg:text-lg">
                {painel ? 'Digite o PIN de quem está batendo' : 'Digite seu PIN para bater o ponto'}
              </p>
              <Teclado
                valor={pin}
                onChange={setPin}
                onConfirmar={baterPonto}
                confirmando={enviando}
                plano
              />
            </div>
          </main>
        )}

        {tela === 'abrir-loja' && (
          <AbrirLoja
            // Virou 18h com a tela aberta: recomeça no PIN em vez de misturar entrada e saída.
            key={fechando ? 'fechar' : 'abrir'}
            fechando={fechando}
            abrirLoja={fechando ? fecharLojaPorPin : abrirLojaPorPin}
            marcarPresentes={fechando ? marcarSaidasPorPin : marcarPresentesPorPin}
            onFim={mostrarAviso}
            onVoltar={voltarAoInicio}
          />
        )}

        {tela === 'faltante' && (
          <ReportarFaltante
            buscarProduto={buscarProduto}
            reportarFaltantes={reportarFaltantesPorPin}
            onFim={mostrarAviso}
            onVoltar={voltarAoInicio}
          />
        )}

        {tela === 'entrada-duvida' && duvida && (
          <EntradaEsquecida
            nome={duvida.nome}
            escalaEntrada={duvida.escalaEntrada}
            agora={duvida.agora}
            onChegando={confirmarChegando}
            onAlmoco={confirmarAlmoco}
            onVoltar={voltarAoInicio}
          />
        )}

        {tela === 'caixa' && (
          <CaixaQuiosque consultar={caixaConsultarPorPin} lancar={caixaLancarPorPin} onVoltar={voltarAoInicio} />
        )}

        {tela === 'chinelo' && (
          <PedirChinelo anotar={anotarChineloPorPin} onFim={mostrarAviso} onVoltar={voltarAoInicio} />
        )}

        {tela === 'chinelos-confirmar' && (
          <ConfirmarChinelos listar={chinelosAConfirmarPorPin} decidir={decidirChineloPorPin} onFim={mostrarAviso} />
        )}

        {tela === 'checar' && (
          <MeuPontoQuiosque
            meuPonto={meuPontoPorPin}
            contestar={contestarPorPin}
            onFim={mostrarAviso}
            onVoltar={voltarAoInicio}
            pinInicial={pinChecar || undefined}
          />
        )}

        {tela === 'bastidor' && ficha && (
          <Bastidor
            ficha={ficha}
            salvarAtalhos={(a) => salvarAtalhos(pinBastidor, a)}
            onModoFacil={() => {
              setPinBastidor('');
              setFicha(null);
              voltarAoModoFacil();
              voltarAoInicio();
            }}
            onAbrirPainel={() => {
              window.location.href = '/admin';
            }}
          />
        )}

        {tela === 'manutencao' && (
          <main className="flex-1 flex flex-col items-center justify-center p-6 gap-7">
            <div className="text-center">
              <p className="text-xl font-heading">Sair do modo quiosque</p>
              <p className="text-sm text-white/75 mt-1.5 max-w-xs">
                PIN de manutenção. Vale só neste computador e dentro da loja.
              </p>
            </div>

            <Teclado
              valor={pin}
              onChange={setPin}
              onConfirmar={confirmarManutencao}
              confirmando={enviando}
              plano
            />

            <button
              type="button"
              onClick={voltarAoInicio}
              className="text-sm text-white/75 hover:text-white py-2 px-4"
            >
              Cancelar
            </button>
          </main>
        )}
      </AjustaNaTela>

      {/* ------------------------------------- resto: rodapé, fora do caminho */}
      <footer className={cn('px-5 pb-5 pt-2', tela === 'bastidor' && 'hidden')}>
        {secundaria ? (
          <button
            type="button"
            onClick={voltarAoInicio}
            // Nas telas de fundo escuro o cinza antigo sumia: o botão precisa aparecer.
            className={cn(
              'flex items-center gap-2 rounded-xl px-5 py-3 text-base font-medium transition',
              emPonto
                ? 'border border-white/25 bg-white/10 text-white hover:bg-white/15'
                : 'text-sm text-[#55605F] hover:text-[#141B1E]'
            )}
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar ao ponto
          </button>
        ) : (
          <div className={cn('flex items-center justify-center gap-2 border-t pt-4', emPonto ? 'border-white/15' : 'border-[#DCDFD8]')}>
            {demo && (
              <p className={cn('text-xs text-center max-w-md', emPonto ? 'text-white/60' : 'text-[#8A9290]')}>
                Demonstração: digite quatro números para ver a tela de confirmação. No computador
                da loja ainda aparecem aqui os botões de abrir a loja e reportar faltante.
              </p>
            )}
            {painel && (
              <p className={cn('text-xs text-center max-w-md', emPonto ? 'text-white/60' : 'text-[#8A9290]')}>
                Isto grava de verdade, com o PIN de qualquer pessoa. Se o PIN não for o seu, a
                batida sai no seu nome e fica pendente de confirmação dela.
              </p>
            )}
            {mostraAbrirLoja && (
              <button
                type="button"
                onClick={() => {
                  setPin('');
                  setTela('abrir-loja');
                }}
                className={cn('flex items-center gap-2 text-sm rounded-xl px-4 py-3 transition', emPonto ? 'text-white/85 hover:bg-white/10' : 'text-[#55605F] hover:text-[#141B1E] hover:bg-white')}
              >
                <DoorOpen className="h-4 w-4" />
                {fechando ? 'Fechar loja' : 'Abrir loja'}
              </button>
            )}
            {mostraChecar && (
              <button
                type="button"
                onClick={() => {
                  setPin('');
                  setTela('checar');
                }}
                className={cn('flex items-center gap-2 text-sm rounded-xl px-4 py-3 transition', emPonto ? 'text-white/85 hover:bg-white/10' : 'text-[#55605F] hover:text-[#141B1E] hover:bg-white')}
              >
                <ClipboardCheck className="h-4 w-4" />
                Meu ponto
              </button>
            )}
            {mostraChinelo && chinelosPendentes > 0 && (
              <button
                type="button"
                onClick={() => {
                  setPin('');
                  setTela('chinelos-confirmar');
                }}
                className="relative flex items-center gap-2 rounded-xl bg-[#C0392B] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#d4483a]"
              >
                <Footprints className="h-4 w-4" />
                Chinelo para confirmar
                <span className="ml-1 rounded-full bg-white px-2 py-0.5 text-xs font-bold text-[#C0392B]">
                  {chinelosPendentes}
                </span>
              </button>
            )}
            {mostraChinelo && (
              <button
                type="button"
                onClick={() => {
                  setPin('');
                  setTela('chinelo');
                }}
                className={cn('flex items-center gap-2 text-sm rounded-xl px-4 py-3 transition', emPonto ? 'text-white/85 hover:bg-white/10' : 'text-[#55605F] hover:text-[#141B1E] hover:bg-white')}
              >
                <Footprints className="h-4 w-4" />
                Pedir chinelo
              </button>
            )}
            {mostraFaltante && (
              <button
                type="button"
                onClick={() => {
                  setPin('');
                  setTela('faltante');
                }}
                className={cn('flex items-center gap-2 text-sm rounded-xl px-4 py-3 transition', emPonto ? 'text-white/85 hover:bg-white/10' : 'text-[#55605F] hover:text-[#141B1E] hover:bg-white')}
              >
                <PackagePlus className="h-4 w-4" />
                Reportar faltante
              </button>
            )}
          </div>
        )}
      </footer>
    </div>
  );
};

export default Ponto;
