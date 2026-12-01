import { useCallback, useMemo, useRef, useState } from 'react';
import EquipeFuncionarioFields from '@/components/equipe/EquipeFuncionarioFields';
import { Plus, UserX, UserCheck, Shield, Pencil, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from '@/components/ui/dialog';
import { useStaffMembers, StaffMember } from '@/hooks/useStaffMembers';
import { StaffPermission } from '@/hooks/useStaffAccess';
import { toast } from '@/hooks/use-toast';
import {
  funcoesConhecidas,
  normalizarFuncao,
  permissoesSugeridas,
} from '@/lib/funcoesDaEquipe';
import AdminLoadingState from './admin/AdminLoadingState';
import AdminEmptyState from './admin/AdminEmptyState';
import AdminPageHeader from './admin/AdminPageHeader';

/** Uma lista só para todos os campos de função da tela. */
const LISTA_DE_FUNCOES = 'funcoes-da-equipe';

const PERMISSION_LABELS: Record<StaffPermission, string> = {
  faltantes: 'Faltantes',
  produtos: 'Produtos',
  fornecedores: 'Fornecedores',
  financeiro: 'Financeiro',
  entregas: 'Entregas',
};

const ALL_PERMISSIONS = Object.keys(PERMISSION_LABELS) as StaffPermission[];

/** O login sai do nome: "Maria Eduarda" vira "maria.eduarda". */
const loginDoNome = (nome: string) =>
  nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .slice(0, 32)
    .replace(/^\.+|\.+$/g, '');

interface StaffFormState {
  password: string;
  displayName: string;
  cargo: string;
  isAdmin: boolean;
  permissions: Set<StaffPermission>;
}

const emptyForm = (): StaffFormState => ({
  password: '',
  displayName: '',
  cargo: '',
  isAdmin: false,
  permissions: new Set(),
});

const StaffManager = () => {
  const { staffMembers, loading, createStaffMember, updatePermissions, updatePerfil, changePassword, desligarStaffMember, reativarStaffMember } =
    useStaffMembers();
  // Desligados ficam numa seção escondida; o resto da tela só vê quem está ativo.
  const ativos = useMemo(() => staffMembers.filter((m) => !m.desligado_em), [staffMembers]);
  const desligados = useMemo(
    () =>
      staffMembers
        .filter((m) => m.desligado_em)
        .sort((a, b) => (b.desligado_em ?? '').localeCompare(a.desligado_em ?? '')),
    [staffMembers]
  );
  const [mostrarDesligados, setMostrarDesligados] = useState(false);
  const adminCount = ativos.filter((m) => m.is_admin).length;

  // As sugeridas mais as que já estão em uso: digitou uma vez, vira opção.
  const funcoes = useMemo(
    () => funcoesConhecidas(ativos.map((m) => m.cargo)),
    [ativos]
  );

  // Administradores em cima: são poucos, mudam pouco e é quem se procura
  // primeiro quando algo está errado. Dentro de cada grupo, ordem alfabética.
  const membrosOrdenados = [...ativos].sort((a, b) => {
    if (a.is_admin !== b.is_admin) return a.is_admin ? -1 : 1;
    return a.display_name.localeCompare(b.display_name, 'pt-BR');
  });
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<StaffFormState>(emptyForm());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editPermissions, setEditPermissions] = useState<Set<StaffPermission>>(new Set());
  const [editIsAdmin, setEditIsAdmin] = useState(false);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editCargo, setEditCargo] = useState('');
  const [editNewPassword, setEditNewPassword] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  // Algo foi digitado/mudado no painel de edição aberto? Usado pelo lápis: se nada
  // mudou ele fecha o painel; se mudou, pergunta antes de descartar.
  const [editSujo, setEditSujo] = useState(false);

  // O bloco de Equipe entrega aqui o próprio salvamento, pra existir um botão
  // "Salvar" só na tela em vez de dois que gravam metades diferentes.
  const salvarEquipeRef = useRef<(() => Promise<boolean>) | null>(null);
  const registrarSalvarEquipe = useCallback((salvar: () => Promise<boolean>) => {
    salvarEquipeRef.current = salvar;
  }, []);

  const togglePermission = (set: Set<StaffPermission>, permission: StaffPermission): Set<StaffPermission> => {
    const next = new Set(set);
    if (next.has(permission)) next.delete(permission);
    else next.add(permission);
    return next;
  };

  const novoLogin = loginDoNome(createForm.displayName);
  const podeCriar = novoLogin.length >= 3 && /^\d{4}$/.test(createForm.password);

  const handleCreate = async () => {
    if (!podeCriar) return;
    setIsSubmitting(true);
    try {
      await createStaffMember({
        username: novoLogin,
        password: createForm.password,
        displayName: createForm.displayName.trim(),
        cargo: normalizarFuncao(createForm.cargo, funcoes) || undefined,
        isAdmin: createForm.isAdmin,
        permissions: Array.from(createForm.permissions),
      });
      setCreateForm(emptyForm());
      setIsCreateOpen(false);
    } catch {
      // erro já mostrado via toast dentro do hook
    } finally {
      setIsSubmitting(false);
    }
  };

  const startEditing = (member: StaffMember) => {
    setEditingUserId(member.user_id);
    setEditIsAdmin(member.is_admin);
    setEditPermissions(new Set(member.permissions));
    setEditDisplayName(member.display_name);
    setEditCargo(member.cargo ?? '');
    setEditNewPassword('');
    setEditSujo(false);
    salvarEquipeRef.current = null;
  };

  // O lápis abre e fecha. Fechando sem mudança nenhuma não pergunta nada.
  const alternarEdicao = (member: StaffMember) => {
    if (editingUserId !== member.user_id) {
      startEditing(member);
      return;
    }
    if (editSujo && !window.confirm('Fechar sem salvar? As alterações feitas serão perdidas.')) return;
    setEditingUserId(null);
    setEditSujo(false);
  };

  const saveEditing = async () => {
    if (!editingUserId) return;
    setIsSavingProfile(true);
    try {
      const trimmedName = editDisplayName.trim();
      await updatePermissions(editingUserId, editIsAdmin, Array.from(editPermissions));
      await updatePerfil(editingUserId, {
        displayName: trimmedName || undefined,
        cargo: normalizarFuncao(editCargo, funcoes),
      });

      // Os campos de Equipe avisam sozinhos quando falham, e o que já foi
      // gravado acima continua gravado — por isso não desfaz nem esconde o erro.
      const equipeOk = salvarEquipeRef.current ? await salvarEquipeRef.current() : true;
      if (!equipeOk) return;

      toast({ title: 'Funcionário salvo' });
      setEditingUserId(null);
      setEditSujo(false);
    } catch {
      // erro já mostrado via toast dentro dos hooks
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleChangePassword = async () => {
    if (!editingUserId || !/^\d{4}$/.test(editNewPassword)) return;
    setIsChangingPassword(true);
    try {
      await changePassword(editingUserId, editNewPassword);
      setEditNewPassword('');
    } catch {
      // erro já mostrado via toast dentro do hook
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleDesligar = async (member: StaffMember) => {
    if (
      !window.confirm(
        `Desligar "${member.display_name}"? A pessoa perde o acesso e some das listas. O histórico de ponto fica guardado e dá para reativar depois.`
      )
    )
      return;
    try {
      if (editingUserId === member.user_id) setEditingUserId(null);
      await desligarStaffMember(member.user_id);
    } catch {
      // erro já mostrado via toast dentro do hook
    }
  };

  const handleReativar = async (member: StaffMember) => {
    if (
      !window.confirm(
        `Reativar "${member.display_name}"? Depois defina um PIN novo no lápis, porque o antigo deixou de valer.`
      )
    )
      return;
    try {
      await reativarStaffMember(member.user_id);
    } catch {
      // erro já mostrado via toast dentro do hook
    }
  };

  return (
    <Card>
      {/* Uma lista só, usada pelo campo de função do cadastro e de cada edição. */}
      <datalist id={LISTA_DE_FUNCOES}>
        {funcoes.map((f) => (
          <option key={f} value={f} />
        ))}
      </datalist>
      <CardHeader className="bg-[#12121a] border-b border-blue-500/20 rounded-t-lg">
        <AdminPageHeader
          icon={Shield}
          title="Funcionários"
          description="Crie contas de funcionário e defina o que cada um pode acessar."
          action={
            <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
          <DialogTrigger asChild>
            <Button onClick={() => setCreateForm(emptyForm())}>
              <Plus className="h-4 w-4 mr-2" />
              Novo funcionário
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Novo funcionário</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="staff-display-name">Nome</Label>
                <Input
                  id="staff-display-name"
                  placeholder="Maria Eduarda"
                  autoCapitalize="words"
                  value={createForm.displayName}
                  onChange={(e) => setCreateForm((f) => ({ ...f, displayName: e.target.value }))}
                />
                <p className="text-xs text-muted-foreground">
                  {novoLogin.length >= 3
                    ? `Usuário para entrar: ${novoLogin}`
                    : 'Use pelo menos 3 letras.'}
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="staff-password">Senha (4 dígitos)</Label>
                <Input
                  id="staff-password"
                  type="text"
                  inputMode="numeric"
                  pattern="\d{4}"
                  maxLength={4}
                  placeholder="0000"
                  value={createForm.password}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, password: e.target.value.replace(/\D/g, '').slice(0, 4) }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="staff-cargo">Função</Label>
                <Input
                  id="staff-cargo"
                  list={LISTA_DE_FUNCOES}
                  placeholder="Entregador"
                  value={createForm.cargo}
                  onChange={(e) => {
                    const cargo = e.target.value;
                    const sugestao = permissoesSugeridas(cargo);
                    setCreateForm((f) => ({
                      ...f,
                      cargo,
                      // Cadastro novo não tem nada a perder: a função já deixa
                      // as caixas prováveis marcadas e quem cadastra corrige.
                      permissions: sugestao ? new Set(sugestao) : f.permissions,
                    }));
                  }}
                />
                <p className="text-xs text-muted-foreground">
                  O que a pessoa faz na loja. Serve de etiqueta e sugere as permissões abaixo — não
                  manda nelas. Pode escrever uma função que não está na lista.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="staff-is-admin"
                  checked={createForm.isAdmin}
                  onCheckedChange={(checked) =>
                    setCreateForm((f) => ({ ...f, isAdmin: checked === true }))
                  }
                />
                <Label htmlFor="staff-is-admin">É administrador (acesso total)</Label>
              </div>
              {!createForm.isAdmin && (
                <div className="space-y-2">
                  <Label>Permissões</Label>
                  {ALL_PERMISSIONS.map((permission) => (
                    <div key={permission} className="flex items-center gap-2">
                      <Checkbox
                        id={`staff-perm-${permission}`}
                        checked={createForm.permissions.has(permission)}
                        onCheckedChange={() =>
                          setCreateForm((f) => ({ ...f, permissions: togglePermission(f.permissions, permission) }))
                        }
                      />
                      <Label htmlFor={`staff-perm-${permission}`}>{PERMISSION_LABELS[permission]}</Label>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <DialogFooter>
              <Button
                onClick={handleCreate}
                disabled={isSubmitting || !podeCriar}
              >
                {isSubmitting ? 'Criando...' : 'Criar funcionário'}
              </Button>
            </DialogFooter>
          </DialogContent>
            </Dialog>
          }
        />
      </CardHeader>
      <CardContent>
        {loading ? (
          <AdminLoadingState rows={3} tone="light" />
        ) : ativos.length === 0 ? (
          <AdminEmptyState icon={Shield} title="Nenhum funcionário cadastrado ainda." tone="light" />
        ) : (
          <div className="space-y-3">
            {membrosOrdenados.map((member, i) => (
              <div key={member.user_id}>
              {/* Uma linha separa os dois grupos, pra não parecer lista única. */}
              {i > 0 && !member.is_admin && membrosOrdenados[i - 1].is_admin && (
                <p className="text-xs uppercase tracking-wider text-muted-foreground pt-4 pb-2">
                  Funcionários
                </p>
              )}
              {i === 0 && member.is_admin && (
                <p className="text-xs uppercase tracking-wider text-muted-foreground pb-2">
                  Administradores
                </p>
              )}
              <div className="border rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-medium">
                      {member.display_name}
                      {member.cargo && (
                        <span className="ml-2 text-sm font-normal text-muted-foreground">
                          {member.cargo}
                        </span>
                      )}
                    </p>
                    <div className="flex gap-2 mt-1 flex-wrap">
                      {member.is_admin ? (
                        <Badge>Administrador</Badge>
                      ) : member.permissions.length === 0 ? (
                        <Badge variant="outline">Sem permissões</Badge>
                      ) : (
                        member.permissions.map((permission) => (
                          <Badge key={permission} variant="outline">
                            {PERMISSION_LABELS[permission]}
                          </Badge>
                        ))
                      )}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" size="icon" onClick={() => alternarEdicao(member)}
                      title={editingUserId === member.user_id ? 'Fechar edição' : 'Editar'}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={() => handleDesligar(member)}
                      disabled={member.is_admin && adminCount <= 1}
                      title={member.is_admin && adminCount <= 1 ? 'Não é possível desligar o último administrador' : 'Desligar'}
                    >
                      <UserX className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </div>

                {editingUserId === member.user_id && (
                  <div
                    className="border-t pt-3 space-y-3"
                    // Só onChange: onInput dispara com a hora pela metade, e redesenhar aí apaga o que foi digitado.
                    onChangeCapture={() => setEditSujo(true)}
                  >
                    <div className="space-y-2">
                      <Label htmlFor={`edit-display-name-${member.user_id}`}>Nome de exibição</Label>
                      <Input
                        id={`edit-display-name-${member.user_id}`}
                        value={editDisplayName}
                        onChange={(e) => setEditDisplayName(e.target.value)}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`edit-cargo-${member.user_id}`}>Função</Label>
                      <Input
                        id={`edit-cargo-${member.user_id}`}
                        list={LISTA_DE_FUNCOES}
                        placeholder="Sem função definida"
                        value={editCargo}
                        onChange={(e) => setEditCargo(e.target.value)}
                      />
                      {/* Em quem já existe a sugestão nunca mexe sozinha: trocar
                          permissão de quem já trabalha é mudança de acesso, e
                          isso é escolha de quem está olhando a tela. */}
                      {!editIsAdmin &&
                        (() => {
                          const sugestao = permissoesSugeridas(editCargo);
                          if (!sugestao) return null;
                          const iguais =
                            sugestao.length === editPermissions.size &&
                            sugestao.every((p) => editPermissions.has(p));
                          if (iguais) return null;
                          return (
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-xs text-muted-foreground">
                                {sugestao.length === 0
                                  ? 'Esta função normalmente não precisa de nenhuma permissão de painel.'
                                  : `Esta função normalmente usa: ${sugestao
                                      .map((p) => PERMISSION_LABELS[p])
                                      .join(', ')}.`}
                              </p>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setEditPermissions(new Set(sugestao))}
                              >
                                Usar essas
                              </Button>
                            </div>
                          );
                        })()}
                    </div>
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id={`edit-is-admin-${member.user_id}`}
                        checked={editIsAdmin}
                        disabled={member.is_admin && adminCount <= 1}
                        onCheckedChange={(checked) => setEditIsAdmin(checked === true)}
                      />
                      <Label htmlFor={`edit-is-admin-${member.user_id}`}>É administrador (acesso total)</Label>
                    </div>
                    {member.is_admin && adminCount <= 1 && (
                      <p className="text-sm text-muted-foreground">
                        Este é o único administrador — não é possível remover a permissão de admin dele por aqui.
                      </p>
                    )}
                    {!editIsAdmin && (
                      <div className="space-y-2">
                        {ALL_PERMISSIONS.map((permission) => (
                          <div key={permission} className="flex items-center gap-2">
                            <Checkbox
                              id={`edit-perm-${member.user_id}-${permission}`}
                              checked={editPermissions.has(permission)}
                              onCheckedChange={() =>
                                setEditPermissions((prev) => togglePermission(prev, permission))
                              }
                            />
                            <Label htmlFor={`edit-perm-${member.user_id}-${permission}`}>
                              {PERMISSION_LABELS[permission]}
                            </Label>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="border-t pt-3 space-y-2">
                      <Label htmlFor={`edit-password-${member.user_id}`}>Alterar senha (novo PIN de 4 dígitos)</Label>
                      <div className="flex items-center gap-2">
                        <Input
                          id={`edit-password-${member.user_id}`}
                          type="text"
                          inputMode="numeric"
                          pattern="\d{4}"
                          maxLength={4}
                          placeholder="0000"
                          value={editNewPassword}
                          onChange={(e) => setEditNewPassword(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={handleChangePassword}
                          disabled={isChangingPassword || !/^\d{4}$/.test(editNewPassword)}
                        >
                          {isChangingPassword ? 'Salvando...' : 'Salvar nova senha'}
                        </Button>
                      </div>
                    </div>
                    <EquipeFuncionarioFields
                      userId={member.user_id}
                      onRegistrarSalvar={registrarSalvarEquipe}
                    />
                    <div className="flex gap-2">
                      <Button size="sm" onClick={saveEditing} disabled={isSavingProfile}>
                        {isSavingProfile ? 'Salvando...' : 'Salvar'}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setEditingUserId(null);
                          setEditSujo(false);
                        }}
                      >
                        Cancelar
                      </Button>
                    </div>
                  </div>
                )}
              </div>
              </div>
            ))}
          </div>
        )}

        {desligados.length > 0 && (
          <div className="mt-6 border-t pt-4">
            <button
              type="button"
              onClick={() => setMostrarDesligados((v) => !v)}
              className="flex w-full items-center justify-between text-sm text-muted-foreground hover:text-foreground"
              aria-expanded={mostrarDesligados}
            >
              <span>Desligados ({desligados.length})</span>
              <ChevronDown className={`h-4 w-4 transition-transform ${mostrarDesligados ? 'rotate-180' : ''}`} />
            </button>
            {mostrarDesligados && (
              <div className="mt-3 space-y-2">
                {desligados.map((member) => (
                  <div key={member.user_id} className="flex items-center justify-between rounded-lg border p-3">
                    <div>
                      <p className="font-medium">
                        {member.display_name}
                        {member.cargo && (
                          <span className="ml-2 text-sm font-normal text-muted-foreground">{member.cargo}</span>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Desligado em {new Date(member.desligado_em as string).toLocaleDateString('pt-BR')}
                      </p>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => handleReativar(member)}>
                      <UserCheck className="mr-2 h-4 w-4" />
                      Reativar
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export default StaffManager;
