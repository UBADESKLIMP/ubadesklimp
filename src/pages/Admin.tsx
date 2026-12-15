import { useState, useEffect, useCallback, useMemo } from 'react';
import { Plus, Package, Search, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useProducts } from '@/hooks/useProducts';
import { usePreserveScroll } from '@/hooks/usePreserveScroll';
import { useCategories } from '@/hooks/useCategories';
import { ProductWithVariations } from '@/types/product';
import ProductForm from '@/components/ProductForm';
import AddProductWithAiDialog from '@/components/AddProductWithAiDialog';
import { ProductAiSuggestions } from '@/lib/productResearchDraft';
import CategoryManager from '@/components/CategoryManager';
import OrdersManager from '@/components/OrdersManager';
import AutomotiveProductsManager from '@/components/AutomotiveProductsManager';
import AdminDashboard from '@/components/AdminDashboard';
import PriorityProductsManager from '@/components/PriorityProductsManager';
import StaffManager from '@/components/StaffManager';
import SupplierManager from '@/components/SupplierManager';
import MissingProductsManager from '@/components/MissingProductsManager';
import AvisarFaltaSimples from '@/components/AvisarFaltaSimples';
import CotacoesManager from '@/components/quotes/CotacoesManager';
import ChinelosManager from '@/components/chinelos/ChinelosManager';
import OrcamentosManager from '@/components/orcamentos/OrcamentosManager';
import TriagemManager from '@/components/triagem/TriagemManager';
import EntregasManager from '@/components/entregas/EntregasManager';
import { useStaffAccess } from '@/hooks/useStaffAccess';
import { useEquipeAccess } from '@/hooks/useEquipeAccess';
import EquipeManager from '@/components/equipe/EquipeManager';
import PontoManager from '@/components/equipe/PontoManager';
import MeusRegistros from '@/components/equipe/MeusRegistros';
import DraggableAdminGrid from '@/components/DraggableAdminGrid';
import NonPublicProductsSection from '@/components/NonPublicProductsSection';
import AdminProductFilters, { SortOption } from '@/components/AdminProductFilters';
import { normalizeText } from '@/lib/utils';
import AdminShell from '@/components/admin/AdminShell';
import { useAdminTheme } from '@/hooks/useAdminTheme';
import { useAprovacoesPendentes } from '@/hooks/useAprovacoesPendentes';
import AdminHome from '@/components/admin/AdminHome';
import AdminPageHeader from '@/components/admin/AdminPageHeader';
import AdminEmptyState from '@/components/admin/AdminEmptyState';
import { AdminSection, getVisibleNavItems } from '@/components/admin/adminNav';
import { syncProductFragrances } from '@/lib/productFragrances';
import { usePainelInstalavel } from '@/hooks/usePainelInstalavel';

const SECOES: AdminSection[] = [
  'home', 'financeiro', 'orders', 'products', 'automotive', 'highlights', 'categories',
  'suppliers', 'missing', 'quotes', 'chinelos', 'entregas', 'orcamentos', 'triagem', 'staff', 'equipe', 'ponto', 'meus-registros',
];

const Admin = () => {
  // O visual escolhido vale já na tela de carregamento, não só depois do menu montar.
  useAdminTheme();
  usePainelInstalavel();
  const { products, loading, createProduct, updateProduct, deleteProduct, updateDisplayOrder, refetch } = useProducts({ includeNonPublic: true });
  const { categories: limpezaCategories } = useCategories('limpeza');
  const staffAccess = useStaffAccess();
  const equipeAccess = useEquipeAccess();
  // Pedidos de ajuste de ponto esperando decisão (só para quem decide).
  const pedidosDePonto = useAprovacoesPendentes(equipeAccess.isGestorOuAdmin ? equipeAccess.empresaIds : []);
  // Batidas pelo QR fora do Wi-Fi esperando o administrador.
  const batidasForaDaRede = useAprovacoesPendentes(
    equipeAccess.isEquipeAdmin ? equipeAccess.empresaIds : [],
    'ponto_pedidos_batida'
  );

  // A seção fica na URL (#entregas): F5 volta para a mesma tela, e não para o início.
  const [activeSection, setActiveSection] = useState<AdminSection>(() => {
    const salva = window.location.hash.slice(1) as AdminSection;
    return SECOES.includes(salva) ? salva : 'home';
  });
  const visibleNavItems = useMemo(
    () => getVisibleNavItems(staffAccess, equipeAccess),
    [staffAccess, equipeAccess]
  );

  useEffect(() => {
    window.history.replaceState(null, '', activeSection === 'home' ? window.location.pathname + window.location.search : `#${activeSection}`);
  }, [activeSection]);

  // Seção da URL que esta pessoa não pode ver (ou que não existe mais) cai no início.
  useEffect(() => {
    if (staffAccess.loading || equipeAccess.loading) return;
    if (activeSection !== 'home' && !visibleNavItems.some((i) => i.key === activeSection)) {
      setActiveSection('home');
    }
  }, [staffAccess.loading, equipeAccess.loading, visibleNavItems, activeSection]);

  const [editingProduct, setEditingProduct] = useState<ProductWithVariations | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const { onCloseAutoFocus } = usePreserveScroll(isDialogOpen);

  const [aiSuggestions, setAiSuggestions] = useState<ProductAiSuggestions | null>(null);

  const handleAiResult = (draft: Partial<ProductWithVariations>, suggestions: ProductAiSuggestions) => {
    setEditingProduct(draft as ProductWithVariations);
    setAiSuggestions(suggestions);
    // O diálogo "Adicionar com IA" acabou de se fechar (setOpen(false) rodou
    // antes deste callback). Abrir o próximo Dialog do Radix no mesmo tick
    // faz o cleanup de um brigar com o mount do outro e trava o scroll do
    // body — esperar o próximo tick deixa o primeiro terminar de desmontar.
    setTimeout(() => setIsDialogOpen(true), 0);
  };

  // Estados para filtros
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [sortOption, setSortOption] = useState<SortOption>('default');

  // Atualizar editingProduct quando products mudar
  useEffect(() => {
    if (editingProduct) {
      const updatedProduct = products.find(p => p.id === editingProduct.id);
      if (updatedProduct) {
        setEditingProduct(updatedProduct);
      }
    }
  }, [products]);

  const handleSaveProduct = async (productData: any) => {
    try {
      let savedProduct;
      const { fragrances, ...productPayload } = productData;

      if (editingProduct?.id) {
        savedProduct = await updateProduct(editingProduct.id, productPayload);

        if (fragrances) {
          const { supabase } = await import('@/integrations/supabase/client');
          await syncProductFragrances(
            supabase,
            editingProduct.id,
            editingProduct.fragrances || [],
            fragrances
          );
        }

        await refetch();
      } else {
        savedProduct = await createProduct(productPayload);
        if (savedProduct) {
          setEditingProduct(savedProduct);
        }

        if (fragrances && fragrances.length > 0 && savedProduct?.id) {
          const { supabase } = await import('@/integrations/supabase/client');

          const fragrancesToInsert = fragrances.map((fragrance: any) => ({
            product_id: savedProduct.id,
            name: fragrance.name,
            description: fragrance.description || null,
            image_url: fragrance.image_url || null,
            available_literages: fragrance.available_literages || [],
            order_index: fragrance.order || 0
          }));

          await supabase
            .from('product_fragrances')
            .insert(fragrancesToInsert);

          await supabase
            .from('products')
            .update({ has_fragrances: true })
            .eq('id', savedProduct.id);
        }

        await refetch();
      }
    } catch (error) {
      console.error('Error saving product:', error);
    }
  };

  const handleDeleteProduct = async (id: string) => {
    if (window.confirm('Tem certeza que deseja excluir este produto?')) {
      await deleteProduct(id);
    }
  };

  const handleReorderProducts = useCallback(async (reorderedProducts: ProductWithVariations[]) => {
    await updateDisplayOrder(reorderedProducts);
  }, [updateDisplayOrder]);

  const handleToggleVisibility = useCallback(async (product: ProductWithVariations) => {
    await updateProduct(product.id, { is_public: !(product.is_public ?? true) });
  }, [updateProduct]);

  const limpezaProducts = useMemo(() =>
    products.filter(p => (p.line_type ?? 'limpeza') === 'limpeza'),
    [products]
  );

  const filteredLimpezaProducts = useMemo(() => {
    const normalizedSearch = normalizeText(searchTerm);
    let filtered = limpezaProducts.filter(product => {
      const matchesSearch =
        normalizeText(product.name).includes(normalizedSearch) ||
        normalizeText(product.description || '').includes(normalizedSearch);

      const matchesCategory =
        categoryFilter === 'all' || product.category === categoryFilter;

      return matchesSearch && matchesCategory;
    });

    if (sortOption !== 'default') {
      filtered = [...filtered].sort((a, b) => {
        switch (sortOption) {
          case 'price_asc':
            return (a.price || 0) - (b.price || 0);
          case 'price_desc':
            return (b.price || 0) - (a.price || 0);
          case 'name_asc':
            return a.name.localeCompare(b.name, 'pt-BR');
          case 'name_desc':
            return b.name.localeCompare(a.name, 'pt-BR');
          default:
            return 0;
        }
      });
    }

    return filtered;
  }, [limpezaProducts, searchTerm, categoryFilter, sortOption]);

  const publicLimpezaProducts = useMemo(
    () => filteredLimpezaProducts.filter(p => p.is_public ?? true),
    [filteredLimpezaProducts]
  );
  const nonPublicLimpezaProducts = useMemo(
    () => filteredLimpezaProducts.filter(p => !(p.is_public ?? true)),
    [filteredLimpezaProducts]
  );

  if (loading || staffAccess.loading) {
    return (
      <div className="min-h-screen bg-[#0a0a0f] flex items-center justify-center">
        <div className="text-center text-white">
          <Loader2 className="h-8 w-8 animate-spin mx-auto mb-4 text-blue-400" />
          <p className="text-blue-300/60">Carregando painel...</p>
        </div>
      </div>
    );
  }

  const renderSection = () => {
    switch (activeSection) {
      case 'home':
        return <AdminHome staffAccess={staffAccess} visibleItems={visibleNavItems} onNavigate={setActiveSection} />;

      case 'financeiro':
        return <AdminDashboard />;

      case 'orders':
        return <OrdersManager />;

      case 'products':
        return (
          <div>
            <AdminPageHeader
              title="Produtos de Limpeza"
              description="Arraste para reorganizar a ordem de exibição na vitrine."
              action={
                <div className="flex items-center gap-2">
                  <AddProductWithAiDialog lineType="limpeza" onResult={handleAiResult} />
                  <Dialog
                    open={isDialogOpen}
                    onOpenChange={(open) => {
                      setIsDialogOpen(open);
                      if (!open) setAiSuggestions(null);
                    }}
                  >
                    <DialogTrigger asChild>
                      <Button
                        onClick={() => {
                          setEditingProduct(null);
                          setAiSuggestions(null);
                        }}
                        className="bg-blue-600 hover:bg-blue-500 text-white"
                      >
                        <Plus className="h-4 w-4 mr-2" />
                        Novo Produto
                      </Button>
                    </DialogTrigger>
                    <DialogContent
                      onCloseAutoFocus={onCloseAutoFocus}
                      className="max-w-4xl max-h-[90vh] overflow-y-auto bg-[#0f0f18] border-blue-500/30 text-white"
                    >
                      <DialogHeader>
                        <DialogTitle className="text-white">
                          {editingProduct ? 'Editar Produto' : 'Novo Produto'}
                        </DialogTitle>
                      </DialogHeader>
                      <ProductForm
                        product={editingProduct}
                        onSave={handleSaveProduct}
                        onCancel={() => {
                          setIsDialogOpen(false);
                          setAiSuggestions(null);
                        }}
                        aiSuggestions={aiSuggestions ?? undefined}
                      />
                    </DialogContent>
                  </Dialog>
                </div>
              }
            />

            <AdminProductFilters
              searchTerm={searchTerm}
              onSearchChange={setSearchTerm}
              categoryFilter={categoryFilter}
              onCategoryChange={setCategoryFilter}
              categories={limpezaCategories}
              resultCount={filteredLimpezaProducts.length}
              totalCount={limpezaProducts.length}
              sortOption={sortOption}
              onSortChange={setSortOption}
            />

            {publicLimpezaProducts.length > 0 ? (
              <DraggableAdminGrid
                products={publicLimpezaProducts}
                onReorder={handleReorderProducts}
                onEdit={(product) => {
                  setEditingProduct(product);
                  setIsDialogOpen(true);
                }}
                onDelete={handleDeleteProduct}
                onToggleVisibility={handleToggleVisibility}
              />
            ) : limpezaProducts.length > 0 ? (
              <AdminEmptyState
                icon={Search}
                title="Nenhum produto encontrado"
                description="Tente ajustar os filtros de busca"
              />
            ) : (
              <AdminEmptyState
                icon={Package}
                title="Nenhum produto de limpeza encontrado"
                description="Comece adicionando seu primeiro produto de limpeza"
                action={
                  <Button onClick={() => setIsDialogOpen(true)} className="bg-blue-600 hover:bg-blue-500 text-white">
                    <Plus className="h-4 w-4 mr-2" />
                    Adicionar Produto
                  </Button>
                }
              />
            )}

            <NonPublicProductsSection
              products={nonPublicLimpezaProducts}
              onEdit={(product) => {
                setEditingProduct(product);
                setIsDialogOpen(true);
              }}
              onDelete={handleDeleteProduct}
              onToggleVisibility={handleToggleVisibility}
            />
          </div>
        );

      case 'automotive':
        return <AutomotiveProductsManager />;

      case 'highlights':
        return (
          <PriorityProductsManager
            onEditProduct={(productId) => {
              const product = products.find(p => p.id === productId);
              if (product) {
                setEditingProduct(product);
                setIsDialogOpen(true);
              }
            }}
          />
        );

      case 'categories':
        return <CategoryManager />;

      case 'suppliers':
        return <SupplierManager />;

      case 'missing':
        // Quem não é admin nem tem "fornecedores" só avisa o que acabou.
        if (!staffAccess.isAdmin && !staffAccess.permissions.has('fornecedores')) {
          return <AvisarFaltaSimples products={products} />;
        }
        return (
          <MissingProductsManager
            products={products}
            staffAccess={staffAccess}
            onGoToProduct={(productId) => {
              const product = products.find(p => p.id === productId);
              if (product) {
                setEditingProduct(product);
                setAiSuggestions(null);
                setIsDialogOpen(true);
              }
              setActiveSection('products');
            }}
          />
        );

      case 'quotes':
        return <CotacoesManager products={products} />;

      case 'chinelos':
        return <ChinelosManager />;

      case 'entregas':
        return <EntregasManager />;

      case 'orcamentos':
        return <OrcamentosManager />;

      case 'triagem':
        return <TriagemManager />;

      case 'staff':
        return <StaffManager />;

      case 'equipe':
        return <EquipeManager />;

      case 'ponto':
        return <PontoManager />;

      case 'meus-registros':
        return <MeusRegistros />;

      default:
        return null;
    }
  };

  return (
    <AdminShell
      items={visibleNavItems}
      activeSection={activeSection}
      onSelectSection={setActiveSection}
      badges={{ equipe: pedidosDePonto, ponto: batidasForaDaRede }}
    >
      {renderSection()}
    </AdminShell>
  );
};

export default Admin;
