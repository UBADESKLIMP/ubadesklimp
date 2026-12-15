import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, ClipboardCopy, ExternalLink, FileText, Inbox, MessageCircle, RefreshCw, Trash2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import AdminPageHeader from '@/components/admin/AdminPageHeader';
import AdminEmptyState from '@/components/admin/AdminEmptyState';
import AdminLoadingState from '@/components/admin/AdminLoadingState';
import { useEquipeAccess } from '@/hooks/useEquipeAccess';
import OrcamentoEditor, { type ItemOrcamento, type OrcamentoRegistro } from '@/components/orcamentos/OrcamentoEditor';

interface Mensagem {
  id: string;
  contato: string;
  recebida_em: string;
  tipo: 'texto' | 'audio' | 'foto' | 'documento';
  texto: string | null;
  categoria: string | null;
  status: 'novo' | 'pronto' | 'precisa_voce' | 'respondido' | 'descartado';
  resposta_sugerida: string | null;
  motivo: string | null;
  orcamento_id: string | null;
}

interface Varredura {
  id: string;
  status: 'pedida' | 'em_andamento' | 'concluida';
  pedida_em: string;
  resumo: string | null;
}

type Aba = 'pronto' | 'precisa' | 'respondido';

// As tabelas da triagem são novas e ainda não estão nos tipos gerados do Supabase.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tabela = (nome: string) => (supabase as unknown as { from: (t: string) => any }).from(nome);

const hora = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).format(new Date(iso));

const ROTULO_CATEGORIA: Record<string, string> = {
  orcamento: 'Orçamento', pergunta: 'Pergunta', troca: 'Troca / falta', financeiro: 'Financeiro', entrega: 'Entrega', outro: 'Outro',
};
const ROTULO_TIPO: Record<string, string> = { texto: 'Texto', audio: 'Áudio', foto: 'Foto', documento: 'Documento' };

const soNumeros = (s: string) => s.replace(/\D/g, '');

/**
 * Caixa de triagem do WhatsApp: o que chegou enquanto a equipe estava ocupada.
 * A IA já separa por tipo, deixa a resposta pronta quando a loja sabe responder e monta o orçamento
 * em rascunho. Nada vai para o cliente sem uma pessoa conferir e enviar.
 */
const TriagemManager = () => {
  const equipeAccess = useEquipeAccess();
  const empresaId = equipeAccess.empresaIds[0] ?? null;
  const { toast } = useToast();

  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [varredura, setVarredura] = useState<Varredura | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [aba, setAba] = useState<Aba>('pronto');
  const [respostas, setRespostas] = useState<Record<string, string>>({});
  const [orcamento, setOrcamento] = useState<OrcamentoRegistro | null>(null);
  const [pedindo, setPedindo] = useState(false);

  const carregar = useCallback(async () => {
    if (!empresaId) return;
    const desde = new Date(Date.now() - 3 * 86400000).toISOString();
    const [m, v] = await Promise.all([
      tabela('triagem_mensagens').select('*').eq('empresa_id', empresaId).neq('status', 'descartado').gte('recebida_em', desde).order('recebida_em', { ascending: false }).limit(300),
      tabela('triagem_varreduras').select('*').eq('empresa_id', empresaId).order('pedida_em', { ascending: false }).limit(1),
    ]);
    setMensagens((m.data ?? []) as Mensagem[]);
    setVarredura(((v.data ?? [])[0] as Varredura | undefined) ?? null);
    setCarregando(false);
  }, [empresaId]);

  useEffect(() => {
    carregar();
    const t = setInterval(carregar, 15000);
    return () => clearInterval(t);
  }, [carregar]);

  const pedirVarredura = async () => {
    if (!empresaId) return;
    setPedindo(true);
    const { error } = await tabela('triagem_varreduras').insert({ empresa_id: empresaId });
    setPedindo(false);
    if (error) {
      toast({ title: 'Não consegui pedir', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: 'Pedido enviado', description: 'O assistente vai puxar as mensagens do WhatsApp da loja e preparar tudo aqui.' });
    carregar();
  };

  const mudar = async (m: Mensagem, status: 'respondido' | 'descartado') => {
    const { error } = await tabela('triagem_mensagens').update({ status, resolvido_em: new Date().toISOString() }).eq('id', m.id);
    if (error) toast({ title: 'Não salvou', description: error.message, variant: 'destructive' });
    else carregar();
  };

  const copiar = async (m: Mensagem) => {
    await navigator.clipboard.writeText(respostas[m.id] ?? m.resposta_sugerida ?? '');
    toast({ title: 'Resposta copiada', description: 'Cole no WhatsApp e confira antes de enviar.' });
  };

  const abrirOrcamento = async (id: string) => {
    const { data, error } = await supabase.from('orcamentos').select('*').eq('id', id).maybeSingle();
    if (error || !data) {
      toast({ title: 'Não achei o orçamento', variant: 'destructive' });
      return;
    }
    setOrcamento({
      ...data,
      situacao: data.situacao as OrcamentoRegistro['situacao'],
      itens: (Array.isArray(data.itens) ? data.itens : []) as unknown as ItemOrcamento[],
    });
  };

  if (equipeAccess.loading) return <AdminLoadingState />;
  if (!empresaId) {
    return <AdminEmptyState icon={Inbox} title="Nenhuma empresa vinculada a você" description="Cadastre a empresa em Equipe → Configurações." />;
  }

  if (orcamento) {
    return (
      <div>
        <AdminPageHeader icon={FileText} title="Orçamento da triagem" />
        <OrcamentoEditor
          empresaId={empresaId}
          orcamento={orcamento}
          onVoltar={() => setOrcamento(null)}
          onSalvou={() => {
            setOrcamento(null);
            carregar();
          }}
        />
      </div>
    );
  }

  const daAba = mensagens.filter((m) =>
    aba === 'pronto' ? m.status === 'pronto' : aba === 'precisa' ? m.status === 'precisa_voce' || m.status === 'novo' : m.status === 'respondido',
  );
  const conta = (a: Aba) =>
    mensagens.filter((m) => (a === 'pronto' ? m.status === 'pronto' : a === 'precisa' ? m.status === 'precisa_voce' || m.status === 'novo' : m.status === 'respondido')).length;

  const emAndamento = varredura && varredura.status !== 'concluida';

  return (
    <div>
      <AdminPageHeader
        icon={Inbox}
        title="Caixa de triagem"
        description="O que chegou no WhatsApp enquanto a equipe estava ocupada. O assistente já separou, deixou resposta e orçamento prontos: confira, ajuste e envie."
        action={
          <Button onClick={pedirVarredura} disabled={pedindo || !!emAndamento} className="h-11 bg-adm-accent text-white hover:bg-adm-accent/90">
            <RefreshCw className={`mr-2 h-4 w-4 ${emAndamento ? 'animate-spin' : ''}`} />
            {emAndamento ? 'Puxando mensagens...' : 'Puxar mensagens do WhatsApp'}
          </Button>
        }
      />

      {varredura && (
        <p className="mb-4 text-xs text-adm-muted">
          Última busca: {hora(varredura.pedida_em)} ·{' '}
          {varredura.status === 'pedida' ? 'esperando o assistente' : varredura.status === 'em_andamento' ? 'em andamento' : varredura.resumo || 'concluída'}
        </p>
      )}

      <Tabs value={aba} onValueChange={(v) => setAba(v as Aba)} className="mb-4">
        <TabsList className="h-auto flex-wrap bg-adm-surface">
          <TabsTrigger value="pronto">Pronto para conferir ({conta('pronto')})</TabsTrigger>
          <TabsTrigger value="precisa">Preciso de você ({conta('precisa')})</TabsTrigger>
          <TabsTrigger value="respondido">Já respondi ({conta('respondido')})</TabsTrigger>
        </TabsList>
      </Tabs>

      {carregando ? (
        <AdminLoadingState />
      ) : daAba.length === 0 ? (
        <AdminEmptyState icon={Inbox} title="Nada por aqui" description="Aperte “Puxar mensagens do WhatsApp” para o assistente olhar as conversas novas." />
      ) : (
        <div className="space-y-3">
          {daAba.map((m) => {
            const numero = soNumeros(m.contato);
            const resposta = respostas[m.id] ?? m.resposta_sugerida ?? '';
            return (
              <div key={m.id} className="rounded-xl border border-adm-line bg-adm-surface p-4">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-adm-ink">{m.contato}</p>
                  <span className="text-xs text-adm-muted">{hora(m.recebida_em)}</span>
                  {m.categoria && <span className="rounded-full bg-adm-accent-soft px-2 py-0.5 text-xs font-medium text-adm-ink">{ROTULO_CATEGORIA[m.categoria] ?? m.categoria}</span>}
                  {m.tipo !== 'texto' && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">{ROTULO_TIPO[m.tipo]}</span>}
                </div>
                {m.texto && <p className="mb-2 whitespace-pre-wrap rounded-lg bg-black/5 px-3 py-2 text-sm text-adm-ink">{m.texto}</p>}
                {m.motivo && (
                  <p className="mb-2 flex items-start gap-1.5 text-xs text-adm-muted">
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {m.motivo}
                  </p>
                )}
                {m.status !== 'respondido' && (m.status === 'pronto' || m.resposta_sugerida) && (
                  <Textarea
                    value={resposta}
                    onChange={(e) => setRespostas((r) => ({ ...r, [m.id]: e.target.value }))}
                    rows={2}
                    className="mb-2 border-adm-line bg-adm-surface text-adm-ink"
                    placeholder="Resposta"
                  />
                )}
                <div className="flex flex-wrap gap-2">
                  {m.orcamento_id && (
                    <Button size="sm" onClick={() => abrirOrcamento(m.orcamento_id!)} className="h-10 bg-adm-accent text-white hover:bg-adm-accent/90">
                      <FileText className="mr-1.5 h-4 w-4" /> Abrir orçamento
                    </Button>
                  )}
                  {resposta && (
                    <Button size="sm" variant="outline" onClick={() => copiar(m)} className="h-10 border-adm-line">
                      <ClipboardCopy className="mr-1.5 h-4 w-4" /> Copiar resposta
                    </Button>
                  )}
                  {numero.length >= 10 && (
                    <Button size="sm" variant="outline" asChild className="h-10 border-adm-line">
                      <a href={`https://wa.me/${numero.startsWith('55') ? numero : '55' + numero}${resposta ? `?text=${encodeURIComponent(resposta)}` : ''}`} target="_blank" rel="noreferrer">
                        <MessageCircle className="mr-1.5 h-4 w-4" /> Abrir no WhatsApp <ExternalLink className="ml-1.5 h-3 w-3" />
                      </a>
                    </Button>
                  )}
                  {m.status !== 'respondido' && (
                    <Button size="sm" variant="outline" onClick={() => mudar(m, 'respondido')} className="h-10 border-adm-line">
                      <Check className="mr-1.5 h-4 w-4" /> Já respondi
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => mudar(m, 'descartado')} className="h-10 text-adm-muted">
                    <Trash2 className="mr-1.5 h-4 w-4" /> Descartar
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default TriagemManager;
