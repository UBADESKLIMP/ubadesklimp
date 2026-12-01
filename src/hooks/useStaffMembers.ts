import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';
import { StaffPermission } from '@/hooks/useStaffAccess';
import { extractFunctionErrorMessage } from '@/lib/functionErrors';

export interface StaffMember {
  user_id: string;
  is_admin: boolean;
  display_name: string;
  /** O que a pessoa faz na loja. Etiqueta, não permissão — ver funcoesDaEquipe.ts. */
  cargo: string | null;
  created_at: string;
  /** Preenchido = foi desligado: sem acesso, histórico guardado. */
  desligado_em: string | null;
  permissions: StaffPermission[];
}

export const useStaffMembers = () => {
  const [staffMembers, setStaffMembers] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);

  // `loading` vale só para a primeira carga. Religar no recarregamento desmonta a
  // lista no meio do Salvar e os campos de Equipe digitados se perdem sem ir pro banco.
  const fetchStaffMembers = useCallback(async () => {
    try {
      const [membersResult, permissionsResult] = await Promise.all([
        supabase
          .from('staff_members')
          .select('user_id,is_admin,display_name,cargo,created_at,desligado_em')
          .order('created_at', { ascending: true }),
        supabase.from('staff_permissions').select('user_id,permission'),
      ]);

      if (membersResult.error) throw membersResult.error;

      const permissionsByUser = new Map<string, StaffPermission[]>();
      (permissionsResult.data || []).forEach((row) => {
        const list = permissionsByUser.get(row.user_id) || [];
        list.push(row.permission as StaffPermission);
        permissionsByUser.set(row.user_id, list);
      });

      setStaffMembers(
        (membersResult.data || []).map((member) => ({
          ...member,
          permissions: permissionsByUser.get(member.user_id) || [],
        }))
      );
    } catch (error) {
      console.error('Error fetching staff members:', error);
      toast({
        title: 'Erro ao carregar funcionários',
        description: 'Não foi possível carregar a lista de funcionários.',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  const createStaffMember = async (input: {
    username: string;
    password: string;
    displayName?: string;
    cargo?: string;
    isAdmin: boolean;
    permissions: StaffPermission[];
  }) => {
    const { cargo, ...paraFuncao } = input;
    const { data, error } = await supabase.functions.invoke('criar-funcionario', {
      body: paraFuncao,
    });

    if (error) {
      const message = await extractFunctionErrorMessage(error, 'Não foi possível criar o funcionário.');
      toast({ title: 'Erro ao criar funcionário', description: message, variant: 'destructive' });
      throw error;
    }

    // A função vai num update à parte, de propósito: a edge function cria a
    // conta no auth e não deve ser redeployada por causa de um campo de
    // etiqueta. Se este update falhar, a conta continua válida — é só editar.
    const novoId = (data as { userId?: string } | null)?.userId;
    if (cargo && novoId) {
      await supabase.from('staff_members').update({ cargo }).eq('user_id', novoId);
    }

    toast({ title: 'Funcionário criado', description: `${input.username} já pode fazer login.` });
    await fetchStaffMembers();
    return data;
  };

  const updatePermissions = async (userId: string, isAdmin: boolean, permissions: StaffPermission[]) => {
    try {
      const { error: memberError } = await supabase
        .from('staff_members')
        .update({ is_admin: isAdmin })
        .eq('user_id', userId);
      if (memberError) throw memberError;

      const { error: deleteError } = await supabase.from('staff_permissions').delete().eq('user_id', userId);
      if (deleteError) throw deleteError;

      if (!isAdmin && permissions.length > 0) {
        const { error: insertError } = await supabase
          .from('staff_permissions')
          .insert(permissions.map((permission) => ({ user_id: userId, permission })));
        if (insertError) throw insertError;
      }

      // Sem toast aqui: quem salva o funcionário grava várias coisas de uma vez
      // e um aviso por parte vira enxurrada. O aviso único é de quem chamou.
      await fetchStaffMembers();
    } catch (error) {
      console.error('Error updating staff permissions:', error);
      toast({
        title: 'Erro ao atualizar permissões',
        description: 'Não foi possível salvar as mudanças.',
        variant: 'destructive',
      });
      throw error;
    }
  };

  const updatePerfil = async (
    userId: string,
    perfil: { displayName?: string; cargo?: string | null }
  ) => {
    const mudancas: { display_name?: string; cargo?: string | null } = {};
    if (perfil.displayName !== undefined) mudancas.display_name = perfil.displayName;
    if (perfil.cargo !== undefined) mudancas.cargo = perfil.cargo || null;
    if (Object.keys(mudancas).length === 0) return;

    try {
      const { error } = await supabase.from('staff_members').update(mudancas).eq('user_id', userId);
      if (error) throw error;
      await fetchStaffMembers();
    } catch (error) {
      console.error('Error updating staff profile:', error);
      toast({
        title: 'Erro ao salvar',
        description: 'Não foi possível salvar o nome e a função.',
        variant: 'destructive',
      });
      throw error;
    }
  };

  const changePassword = async (userId: string, newPassword: string) => {
    const { error } = await supabase.functions.invoke('alterar-senha-funcionario', {
      body: { userId, newPassword },
    });

    if (error) {
      const message = await extractFunctionErrorMessage(error, 'Não foi possível alterar a senha.');
      toast({ title: 'Erro ao alterar senha', description: message, variant: 'destructive' });
      throw error;
    }

    toast({ title: 'Senha alterada' });
  };

  /**
   * Desligar não apaga: a conta é bloqueada e o histórico de ponto fica guardado
   * (excluir de vez é impossível, o ponto aponta para a pessoa).
   */
  const mudarSituacao = async (userId: string, acao: 'desligar' | 'reativar') => {
    const { error } = await supabase.functions.invoke('desligar-funcionario', {
      body: { userId, acao },
    });

    if (error) {
      const message = await extractFunctionErrorMessage(
        error,
        acao === 'desligar' ? 'Não foi possível desligar o funcionário.' : 'Não foi possível reativar o funcionário.'
      );
      toast({
        title: acao === 'desligar' ? 'Erro ao desligar funcionário' : 'Erro ao reativar funcionário',
        description: message,
        variant: 'destructive',
      });
      throw error;
    }

    toast({ title: acao === 'desligar' ? 'Funcionário desligado' : 'Funcionário reativado' });
    await fetchStaffMembers();
  };

  const desligarStaffMember = (userId: string) => mudarSituacao(userId, 'desligar');
  const reativarStaffMember = (userId: string) => mudarSituacao(userId, 'reativar');

  useEffect(() => {
    fetchStaffMembers();
  }, [fetchStaffMembers]);

  return {
    staffMembers,
    loading,
    createStaffMember,
    updatePermissions,
    updatePerfil,
    changePassword,
    desligarStaffMember,
    reativarStaffMember,
    refetch: fetchStaffMembers,
  };
};
